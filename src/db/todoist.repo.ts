import type { DatabaseSync } from 'node:sqlite';

/** A Todoist task the plugin created for a due maintenance task (§10.5). */
export interface TodoistLinkRow {
  task_id: number;
  todoist_id: string;
  project_id: string;
  synced_hash: string;
  dismissed: number;
  created_at: string;
}

export interface TodoistSectionRow {
  project_id: string;
  equipment_id: number;
  section_id: string;
  name: string;
}

const PROJECT_ID = 'todoist.project_id';
const PROJECT_NAME = 'todoist.project_name';
const LAST_POLL = 'todoist.last_poll';
const API_TOKEN = 'todoist.api_token';

/** Persistence for the Todoist sync: links, sections, and its settings —
 * API token, project — kept in `meta`, since they're entered in the webapp,
 * not the plugin config. */
export class TodoistRepo {
  constructor(private db: DatabaseSync) {}

  // ---- links ----

  links(): TodoistLinkRow[] {
    return this.db
      .prepare(`SELECT * FROM todoist_tasks ORDER BY task_id`)
      .all() as unknown as TodoistLinkRow[];
  }

  insertLink(row: Omit<TodoistLinkRow, 'dismissed'>): void {
    this.db
      .prepare(
        `INSERT INTO todoist_tasks (task_id, todoist_id, project_id, synced_hash, dismissed, created_at)
         VALUES (?, ?, ?, ?, 0, ?)
         ON CONFLICT(task_id) DO UPDATE SET todoist_id = excluded.todoist_id,
           project_id = excluded.project_id, synced_hash = excluded.synced_hash,
           dismissed = 0, created_at = excluded.created_at`,
      )
      .run(
        row.task_id,
        row.todoist_id,
        row.project_id,
        row.synced_hash,
        row.created_at,
      );
  }

  setHash(taskId: number, hash: string): void {
    this.db
      .prepare(`UPDATE todoist_tasks SET synced_hash = ? WHERE task_id = ?`)
      .run(hash, taskId);
  }

  dismiss(taskId: number): void {
    this.db
      .prepare(`UPDATE todoist_tasks SET dismissed = 1 WHERE task_id = ?`)
      .run(taskId);
  }

  deleteLink(taskId: number): void {
    this.db.prepare(`DELETE FROM todoist_tasks WHERE task_id = ?`).run(taskId);
  }

  // ---- sections ----

  section(projectId: string, equipmentId: number): TodoistSectionRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM todoist_sections WHERE project_id = ? AND equipment_id = ?`,
      )
      .get(projectId, equipmentId) as TodoistSectionRow | undefined;
    return row ?? null;
  }

  saveSection(row: TodoistSectionRow): void {
    this.db
      .prepare(
        `INSERT INTO todoist_sections (project_id, equipment_id, section_id, name)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, equipment_id) DO UPDATE SET
           section_id = excluded.section_id, name = excluded.name`,
      )
      .run(row.project_id, row.equipment_id, row.section_id, row.name);
  }

  deleteSection(projectId: string, equipmentId: number): void {
    this.db
      .prepare(
        `DELETE FROM todoist_sections WHERE project_id = ? AND equipment_id = ?`,
      )
      .run(projectId, equipmentId);
  }

  // ---- settings (meta) ----

  apiToken(): string | null {
    return this.getMeta(API_TOKEN);
  }

  setApiToken(token: string | null): void {
    if (token) this.setMeta(API_TOKEN, token);
    else this.deleteMeta(API_TOKEN);
  }

  project(): { id: string; name: string } | null {
    const id = this.getMeta(PROJECT_ID);
    return id ? { id, name: this.getMeta(PROJECT_NAME) ?? '' } : null;
  }

  setProject(project: { id: string; name: string } | null): void {
    if (project) {
      this.setMeta(PROJECT_ID, project.id);
      this.setMeta(PROJECT_NAME, project.name);
    } else {
      this.deleteMeta(PROJECT_ID);
      this.deleteMeta(PROJECT_NAME);
    }
  }

  lastPoll(): string | null {
    return this.getMeta(LAST_POLL);
  }

  setLastPoll(iso: string): void {
    this.setMeta(LAST_POLL, iso);
  }

  private getMeta(key: string): string | null {
    const row = this.db
      .prepare(`SELECT value FROM meta WHERE key = ?`)
      .get(key) as { value: string } | undefined;
    return row ? row.value : null;
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  private deleteMeta(key: string): void {
    this.db.prepare(`DELETE FROM meta WHERE key = ?`).run(key);
  }
}
