import { describe, it, expect } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/preact';
import { html } from '../../public/app/lib/html.js';
import { SettingsPage } from '../../public/app/pages/SettingsPage.js';
import { authState } from '../../public/app/auth/auth.js';
import { mockFetch } from './helpers.js';

function status(over) {
  return Object.assign(
    {
      connected: true,
      project: { id: 'p1', name: 'Boat' },
      pollIntervalMinutes: 5,
      lastSyncAt: '2026-07-09T12:00:00.000Z',
      lastError: null,
      openTasks: 2,
    },
    over || {},
  );
}

function routes(st) {
  return [
    {
      match: (m, u) => m === 'GET' && /\/api\/todoist$/.test(u),
      body: st,
    },
    {
      match: (m, u) => m === 'GET' && u.indexOf('/api/todoist/projects') !== -1,
      body: {
        data: [
          { id: 'p1', name: 'Boat' },
          { id: 'p2', name: 'Home' },
        ],
      },
    },
  ];
}

describe('SettingsPage (§7.4)', () => {
  it('logged out and not connected: asks to log in', async () => {
    mockFetch(routes(status({ connected: false, project: null })));
    authState.value = { checked: true, isLoggedIn: false, username: null };
    render(html`<${SettingsPage} />`);
    await waitFor(() =>
      expect(screen.getByText(/Todoist is not connected/)).toBeTruthy(),
    );
    expect(screen.queryByLabelText('Todoist API token')).toBeNull();
  });

  it('not connected: saves the token entered, shows Todoist errors', async () => {
    let attempts = 0;
    const isPut = (m, u) =>
      m === 'PUT' && u.indexOf('/api/todoist/token') !== -1;
    const fn = mockFetch([
      // the first attempt is refused, the second accepted
      {
        match: (m, u) => isPut(m, u) && ++attempts === 1,
        status: 400,
        body: {
          error: {
            code: 'invalid_token',
            message: 'Todoist rejected this API token',
          },
        },
      },
      { match: isPut, body: status() },
      ...routes(status({ connected: false, project: null })),
    ]);
    authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
    render(html`<${SettingsPage} />`);
    const input = await waitFor(() =>
      screen.getByLabelText('Todoist API token'),
    );
    expect(input.type).toBe('password');
    expect(screen.queryByLabelText('Destination project')).toBeNull();
    const connect = screen.getByRole('button', { name: /Connect/ });
    expect(connect.disabled).toBe(true);

    fireEvent.input(input, { target: { value: 'wrong' } });
    fireEvent.click(connect);
    await waitFor(() =>
      expect(screen.getByText('Todoist rejected this API token')).toBeTruthy(),
    );

    fireEvent.input(input, { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: /Connect/ }));
    await waitFor(() => expect(attempts).toBe(2));
    const put = fn.mock.calls.filter((c) => c[1] && c[1].method === 'PUT');
    expect(JSON.parse(put[1][1].body)).toEqual({ token: 'secret' });
  });

  it('logged out: shows the status read-only', async () => {
    mockFetch(routes(status({ lastError: 'Todoist unreachable: offline' })));
    authState.value = { checked: true, isLoggedIn: false, username: null };
    render(html`<${SettingsPage} />`);
    await waitFor(() => expect(screen.getByText('Boat')).toBeTruthy());
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('every 5 min')).toBeTruthy();
    expect(
      screen.getByText('Last sync failed: Todoist unreachable: offline'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Destination project')).toBeNull();
    expect(screen.queryByRole('button', { name: /Sync now/ })).toBeNull();
  });

  it('logged in: picking a project saves it, Sync now runs a sync', async () => {
    const fn = mockFetch([
      {
        match: (m, u) =>
          m === 'PUT' && u.indexOf('/api/todoist/project') !== -1,
        body: status({ project: { id: 'p2', name: 'Home' } }),
      },
      {
        match: (m, u) => m === 'POST' && u.indexOf('/api/todoist/sync') !== -1,
        body: status(),
      },
      ...routes(status()),
    ]);
    authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
    render(html`<${SettingsPage} />`);
    const select = await waitFor(() => {
      const el = screen.getByLabelText('Destination project');
      expect(el.disabled).toBe(false);
      return el;
    });
    expect(select.value).toBe('p1');

    fireEvent.input(select, { target: { value: 'p2' } });
    await waitFor(() =>
      expect(
        fn.mock.calls.some(
          (c) =>
            c[1] &&
            c[1].method === 'PUT' &&
            JSON.parse(c[1].body).project_id === 'p2',
        ),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: /Sync now/ }));
    await waitFor(() =>
      expect(fn.mock.calls.some((c) => c[1] && c[1].method === 'POST')).toBe(
        true,
      ),
    );
  });

  it('Disconnect asks first, then forgets the token', async () => {
    const fn = mockFetch([
      {
        match: (m, u) =>
          m === 'DELETE' && u.indexOf('/api/todoist/token') !== -1,
        body: status({ connected: false }),
      },
      ...routes(status()),
    ]);
    authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
    render(html`<${SettingsPage} />`);
    fireEvent.click(
      await waitFor(() => screen.getByRole('button', { name: /Disconnect/ })),
    );
    expect(screen.getByText(/Forget the API token/)).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: /Disconnect/ });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(fn.mock.calls.some((c) => c[1] && c[1].method === 'DELETE')).toBe(
        true,
      ),
    );
  });
});
