import { TodoistOptions } from '../config';
import { TodoistLinkRow, TodoistRepo } from '../db/todoist.repo';
import { ApiError, MaintenanceService } from '../service';
import { buildTaskUrl } from '../signalk/email';
import { TaskDTO } from '../types';
import {
  TodoistClient,
  TodoistError,
  TodoistProject,
  TodoistTaskUpdate,
} from './client';

const PLUGIN_ID = 'signalk-advanced-maintenance-tracker';
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** Re-read this much before the last poll, so a completion stamped just
 * before it (clock skew, a slow request) is never skipped. Already-handled
 * completions are ignored: their link is gone. */
const POLL_OVERLAP_MS = 10 * MINUTE_MS;
/** Never look further back than this, however long the plugin was off. */
const MAX_LOOKBACK_MS = 30 * DAY_MS;
/** A burst of edits triggers one sync, this long after the last one. */
const MUTATION_DEBOUNCE_MS = 3000;

/** Who the log entries created from Todoist completions are stamped with. */
export const TODOIST_LOGGED_BY = 'Todoist';

export interface TodoistStatus {
  /** An API token is saved (entered in the webapp's Settings page). The
   * token itself is never sent back. */
  connected: boolean;
  project: { id: string; name: string } | null;
  pollIntervalMinutes: number;
  lastSyncAt: string | null;
  lastError: string | null;
  /** Todoist tasks currently open for due maintenance tasks. */
  openTasks: number;
}

export interface TodoistSyncDeps {
  service: MaintenanceService;
  repo: TodoistRepo;
  options: TodoistOptions;
  /** Builds the API client for a token; defaults to the real one. */
  clientFor?: (token: string) => TodoistClient;
  now?: () => Date;
  app?: { error?: (msg: string) => void; debug?: (msg: string) => void };
}

/** What a due task looks like in Todoist. */
interface Payload extends TodoistTaskUpdate {
  hash: string;
}

const TEXT = {
  en: {
    runtime: (at: number) => `Engine hours: due at ${at} h`,
    open: 'Open in Maintenance Tracker',
    completed: 'Completed in Todoist.',
  },
  fr: {
    runtime: (at: number) => `Heures moteur : échéance à ${at} h`,
    open: 'Ouvrir dans Maintenance Tracker',
    completed: 'Terminée dans Todoist.',
  },
};

/**
 * Two-way Todoist sync (§10.5).
 *
 * Push: every task that is due soon or overdue gets one Todoist task in the
 * chosen project, in a section named after its equipment. It is updated when
 * what it shows changes (overdue raises the priority), closed when the task
 * stops being due (completed in the plugin), deleted when the task is deleted.
 *
 * Pull: every `pollIntervalMinutes`, tasks completed in Todoist are read back;
 * a completed Todoist task that the plugin created logs the maintenance, dated
 * when it was ticked off. Nothing else created in Todoist is imported.
 *
 * The state is reconciled from scratch on every run (desired vs. the
 * todoist_tasks table), so a run that fails offline is simply redone by the
 * next one — no queue to persist.
 */
export class TodoistSync {
  private timer: NodeJS.Timeout | null = null;
  private debounce: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private rerun = false;
  private lastSyncAt: string | null = null;
  private lastError: string | null = null;
  private started = false;
  /** null until an API token is saved. */
  private client: TodoistClient | null;

  constructor(private deps: TodoistSyncDeps) {
    const token = deps.repo.apiToken();
    this.client = token ? this.makeClient(token) : null;
  }

  /** Holding a token. Picking a project is the last step. */
  isConnected(): boolean {
    return this.client !== null;
  }

  start(): void {
    this.started = true;
    this.startPolling();
  }

  stop(): void {
    this.started = false;
    this.stopPolling();
  }

  /** A task changed in the plugin: push soon, once per burst of edits. */
  requestSync(): void {
    if (!this.client || !this.timer) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      this.debounce = null;
      void this.syncNow();
    }, MUTATION_DEBOUNCE_MS);
  }

  /** Pull completions, then push. Concurrent calls share one run, plus one
   * more if something asked for a sync while it was going. */
  syncNow(): Promise<void> {
    if (!this.client) return Promise.resolve();
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.rerun = false;
          await this.runOnce();
        } while (this.rerun);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  status(): TodoistStatus {
    return {
      connected: this.isConnected(),
      project: this.deps.repo.project(),
      pollIntervalMinutes: this.deps.options.pollIntervalMinutes,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
      openTasks: this.deps.repo.links().filter((l) => !l.dismissed).length,
    };
  }

  /**
   * Save the API token entered in the webapp, after checking it with Todoist
   * — a typo must not look like a working sync. A token for another account
   * drops the saved project, which that account can't see.
   */
  async connect(token: string): Promise<TodoistStatus> {
    const trimmed = token.trim();
    if (!trimmed)
      throw new ApiError(400, 'invalid_token', 'Enter a Todoist API token');
    const client = this.makeClient(trimmed);
    let projects: TodoistProject[];
    try {
      projects = await client.listProjects();
    } catch (err) {
      if (
        err instanceof TodoistError &&
        (err.status === 401 || err.status === 403)
      )
        throw new ApiError(
          400,
          'invalid_token',
          'Todoist rejected this API token',
        );
      throw toApiError(err);
    }
    const repo = this.deps.repo;
    repo.setApiToken(trimmed);
    const project = repo.project();
    if (project && !projects.some((p) => p.id === project.id))
      repo.setProject(null);
    this.client = client;
    this.lastError = null;
    // (Re)start the timer, which syncs straight away.
    this.stopPolling();
    this.startPolling();
    return this.status();
  }

  /** Forget the token and stop syncing. Todoist tasks already created stay
   * there; reconnecting picks them up again. */
  disconnect(): TodoistStatus {
    this.stopPolling();
    this.deps.repo.setApiToken(null);
    this.client = null;
    this.lastError = null;
    this.lastSyncAt = null;
    return this.status();
  }

  /** The user's projects, for the webapp's picker. */
  async listProjects(): Promise<TodoistProject[]> {
    const client = this.requireClient();
    try {
      return await client.listProjects();
    } catch (err) {
      throw toApiError(err);
    }
  }

  /** Choose the destination project (null = stop adding tasks). */
  async setProject(projectId: string | null): Promise<TodoistStatus> {
    if (projectId === null) {
      this.deps.repo.setProject(null);
      return this.status();
    }
    const projects = await this.listProjects();
    const project = projects.find((p) => p.id === projectId);
    if (!project)
      throw new ApiError(
        400,
        'unknown_project',
        `No Todoist project with id ${projectId}`,
      );
    this.deps.repo.setProject(project);
    void this.syncNow();
    return this.status();
  }

  // ---- one run ----

  private async runOnce(): Promise<void> {
    try {
      await this.pull();
      await this.push();
      this.lastError = null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.deps.app?.debug?.(`${PLUGIN_ID}: Todoist sync: ${this.lastError}`);
    } finally {
      this.lastSyncAt = this.now().toISOString();
    }
  }

  /** Log the maintenance for every plugin-made Todoist task completed there. */
  private async pull(): Promise<void> {
    const client = this.requireClient();
    const repo = this.deps.repo;
    const now = this.now();
    const open = repo.links().filter((l) => !l.dismissed);
    if (!open.length) {
      repo.setLastPoll(now.toISOString());
      return;
    }

    const lastPoll = repo.lastPoll();
    const fromMs = lastPoll
      ? Date.parse(lastPoll) - POLL_OVERLAP_MS
      : Math.min(...open.map((l) => Date.parse(l.created_at)));
    const since = new Date(Math.max(fromMs, now.getTime() - MAX_LOOKBACK_MS));
    const completed = await client.completedBetween(since, now);

    const byTodoistId = new Map(open.map((l) => [l.todoist_id, l]));
    const tasks = new Map(
      this.deps.service.listAllComputed().map((t) => [t.id, t]),
    );
    for (const done of completed) {
      const link = byTodoistId.get(done.id);
      if (!link) continue; // not ours, or already handled
      byTodoistId.delete(done.id);
      const task = tasks.get(link.task_id);
      if (task) {
        // Drop the link first: addLog fires a mutation, and the push it
        // triggers must not try to close a task that is already closed.
        repo.deleteLink(link.task_id);
        await this.deps.service.addLog(
          task.slug,
          {
            maintenance_date: done.completed_at,
            // The meter reading now — the closest we have to the moment it
            // was ticked off. Runtime-based schedules restart from it.
            runtime_hours:
              task.current_runtime != null
                ? Math.round(task.current_runtime * 10) / 10
                : null,
            notes: this.text().completed,
            // Stock lives behind the user's SignalK session, which a
            // background sync doesn't have: leave it to the user.
            consume_stock: false,
          },
          TODOIST_LOGGED_BY,
        );
      } else {
        repo.deleteLink(link.task_id);
      }
    }
    repo.setLastPoll(now.toISOString());
  }

  /** Bring Todoist in line with which tasks are due right now. */
  private async push(): Promise<void> {
    const repo = this.deps.repo;
    const project = repo.project();
    const tasks = this.deps.service.listAllComputed();
    const links = new Map(repo.links().map((l) => [l.task_id, l]));

    for (const task of tasks) {
      const link = links.get(task.id);
      links.delete(task.id);
      await this.guard(task.slug, async () => {
        if (isDue(task)) {
          const payload = this.payload(task);
          if (!link) {
            if (project) await this.create(task, payload, project.id);
          } else if (!link.dismissed && link.synced_hash !== payload.hash) {
            await this.update(link, payload);
          }
        } else if (link) {
          await this.finish(link, 'close');
        }
      });
    }
    // Whatever is left points at a task that no longer exists.
    for (const link of links.values()) {
      await this.guard(`task #${link.task_id}`, () =>
        this.finish(link, 'delete'),
      );
    }
  }

  private async create(
    task: TaskDTO,
    payload: Payload,
    projectId: string,
  ): Promise<void> {
    const client = this.requireClient();
    const { hash, due_date, ...fields } = payload;
    const body = {
      ...fields,
      project_id: projectId,
      ...(due_date ? { due_date } : {}),
    };
    let sectionId = await this.sectionFor(task, projectId);
    let created;
    try {
      created = await client.createTask({ ...body, section_id: sectionId });
    } catch (err) {
      // The section was deleted in Todoist: make a new one and retry once.
      if (!(sectionId && err instanceof TodoistError && err.status >= 400))
        throw err;
      this.deps.repo.deleteSection(projectId, task.equipment_id!);
      sectionId = await this.sectionFor(task, projectId);
      created = await client.createTask({ ...body, section_id: sectionId });
    }
    this.deps.repo.insertLink({
      task_id: task.id,
      todoist_id: created.id,
      project_id: projectId,
      synced_hash: hash,
      created_at: this.now().toISOString(),
    });
  }

  private async update(link: TodoistLinkRow, payload: Payload): Promise<void> {
    const { hash, ...update } = payload;
    try {
      await this.requireClient().updateTask(link.todoist_id, update);
      this.deps.repo.setHash(link.task_id, hash);
    } catch (err) {
      // Deleted on Todoist's side: respect that until the task is done.
      if (err instanceof TodoistError && err.isNotFound)
        this.deps.repo.dismiss(link.task_id);
      else throw err;
    }
  }

  /** The task stopped being due (close) or no longer exists (delete). */
  private async finish(
    link: TodoistLinkRow,
    how: 'close' | 'delete',
  ): Promise<void> {
    if (!link.dismissed) {
      const client = this.requireClient();
      try {
        if (how === 'close') await client.closeTask(link.todoist_id);
        else await client.deleteTask(link.todoist_id);
      } catch (err) {
        if (!(err instanceof TodoistError && err.isNotFound)) throw err;
      }
    }
    this.deps.repo.deleteLink(link.task_id);
  }

  /** The equipment's section in the project, created (or renamed) on demand.
   * Tasks without equipment go at the project's top level. */
  private async sectionFor(
    task: TaskDTO,
    projectId: string,
  ): Promise<string | undefined> {
    if (task.equipment_id == null || !task.equipment_name) return undefined;
    const client = this.requireClient();
    const repo = this.deps.repo;
    const name = task.equipment_name;
    const known = repo.section(projectId, task.equipment_id);
    if (known) {
      if (known.name === name) return known.section_id;
      try {
        await client.renameSection(known.section_id, name);
        repo.saveSection({ ...known, name });
        return known.section_id;
      } catch (err) {
        if (!(err instanceof TodoistError && err.isNotFound)) throw err;
        repo.deleteSection(projectId, task.equipment_id);
      }
    }
    const section = await client.createSection(projectId, name);
    repo.saveSection({
      project_id: projectId,
      equipment_id: task.equipment_id,
      section_id: section.id,
      name,
    });
    return section.id;
  }

  private payload(task: TaskDTO): Payload {
    const t = this.text();
    const parts: string[] = [];
    if (task.description?.trim()) parts.push(task.description.trim());
    if (task.due_runtime_at != null)
      parts.push(t.runtime(Math.round(task.due_runtime_at * 10) / 10));
    const url = buildTaskUrl(this.deps.options.baseUrl, task.slug);
    if (url) parts.push(`[${t.open}](${url})`);
    const update: TodoistTaskUpdate = {
      content: task.name,
      description: parts.join('\n\n'),
      priority: task.status === 'overdue' ? 4 : 3,
      due_date: nextDueDate(task),
    };
    return { ...update, hash: JSON.stringify(update) };
  }

  /** One task's failure doesn't stop the others — unless Todoist is
   * unreachable or refuses the token, where every call would fail alike. */
  private async guard(label: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      if (
        err instanceof TodoistError &&
        (err.status === 0 || err.status === 401 || err.status === 403)
      )
        throw err;
      const message = err instanceof Error ? err.message : String(err);
      this.deps.app?.error?.(
        `${PLUGIN_ID}: Todoist sync of ${label} failed: ${message}`,
      );
      this.lastError = message;
    }
  }

  private requireClient(): TodoistClient {
    if (!this.client)
      throw new ApiError(
        409,
        'todoist_disconnected',
        'Todoist is not connected: enter an API token in Settings',
      );
    return this.client;
  }

  private makeClient(token: string): TodoistClient {
    return this.deps.clientFor
      ? this.deps.clientFor(token)
      : new TodoistClient({ token });
  }

  /** Poll while the plugin runs and a token is saved. */
  private startPolling(): void {
    if (!this.started || !this.client || this.timer) return;
    const everyMs =
      Math.max(1, this.deps.options.pollIntervalMinutes) * MINUTE_MS;
    this.timer = setInterval(() => void this.syncNow(), everyMs);
    void this.syncNow();
  }

  private stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    this.timer = null;
    this.debounce = null;
  }

  private text() {
    return TEXT[this.deps.options.language] ?? TEXT.en;
  }

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }
}

function isDue(task: TaskDTO): boolean {
  return (
    !task.is_archived &&
    (task.status === 'due_soon' || task.status === 'overdue')
  );
}

/** The calendar date the task falls due: the sooner of the recurring
 * schedule and the one-time due date. Runtime-only tasks have none. */
function nextDueDate(task: TaskDTO): string | null {
  const dates = [task.scheduled_due_date, task.due_date]
    .filter((d): d is string => !!d)
    .map((d) => d.slice(0, 10))
    .sort();
  return dates.length ? dates[0] : null;
}

function toApiError(err: unknown): unknown {
  if (err instanceof TodoistError)
    return new ApiError(502, 'todoist_error', err.message);
  return err;
}
