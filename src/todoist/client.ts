/**
 * Minimal Todoist API v1 client (§10.5) — only the calls the sync needs.
 * Plain fetch, no SDK: https://developer.todoist.com/api/v1/
 */

export const TODOIST_API_BASE = 'https://api.todoist.com/api/v1';

/** A failed Todoist call. `status` 0 = the request never got an answer
 * (offline, DNS, timeout) — the normal state of a boat at sea. */
export class TodoistError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'TodoistError';
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }
}

export interface TodoistProject {
  id: string;
  name: string;
}

export interface TodoistSection {
  id: string;
  name: string;
  project_id: string;
}

export interface TodoistTask {
  id: string;
  project_id: string;
  section_id: string | null;
  content: string;
}

export interface CompletedTask {
  id: string;
  completed_at: string;
}

export interface NewTodoistTask {
  content: string;
  description: string;
  project_id: string;
  section_id?: string;
  /** 4 = most urgent (red, "p1" in the Todoist apps), 1 = normal. */
  priority: number;
  due_date?: string;
}

export interface TodoistTaskUpdate {
  content: string;
  description: string;
  priority: number;
  /** YYYY-MM-DD, or null to clear the due date. */
  due_date: string | null;
}

export interface TodoistClientOptions {
  token: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  /** Per-request timeout; default 15 s. */
  timeoutMs?: number;
}

interface Page<T> {
  results?: T[];
  items?: T[];
  next_cursor: string | null;
}

export class TodoistClient {
  constructor(private opts: TodoistClientOptions) {}

  async listProjects(): Promise<TodoistProject[]> {
    const all = await this.paged<TodoistProject & { is_archived?: boolean }>(
      '/projects',
      { limit: '200' },
    );
    return all
      .filter((p) => !p.is_archived)
      .map((p) => ({ id: p.id, name: p.name }));
  }

  createSection(projectId: string, name: string): Promise<TodoistSection> {
    return this.request('POST', '/sections', { project_id: projectId, name });
  }

  renameSection(sectionId: string, name: string): Promise<TodoistSection> {
    return this.request('POST', `/sections/${enc(sectionId)}`, { name });
  }

  createTask(task: NewTodoistTask): Promise<TodoistTask> {
    return this.request('POST', '/tasks', task);
  }

  updateTask(id: string, update: TodoistTaskUpdate): Promise<TodoistTask> {
    const { due_date, ...rest } = update;
    // Todoist clears a due date with due_string "no date"; due_date: null is
    // not accepted on every account.
    const body =
      due_date === null
        ? { ...rest, due_string: 'no date' }
        : { ...rest, due_date };
    return this.request('POST', `/tasks/${enc(id)}`, body);
  }

  async closeTask(id: string): Promise<void> {
    await this.request('POST', `/tasks/${enc(id)}/close`);
  }

  async deleteTask(id: string): Promise<void> {
    await this.request('DELETE', `/tasks/${enc(id)}`);
  }

  /** Tasks completed in [since, until), across all projects. */
  completedBetween(since: Date, until: Date): Promise<CompletedTask[]> {
    return this.paged<CompletedTask>('/tasks/completed/by_completion_date', {
      since: since.toISOString(),
      until: until.toISOString(),
      limit: '200',
    });
  }

  private async paged<T>(
    path: string,
    query: Record<string, string>,
  ): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | null = null;
    // Bounded, so a misbehaving cursor can't loop forever.
    for (let i = 0; i < 50; i++) {
      const params = new URLSearchParams(query);
      if (cursor) params.set('cursor', cursor);
      const page: Page<T> = await this.request(
        'GET',
        `${path}?${params.toString()}`,
      );
      out.push(...(page.results ?? page.items ?? []));
      cursor = page.next_cursor;
      if (!cursor) break;
    }
    return out;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const fetchImpl = this.opts.fetchImpl ?? fetch;
    const url = (this.opts.baseUrl ?? TODOIST_API_BASE) + path;
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.opts.token}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 15000),
      });
    } catch (err) {
      throw new TodoistError(
        0,
        `Todoist unreachable: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new TodoistError(
        res.status,
        res.status === 401 || res.status === 403
          ? 'Todoist rejected the API token'
          : `Todoist ${method} ${path.split('?')[0]} failed: HTTP ${res.status}${detail ? ` — ${detail}` : ''}`,
      );
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

function enc(id: string): string {
  return encodeURIComponent(id);
}
