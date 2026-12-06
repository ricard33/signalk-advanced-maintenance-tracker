/**
 * Signals-backed resource hooks + mutations over the plugin REST API (§7.6).
 * Mutations invalidate the affected keys on success so the UI updates
 * immediately instead of waiting for the next poll.
 */
import { apiFetch, buildQuery } from './client.js';
import { useResource, invalidate } from './resource.js';

/** @typedef {import('../types.js').TaskDTO} TaskDTO */
/** @typedef {import('../types.js').LogDTO} LogDTO */
/** @typedef {import('../types.js').TagDTO} TagDTO */
/** @typedef {import('../types.js').TaskInput} TaskInput */
/** @typedef {import('../types.js').LogInput} LogInput */
/** @typedef {import('../types.js').EquipmentDTO} EquipmentDTO */
/** @typedef {import('../types.js').EquipmentInput} EquipmentInput */

/** Default poll interval for live-updating lists (§7.6). */
export const POLL_MS = 5000;

/** @param {string} slug */
function encodeSlug(slug) {
  return encodeURIComponent(slug);
}

/**
 * @param {Record<string, string|number|undefined|null>} [params]
 * @returns {import('./resource.js').ResourceState<import('../types.js').Page<TaskDTO>>}
 */
export function useTasks(params) {
  const query = buildQuery(params);
  return useResource('tasks' + query, () => apiFetch('/tasks' + query), {
    refetchInterval: POLL_MS,
  });
}

/**
 * The first `pageCount` pages of a task list as one merged page, for views
 * that grow with a "load more" button. All pages are refetched together on
 * each poll, so the merged list stays live; a task that slips across a page
 * boundary between two requests is kept once.
 * @param {Record<string, string|number|undefined|null>} params must set `pageSize`
 * @param {number} pageCount
 * @returns {import('./resource.js').ResourceState<import('../types.js').Page<TaskDTO>>}
 */
export function useTaskPages(params, pageCount) {
  const key = 'tasks' + buildQuery(params) + '&pages=' + pageCount;
  return useResource(
    key,
    () => {
      const requests = [];
      for (let page = 1; page <= pageCount; page++) {
        requests.push(
          apiFetch('/tasks' + buildQuery(Object.assign({}, params, { page }))),
        );
      }
      return Promise.all(requests).then((pages) => {
        /** @type {Record<string, boolean>} */
        const seen = {};
        /** @type {TaskDTO[]} */
        const data = [];
        pages.forEach((p) => {
          p.data.forEach((/** @type {TaskDTO} */ t) => {
            if (seen[t.id]) return;
            seen[t.id] = true;
            data.push(t);
          });
        });
        const last = pages[pages.length - 1];
        return {
          data: data,
          total: last.total,
          page: 1,
          pageSize: last.pageSize * pages.length,
        };
      });
    },
    { refetchInterval: POLL_MS },
  );
}

/**
 * @param {string} slug
 * @returns {import('./resource.js').ResourceState<TaskDTO>}
 */
export function useTask(slug) {
  return useResource(
    'task/' + slug,
    () => apiFetch('/tasks/' + encodeSlug(slug)),
    {
      refetchInterval: POLL_MS,
    },
  );
}

/**
 * @param {string} slug
 * @returns {import('./resource.js').ResourceState<{data: LogDTO[]}>}
 */
export function useTaskLogs(slug) {
  return useResource(
    'task/' + slug + '/logs',
    () => apiFetch('/tasks/' + encodeSlug(slug) + '/logs'),
    {
      refetchInterval: POLL_MS,
    },
  );
}

/**
 * @param {Record<string, string|number|undefined|null>} [params]
 * @returns {import('./resource.js').ResourceState<import('../types.js').Page<LogDTO>>}
 */
export function useLogs(params) {
  const query = buildQuery(params);
  return useResource('logs' + query, () => apiFetch('/logs' + query), {
    refetchInterval: POLL_MS,
  });
}

/**
 * @returns {import('./resource.js').ResourceState<{data: TagDTO[]}>}
 */
export function useTags() {
  return useResource('tags', () => apiFetch('/tags'), {
    refetchInterval: POLL_MS,
  });
}

/**
 * @param {Record<string, string|number|undefined|null>} [params]
 * @returns {import('./resource.js').ResourceState<import('../types.js').Page<EquipmentDTO>>}
 */
export function useEquipmentList(params) {
  const query = buildQuery(params);
  return useResource(
    'equipment' + query,
    () => apiFetch('/equipment' + query),
    {
      refetchInterval: POLL_MS,
    },
  );
}

/**
 * @param {string} slug
 * @returns {import('./resource.js').ResourceState<EquipmentDTO>}
 */
export function useEquipment(slug) {
  return useResource(
    'equipment/' + slug,
    () => apiFetch('/equipment/' + encodeSlug(slug)),
    { refetchInterval: POLL_MS },
  );
}

/**
 * Flat list of all equipment, for `<select>`s and equipment-tag pre-fill.
 * @returns {import('./resource.js').ResourceState<import('../types.js').Page<EquipmentDTO>>}
 */
export function useEquipmentOptions() {
  return useResource(
    'equipment?pageSize=500',
    () => apiFetch('/equipment?pageSize=500'),
    { refetchInterval: POLL_MS },
  );
}

/**
 * Plugin health/version (§8.5). Fetched once; the version can't change
 * without a server restart, so no polling.
 * @returns {import('./resource.js').ResourceState<{ version: string, defaults: { runtime_warning_hours: number, time_warning_days: number } }>}
 */
export function useHealth() {
  return useResource('health', () => apiFetch('/health'));
}

/**
 * Todoist sync state (§7.4 Settings, §8.8). Polled, so the last-sync time
 * and error stay current while the page is open.
 * @returns {import('./resource.js').ResourceState<import('../types.js').TodoistStatus>}
 */
export function useTodoistStatus() {
  return useResource('todoist', () => apiFetch('/todoist'), {
    refetchInterval: POLL_MS,
  });
}

/**
 * The user's Todoist projects, for the destination picker. Not polled: each
 * fetch is a call to Todoist.
 * @returns {import('./resource.js').ResourceState<{ data: { id: string, name: string }[] }>}
 */
export function useTodoistProjects() {
  return useResource('todoist/projects', () => apiFetch('/todoist/projects'));
}

// ---- mutations ----

/**
 * @param {TaskInput} input
 * @returns {Promise<TaskDTO>}
 */
export async function createTask(input) {
  const task = await apiFetch('/tasks', { method: 'POST', body: input });
  invalidate('tasks', 'tags', 'equipment');
  return task;
}

/**
 * @param {string} slug
 * @param {TaskInput} input
 * @returns {Promise<TaskDTO>}
 */
export async function updateTask(slug, input) {
  const task = await apiFetch('/tasks/' + encodeSlug(slug), {
    method: 'PUT',
    body: input,
  });
  invalidate('tasks', 'task/' + slug, 'tags', 'logs', 'equipment');
  if (task && task.slug !== slug) invalidate('task/' + task.slug);
  return task;
}

/** @param {string} slug */
export async function deleteTask(slug) {
  await apiFetch('/tasks/' + encodeSlug(slug), { method: 'DELETE' });
  invalidate('tasks', 'task/' + slug, 'tags', 'logs', 'equipment');
}

/**
 * Mark complete (§7.5): create a log entry for the task.
 * @param {string} slug
 * @param {LogInput} input
 * @returns {Promise<LogDTO>}
 */
export async function addLog(slug, input) {
  const entry = await apiFetch('/tasks/' + encodeSlug(slug) + '/logs', {
    method: 'POST',
    body: input,
  });
  invalidate('tasks', 'task/' + slug, 'logs', 'tags', 'equipment');
  return entry;
}

/**
 * Standalone (non-task) log entry (§7.4): work worth recording that isn't
 * tied to any maintenance task — a title stands in for the task name.
 * @param {LogInput} input
 * @returns {Promise<LogDTO>}
 */
export async function addStandaloneLog(input) {
  const entry = await apiFetch('/logs', { method: 'POST', body: input });
  invalidate('logs', 'tags', 'equipment');
  return entry;
}

/**
 * @param {number} id
 * @param {LogInput} input
 * @returns {Promise<LogDTO>}
 */
export async function updateLog(id, input) {
  const entry = await apiFetch('/logs/' + id, { method: 'PUT', body: input });
  invalidate('tasks', 'logs', 'tags', 'equipment');
  if (entry && entry.task_slug) invalidate('task/' + entry.task_slug);
  return entry;
}

/**
 * @param {number} id
 * @param {string} [taskSlug] invalidates that task's detail/logs when known
 */
export async function deleteLog(id, taskSlug) {
  await apiFetch('/logs/' + id, { method: 'DELETE' });
  invalidate('tasks', 'logs', 'tags', 'equipment');
  if (taskSlug) invalidate('task/' + taskSlug);
}

/**
 * @param {EquipmentInput} input
 * @returns {Promise<EquipmentDTO>}
 */
export async function createEquipment(input) {
  const eq = await apiFetch('/equipment', { method: 'POST', body: input });
  invalidate('equipment', 'tags');
  return eq;
}

/**
 * @param {string} slug
 * @param {EquipmentInput} input
 * @returns {Promise<EquipmentDTO>}
 */
export async function updateEquipment(slug, input) {
  const eq = await apiFetch('/equipment/' + encodeSlug(slug), {
    method: 'PUT',
    body: input,
  });
  // equipment_name shows on task/log rows, so refresh those lists too.
  invalidate('equipment', 'tags', 'tasks', 'task', 'logs');
  return eq;
}

/** @param {string} slug */
export async function deleteEquipment(slug) {
  await apiFetch('/equipment/' + encodeSlug(slug), { method: 'DELETE' });
  invalidate('equipment', 'tags', 'tasks', 'task', 'logs');
}

/**
 * @param {string|null} projectId null = stop adding tasks to Todoist
 * @returns {Promise<import('../types.js').TodoistStatus>}
 */
export async function setTodoistProject(projectId) {
  const status = await apiFetch('/todoist/project', {
    method: 'PUT',
    body: { project_id: projectId },
  });
  invalidate('todoist');
  return status;
}

/**
 * Save the Todoist API token; the server checks it with Todoist first.
 * @param {string} token
 * @returns {Promise<import('../types.js').TodoistStatus>}
 */
export async function setTodoistToken(token) {
  const status = await apiFetch('/todoist/token', {
    method: 'PUT',
    body: { token },
  });
  invalidate('todoist');
  return status;
}

/** Forget the Todoist token. @returns {Promise<import('../types.js').TodoistStatus>} */
export async function disconnectTodoist() {
  const status = await apiFetch('/todoist/token', { method: 'DELETE' });
  invalidate('todoist');
  return status;
}

/** Run a Todoist sync now. @returns {Promise<import('../types.js').TodoistStatus>} */
export async function syncTodoist() {
  const status = await apiFetch('/todoist/sync', { method: 'POST' });
  // a sync can log completions, which changes tasks and the log
  invalidate('todoist', 'tasks', 'task', 'logs', 'equipment');
  return status;
}
