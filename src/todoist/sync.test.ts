import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TODOIST_OPTIONS, TodoistOptions } from '../config';
import { openDatabase } from '../db/database';
import { TodoistRepo } from '../db/todoist.repo';
import { MaintenanceService } from '../service';
import {
  CompletedTask,
  NewTodoistTask,
  TodoistClient,
  TodoistError,
  TodoistTaskUpdate,
} from './client';
import { TodoistSync, TODOIST_LOGGED_BY } from './sync';

interface FakeTask extends NewTodoistTask {
  id: string;
  state: 'open' | 'closed' | 'deleted';
}

/** In-memory stand-in for the Todoist API, with the same failure modes. */
class FakeTodoist {
  projects = [
    { id: 'p1', name: 'Boat' },
    { id: 'p2', name: 'Home' },
  ];
  tasks = new Map<string, FakeTask>();
  sections = new Map<
    string,
    { id: string; name: string; project_id: string }
  >();
  completed: CompletedTask[] = [];
  offline = false;
  calls: string[] = [];
  private seq = 0;

  async listProjects() {
    this.hit('listProjects');
    return this.projects;
  }
  async createSection(projectId: string, name: string) {
    this.hit('createSection');
    const section = { id: `s${++this.seq}`, name, project_id: projectId };
    this.sections.set(section.id, section);
    return section;
  }
  async renameSection(id: string, name: string) {
    this.hit('renameSection');
    const section = this.sections.get(id);
    if (!section) throw new TodoistError(404, 'no such section');
    section.name = name;
    return section;
  }
  async createTask(task: NewTodoistTask) {
    this.hit('createTask');
    if (task.section_id && !this.sections.has(task.section_id))
      throw new TodoistError(400, 'section not found');
    const created: FakeTask = { ...task, id: `t${++this.seq}`, state: 'open' };
    this.tasks.set(created.id, created);
    return {
      id: created.id,
      project_id: task.project_id,
      section_id: task.section_id ?? null,
      content: task.content,
    };
  }
  async updateTask(id: string, update: TodoistTaskUpdate) {
    this.hit('updateTask');
    const task = this.openTask(id);
    Object.assign(task, update, { due_date: update.due_date ?? undefined });
    return { id, project_id: task.project_id, section_id: null, content: '' };
  }
  async closeTask(id: string) {
    this.hit('closeTask');
    this.openTask(id).state = 'closed';
  }
  async deleteTask(id: string) {
    this.hit('deleteTask');
    this.openTask(id).state = 'deleted';
  }
  async completedBetween(since: Date, until: Date) {
    this.hit('completedBetween');
    return this.completed.filter((c) => {
      const at = Date.parse(c.completed_at);
      return at >= since.getTime() && at < until.getTime();
    });
  }

  /** The user ticks a task off in the Todoist app. */
  complete(id: string, at: Date) {
    this.openTask(id).state = 'closed';
    this.completed.push({ id, completed_at: at.toISOString() });
  }

  open(): FakeTask[] {
    return [...this.tasks.values()].filter((t) => t.state === 'open');
  }

  private openTask(id: string): FakeTask {
    const task = this.tasks.get(id);
    if (!task || task.state !== 'open')
      throw new TodoistError(404, 'task not found');
    return task;
  }
  private hit(name: string) {
    if (this.offline) throw new TodoistError(0, 'Todoist unreachable: offline');
    this.calls.push(name);
  }
}

let clock: Date;
let runtime: Record<string, number>;
let service: MaintenanceService;
let repo: TodoistRepo;
let todoist: FakeTodoist;
let sync: TodoistSync;

/** Todoist accepts any token but this one. */
const BAD_TOKEN = 'bad-token';

function makeSync(options: Partial<TodoistOptions> = {}) {
  return new TodoistSync({
    service,
    repo,
    options: { ...DEFAULT_TODOIST_OPTIONS, ...options },
    clientFor: (token) =>
      (token === BAD_TOKEN
        ? {
            listProjects: async () => {
              throw new TodoistError(401, 'Todoist rejected the API token');
            },
          }
        : todoist) as unknown as TodoistClient,
    now: () => clock,
  });
}

/** A yearly task last done 2025-07-12: due 2026-07-12, i.e. due soon on
 * 2026-07-09 (7-day lead), overdue from 2026-07-13. */
function yearlyTask(name: string, extra: Record<string, unknown> = {}) {
  return service.createTask({
    name,
    time_interval: 12,
    time_interval_unit: 'months',
    last_maintenance: '2025-07-12T00:00:00.000Z',
    ...extra,
  });
}

beforeEach(() => {
  clock = new Date('2026-07-09T12:00:00Z');
  runtime = {};
  const db = openDatabase(':memory:');
  service = new MaintenanceService(db, {
    getRuntime: (p) => runtime[p] ?? null,
    config: { runtimeNotifyLeadHours: 10, timeNotifyLeadDays: 7 },
    now: () => clock,
  });
  repo = new TodoistRepo(db);
  repo.setApiToken('token');
  repo.setProject({ id: 'p1', name: 'Boat' });
  todoist = new FakeTodoist();
  sync = makeSync();
});

describe('TodoistSync push (§10.5)', () => {
  it('adds a Todoist task for a due-soon task, in its equipment section', async () => {
    const engine = service.createEquipment({ name: 'Port engine' });
    yearlyTask('Impeller', {
      equipment_id: engine.id,
      description: 'Spare in the bilge locker.',
    });
    yearlyTask('Not due yet', { last_maintenance: '2026-06-01T00:00:00.000Z' });

    await sync.syncNow();

    const open = todoist.open();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      content: 'Impeller',
      project_id: 'p1',
      priority: 3,
      due_date: '2026-07-12',
      description: 'Spare in the bilge locker.',
    });
    const section = todoist.sections.get(open[0].section_id!);
    expect(section).toMatchObject({ name: 'Port engine', project_id: 'p1' });
    expect(sync.status()).toMatchObject({ openTasks: 1, lastError: null });

    // A second run with nothing changed calls nothing but the completions read.
    todoist.calls = [];
    await sync.syncNow();
    expect(todoist.calls).toEqual(['completedBetween']);
  });

  it('reuses the equipment section and puts equipment-less tasks at the top', async () => {
    const engine = service.createEquipment({ name: 'Port engine' });
    yearlyTask('Impeller', { equipment_id: engine.id });
    yearlyTask('Belt', { equipment_id: engine.id });
    yearlyTask('Flares');
    await sync.syncNow();

    expect(todoist.sections.size).toBe(1);
    const flares = todoist.open().find((t) => t.content === 'Flares');
    expect(flares?.section_id).toBeUndefined();
  });

  it('adds nothing until a project is chosen', async () => {
    repo.setProject(null);
    yearlyTask('Impeller');
    await sync.syncNow();
    expect(todoist.open()).toHaveLength(0);
  });

  it('raises the priority once the task is overdue', async () => {
    yearlyTask('Impeller');
    await sync.syncNow();
    clock = new Date('2026-07-15T12:00:00Z');
    await sync.syncNow();
    expect(todoist.open()[0].priority).toBe(4);
  });

  it('closes the Todoist task when the task is completed in the plugin', async () => {
    const task = yearlyTask('Impeller');
    await sync.syncNow();
    await service.addLog(
      task.slug,
      { maintenance_date: clock.toISOString() },
      'admin',
    );
    await sync.syncNow();

    expect(todoist.open()).toHaveLength(0);
    expect([...todoist.tasks.values()][0].state).toBe('closed');
    expect(repo.links()).toHaveLength(0);
  });

  it('deletes the Todoist task when the task is deleted', async () => {
    const task = yearlyTask('Impeller');
    await sync.syncNow();
    service.deleteTask(task.slug);
    await sync.syncNow();

    expect([...todoist.tasks.values()][0].state).toBe('deleted');
    expect(repo.links()).toHaveLength(0);
  });

  it('renames the section when the equipment is renamed', async () => {
    const engine = service.createEquipment({ name: 'Port engine' });
    yearlyTask('Impeller', { equipment_id: engine.id });
    await sync.syncNow();
    service.updateEquipment(engine.slug, { name: 'Port diesel' });
    yearlyTask('Belt', { equipment_id: engine.id });
    await sync.syncNow();

    expect([...todoist.sections.values()].map((s) => s.name)).toEqual([
      'Port diesel',
    ]);
  });

  it('recreates a section that was deleted in Todoist', async () => {
    const engine = service.createEquipment({ name: 'Port engine' });
    yearlyTask('Impeller', { equipment_id: engine.id });
    await sync.syncNow();
    todoist.sections.clear();
    yearlyTask('Belt', { equipment_id: engine.id });
    await sync.syncNow();

    const belt = todoist.open().find((t) => t.content === 'Belt')!;
    expect(todoist.sections.get(belt.section_id!)?.name).toBe('Port engine');
  });

  it("doesn't recreate a Todoist task the user deleted there", async () => {
    yearlyTask('Impeller');
    await sync.syncNow();
    const id = todoist.open()[0].id;
    todoist.tasks.get(id)!.state = 'deleted';
    clock = new Date('2026-07-15T12:00:00Z'); // overdue: wants an update
    await sync.syncNow();
    await sync.syncNow();

    expect(todoist.calls.filter((c) => c === 'createTask')).toHaveLength(1);
    expect(sync.status().openTasks).toBe(0);
  });

  it('puts the engine-hours target and a link in the description', async () => {
    runtime['propulsion.port.runTime'] = 195;
    service.createTask({
      name: 'Oil change',
      runtime_interval: 200,
      runtime_path: 'propulsion.port.runTime',
      last_runtime: 0,
    });
    sync = makeSync({ language: 'fr', baseUrl: 'https://boat.local:3443/' });
    await sync.syncNow();

    const task = todoist.open()[0];
    expect(task.due_date).toBeUndefined();
    expect(task.description).toBe(
      'Heures moteur : échéance à 200 h\n\n' +
        '[Ouvrir dans Maintenance Tracker](https://boat.local:3443/signalk-advanced-maintenance-tracker/#/tasks/oil-change)',
    );
  });
});

describe('TodoistSync pull (§10.5)', () => {
  it('logs the maintenance when the Todoist task is completed', async () => {
    runtime['propulsion.port.runTime'] = 1234.56;
    const task = yearlyTask('Impeller', {
      runtime_path: 'propulsion.port.runTime',
    });
    await sync.syncNow();
    const doneAt = new Date('2026-07-10T08:30:00Z');
    todoist.complete(todoist.open()[0].id, doneAt);
    clock = new Date('2026-07-10T09:00:00Z');
    await sync.syncNow();

    const logs = service.listTaskLogs(task.slug);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      maintenance_date: doneAt.toISOString(),
      runtime_hours: 1234.6,
      logged_by: TODOIST_LOGGED_BY,
      notes: 'Completed in Todoist.',
    });
    expect(service.getTask(task.slug).status).toBe('ok');
    // handled once: no new Todoist task, nothing left linked
    expect(todoist.open()).toHaveLength(0);
    expect(repo.links()).toHaveLength(0);

    await sync.syncNow();
    expect(service.listTaskLogs(task.slug)).toHaveLength(1);
  });

  it('ignores completions of tasks it did not create', async () => {
    const task = yearlyTask('Impeller');
    await sync.syncNow();
    todoist.completed.push({
      id: 'someone-elses',
      completed_at: clock.toISOString(),
    });
    clock = new Date(clock.getTime() + 60_000);
    await sync.syncNow();
    expect(service.listTaskLogs(task.slug)).toHaveLength(0);
  });
});

describe('TodoistSync offline and settings', () => {
  it('records the error and catches up on the next run', async () => {
    yearlyTask('Impeller');
    todoist.offline = true;
    await sync.syncNow();
    expect(sync.status().lastError).toMatch(/unreachable/);
    expect(repo.links()).toHaveLength(0);

    todoist.offline = false;
    await sync.syncNow();
    expect(sync.status().lastError).toBeNull();
    expect(todoist.open()).toHaveLength(1);
  });

  it('only accepts a project that exists', async () => {
    await expect(sync.setProject('nope')).rejects.toMatchObject({
      status: 400,
      code: 'unknown_project',
    });
    const status = await sync.setProject('p2');
    expect(status.project).toEqual({ id: 'p2', name: 'Home' });
  });

  it('does nothing until a token is saved', async () => {
    repo.setApiToken(null);
    const off = makeSync();
    expect(off.isConnected()).toBe(false);
    expect(off.status().connected).toBe(false);
    await off.syncNow(); // no-op, no throw
    expect(todoist.calls).toEqual([]);
    await expect(off.listProjects()).rejects.toMatchObject({
      status: 409,
      code: 'todoist_disconnected',
    });
  });
});

describe('TodoistSync token (§10.5)', () => {
  beforeEach(() => {
    repo.setApiToken(null);
    sync = makeSync();
  });

  it('checks the token with Todoist before saving it', async () => {
    await expect(sync.connect('  ')).rejects.toMatchObject({
      status: 400,
      code: 'invalid_token',
    });
    await expect(sync.connect(BAD_TOKEN)).rejects.toMatchObject({
      status: 400,
      code: 'invalid_token',
      message: 'Todoist rejected this API token',
    });
    expect(repo.apiToken()).toBeNull();

    const status = await sync.connect(' good-token ');
    expect(repo.apiToken()).toBe('good-token');
    expect(status.connected).toBe(true);
    expect(status.project).toEqual({ id: 'p1', name: 'Boat' });
    expect(JSON.stringify(status)).not.toContain('good-token');
  });

  it('reports Todoist being unreachable as 502, saving nothing', async () => {
    todoist.offline = true;
    await expect(sync.connect('good-token')).rejects.toMatchObject({
      status: 502,
      code: 'todoist_error',
    });
    expect(repo.apiToken()).toBeNull();
  });

  it("drops the saved project when the new account doesn't have it", async () => {
    todoist.projects = [{ id: 'p9', name: 'Other account' }];
    const status = await sync.connect('good-token');
    expect(status.project).toBeNull();
  });

  it('syncs once connected, and stops on disconnect', async () => {
    await yearlyTask('Impeller');
    await sync.connect('good-token');
    await sync.syncNow();
    expect(todoist.open()).toHaveLength(1);

    const status = sync.disconnect();
    expect(status).toMatchObject({ connected: false, lastSyncAt: null });
    expect(repo.apiToken()).toBeNull();
    todoist.calls = [];
    await sync.syncNow();
    expect(todoist.calls).toEqual([]);
  });

  it('reads a saved token back on start', () => {
    repo.setApiToken('saved');
    expect(makeSync().isConnected()).toBe(true);
  });
});
