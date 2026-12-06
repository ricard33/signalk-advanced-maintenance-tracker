/**
 * Settings (§7.4): the Todoist sync — connecting with an API token, the
 * destination project, status, and a "Sync now" button. The token is checked
 * with Todoist when saved and never sent back. Changes need a login (§7.7).
 */
import { html } from '../lib/html.js';
import { tr } from '../lib/i18n.js';
import { useState } from '../../vendor/preact-hooks.js';
import {
  useTodoistStatus,
  useTodoistProjects,
  setTodoistProject,
  setTodoistToken,
  disconnectTodoist,
  syncTodoist,
} from '../api/hooks.js';
import { useAuth } from '../auth/auth.js';
import { formatDateTime } from '../lib/format.js';
import { toast } from '../lib/toasts.js';
import { StatTable } from '../components/StatTable.js';
import { FormError } from '../components/FormError.js';
import { ConfirmModal } from '../components/ConfirmModal.js';

/** @typedef {import('../types.js').TodoistStatus} TodoistStatus */

export function SettingsPage() {
  const auth = useAuth();
  const statusRes = useTodoistStatus();
  const status = statusRes.data;

  return html`
    <div>
      <div class="page-header">
        <h1 class="page-title">${tr('Settings')}</h1>
      </div>
      <div class="card settings-card">
        <h3>${tr('Todoist')}</h3>
        ${
          statusRes.error && !status
            ? html`<div class="error-box">
                ${tr('Failed to load the Todoist status: {error}', {
                  error: statusRes.error.message,
                })}
              </div>`
            : !status
              ? html`<div class="table-loading">${tr('Loading…')}</div>`
              : !status.connected
                ? auth.isLoggedIn
                  ? html`<${TokenForm} />`
                  : html`<p class="muted" style="margin:0">
                      ${tr('Todoist is not connected. Log in to connect it.')}
                    </p>`
                : html`<${TodoistSettings}
                    status=${status}
                    canEdit=${auth.isLoggedIn}
                  />`
        }
      </div>
    </div>
  `;
}

/** @param {{ status: TodoistStatus, canEdit: boolean }} props */
function TodoistSettings(props) {
  const status = props.status;
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const onSync = async () => {
    setSyncing(true);
    try {
      const next = await syncTodoist();
      if (next.lastError) toast(next.lastError, 'error');
      else toast(tr('Todoist is up to date.'), 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSyncing(false);
    }
  };

  return html`
    <p class="field-hint" style="margin:0 0 12px">
      ${tr(
        'Tasks that become due soon or overdue are added to the project below, in one section per equipment. Ticking one off in Todoist logs the maintenance here.',
      )}
    </p>
    ${
      props.canEdit
        ? html`<${ProjectPicker} current=${status.project} />`
        : null
    }
    <${StatTable}
      rows=${[
        {
          label: tr('Project'),
          value: status.project
            ? status.project.name
            : tr('None — nothing is added to Todoist'),
        },
        { label: tr('Open Todoist tasks'), value: String(status.openTasks) },
        {
          label: tr('Last sync'),
          value: status.lastSyncAt
            ? formatDateTime(status.lastSyncAt)
            : tr('Not yet'),
        },
        {
          label: tr('Completions checked'),
          value: tr('every {n} min', { n: status.pollIntervalMinutes }),
        },
      ]}
    />
    ${
      status.lastError
        ? html`<div class="form-error" role="alert" style="margin-top:12px">
            ${tr('Last sync failed: {error}', { error: status.lastError })}
          </div>`
        : null
    }
    ${
      props.canEdit
        ? html`<div class="settings-actions">
            <button
              type="button"
              class="btn btn-primary"
              disabled=${syncing}
              onClick=${onSync}
            >
              <i class="bi bi-arrow-repeat" />${
                syncing ? tr('Syncing…') : tr('Sync now')
              }
            </button>
            <button
              type="button"
              class="btn"
              onClick=${() => setDisconnecting(true)}
            >
              <i class="bi bi-plug" />${tr('Disconnect')}
            </button>
          </div>`
        : html`<p class="field-hint" style="margin:12px 0 0">
            ${tr('Log in to choose the project or sync now.')}
          </p>`
    }
    ${
      disconnecting
        ? html`<${ConfirmModal}
            title=${tr('Disconnect Todoist')}
            message=${tr(
              'Forget the API token and stop syncing? Tasks already in Todoist stay there.',
            )}
            confirmLabel=${tr('Disconnect')}
            onConfirm=${async () => {
              await disconnectTodoist();
              toast(tr('Todoist disconnected.'), 'success');
              setDisconnecting(false);
            }}
            onClose=${() => setDisconnecting(false)}
          />`
        : null
    }
  `;
}

/** Connect Todoist: the user pastes their personal API token. */
function TokenForm() {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  /** @param {Event} e */
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await setTodoistToken(token);
      toast(tr('Todoist connected.'), 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return html`
    <form onSubmit=${submit}>
      <p class="field-hint" style="margin:0 0 12px">
        ${tr(
          'Connect Todoist to add tasks there when they become due soon or overdue, and log the maintenance when you tick them off.',
        )}
      </p>
      <${FormError} message=${error} />
      <div class="field">
        <label class="field-label" for="todoist-token"
          >${tr('Todoist API token')}</label
        >
        <input
          id="todoist-token"
          class="input"
          type="password"
          autocomplete="off"
          spellcheck=${false}
          value=${token}
          onInput=${(/** @type {any} */ e) => setToken(e.currentTarget.value)}
        />
        <div class="field-hint">
          ${tr('In Todoist: Settings → Integrations → Developer → API token.')}
        </div>
      </div>
      <div class="settings-actions">
        <button
          type="submit"
          class="btn btn-primary"
          disabled=${busy || !token.trim()}
        >
          <i class="bi bi-plug" />${busy ? tr('Checking…') : tr('Connect')}
        </button>
      </div>
    </form>
  `;
}

/** @param {{ current: { id: string, name: string }|null }} props */
function ProjectPicker(props) {
  const projectsRes = useTodoistProjects();
  const [busy, setBusy] = useState(false);
  const projects = projectsRes.data ? projectsRes.data.data : [];
  const currentId = props.current ? props.current.id : '';

  /** @param {string} id */
  const choose = async (id) => {
    setBusy(true);
    try {
      const next = await setTodoistProject(id || null);
      toast(
        next.project
          ? tr('Due tasks now go to “{name}”.', { name: next.project.name })
          : tr('Nothing will be added to Todoist.'),
        'success',
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return html`
    <div class="field">
      <label class="field-label" for="todoist-project"
        >${tr('Destination project')}</label
      >
      ${
        projectsRes.error && !projectsRes.data
          ? html`<div class="form-error" role="alert">
              ${tr('Could not load your Todoist projects: {error}', {
                error: projectsRes.error.message,
              })}
            </div>`
          : html`<select
              id="todoist-project"
              class="select"
              value=${currentId}
              disabled=${busy || !projectsRes.data}
              onInput=${(/** @type {any} */ e) => choose(e.currentTarget.value)}
            >
              <option value="">${tr('— None —')}</option>
              ${
                // Keep the saved project visible even if Todoist didn't list
                // it (archived, or the list is still loading).
                props.current &&
                !projects.some(
                  (p) => props.current && p.id === props.current.id,
                )
                  ? html`<option value=${props.current.id}>
                      ${props.current.name}
                    </option>`
                  : null
              }
              ${projects.map(
                (p) =>
                  html`<option key=${p.id} value=${p.id}>${p.name}</option>`,
              )}
            </select>`
      }
    </div>
  `;
}
