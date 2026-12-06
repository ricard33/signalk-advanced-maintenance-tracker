import { describe, it, expect } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/preact';
import { html } from '../../public/app/lib/html.js';
import { EquipmentDetailPage } from '../../public/app/pages/EquipmentDetailPage.js';
import { authState } from '../../public/app/auth/auth.js';
import { route, parseHash } from '../../public/app/lib/router.js';
import { mockFetch, makeEquipment, makeTask } from './helpers.js';

/** A task-linked log entry sitting on the equipment. */
function logEntry(overrides) {
  return Object.assign(
    {
      id: 9,
      task_id: 1,
      title: null,
      maintenance_date: '2026-05-01T00:00:00.000Z',
      runtime_hours: 1200,
      notes: null,
      logged_by: 'admin',
      created_at: '2026-05-01T00:00:00.000Z',
      task_slug: 'oil-change',
      task_name: 'Oil change',
      tags: [],
      equipment_id: 1,
      equipment_slug: 'port-engine',
      equipment_name: 'Port engine',
    },
    overrides || {},
  );
}

function routes(eq, tasks, logs) {
  return [
    {
      match: (m, u) => m === 'GET' && u.indexOf('/api/equipment/') !== -1,
      body: eq,
    },
    {
      match: (m, u) => m === 'GET' && u.indexOf('/api/tags') !== -1,
      body: { data: [] },
    },
    {
      match: (m, u) => m === 'GET' && u.indexOf('/api/tasks?') !== -1,
      body: {
        data: tasks || [],
        total: (tasks || []).length,
        page: 1,
        pageSize: 200,
      },
    },
    {
      match: (m, u) => m === 'GET' && u.indexOf('/api/logs') !== -1,
      body: {
        data: logs || [],
        total: (logs || []).length,
        page: 1,
        pageSize: 200,
      },
    },
  ];
}

describe('EquipmentDetailPage (§7.4)', () => {
  it('shows details, tags, and the linked tasks / log entries', async () => {
    mockFetch(
      routes(
        makeEquipment({
          name: 'Port engine',
          brand: 'Yanmar',
          model: '3YM30',
          tags: ['Engines'],
        }),
        [makeTask({ name: 'Oil change', slug: 'oil-change' })],
        [
          {
            id: 9,
            task_id: 1,
            title: null,
            maintenance_date: '2026-05-01T00:00:00.000Z',
            runtime_hours: 1200,
            notes: null,
            logged_by: 'admin',
            created_at: '2026-05-01T00:00:00.000Z',
            task_slug: 'oil-change',
            task_name: 'Oil change',
            tags: [],
            equipment_slug: 'port-engine',
            equipment_name: 'Port engine',
          },
        ],
      ),
    );
    authState.value = { checked: true, isLoggedIn: false, username: null };
    render(html`<${EquipmentDetailPage} slug="port-engine" />`);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Details' })).toBeTruthy(),
    );
    expect(screen.getByText('Yanmar')).toBeTruthy();
    expect(screen.getByText('3YM30')).toBeTruthy();
    expect(screen.getByText('Engines')).toBeTruthy();
    // linked task + log tables (the task name links from both tables)
    expect(
      screen.getAllByRole('link', { name: 'Oil change' }).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Tasks (1)')).toBeTruthy();
    expect(screen.getByText('Log entries (1)')).toBeTruthy();
    // the task table carries both remaining dimensions
    expect(
      screen.getByRole('columnheader', { name: 'Runtime Left' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('columnheader', { name: 'Time left' }),
    ).toBeTruthy();
  });

  it('logged in: Delete confirms and navigates back to the list', async () => {
    const fn = mockFetch([
      ...routes(makeEquipment({ name: 'Port engine' }), [], []),
      {
        match: (m, u) =>
          m === 'DELETE' && u.indexOf('/api/equipment/port-engine') !== -1,
        status: 204,
      },
    ]);
    route.value = parseHash('#/equipment/port-engine');
    authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
    render(html`<${EquipmentDetailPage} slug="port-engine" />`);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Details' })).toBeTruthy(),
    );
    fireEvent.click(screen.getByText('Delete'));
    await waitFor(() =>
      expect(screen.getByText('Delete equipment')).toBeTruthy(),
    );
    // the modal's confirm button (the last "Delete" in the DOM)
    const deletes = screen.getAllByRole('button', { name: 'Delete' });
    fireEvent.click(deletes[deletes.length - 1]);
    await waitFor(() => {
      const call = fn.mock.calls.find((c) => c[1] && c[1].method === 'DELETE');
      expect(call).toBeTruthy();
    });
    await waitFor(() => expect(location.hash).toBe('#/equipment'));
  });

  it('logged out: log rows have no edit/delete buttons', async () => {
    mockFetch(routes(makeEquipment({ name: 'Port engine' }), [], [logEntry()]));
    authState.value = { checked: true, isLoggedIn: false, username: null };
    render(html`<${EquipmentDetailPage} slug="port-engine" />`);
    await waitFor(() =>
      expect(screen.getByText('Log entries (1)')).toBeTruthy(),
    );
    expect(screen.queryByLabelText('Edit log entry')).toBeNull();
    expect(screen.queryByLabelText('Delete log entry')).toBeNull();
  });

  it('logged in: opens the edit modal for a log entry', async () => {
    mockFetch(routes(makeEquipment({ name: 'Port engine' }), [], [logEntry()]));
    authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
    render(html`<${EquipmentDetailPage} slug="port-engine" />`);
    await waitFor(() =>
      expect(screen.getByLabelText('Edit log entry')).toBeTruthy(),
    );
    fireEvent.click(screen.getByLabelText('Edit log entry'));
    expect(document.getElementById('log-form')).toBeTruthy();
  });

  it('logged in: deletes a log entry via the confirm modal', async () => {
    const fn = mockFetch([
      ...routes(makeEquipment({ name: 'Port engine' }), [], [logEntry()]),
      {
        match: (m, u) => m === 'DELETE' && u.indexOf('/api/logs/9') !== -1,
        status: 204,
      },
    ]);
    authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
    render(html`<${EquipmentDetailPage} slug="port-engine" />`);
    await waitFor(() =>
      expect(screen.getByLabelText('Delete log entry')).toBeTruthy(),
    );
    fireEvent.click(screen.getByLabelText('Delete log entry'));
    await waitFor(() =>
      expect(screen.getByText('Delete log entry')).toBeTruthy(),
    );
    const deletes = screen.getAllByRole('button', { name: 'Delete' });
    fireEvent.click(deletes[deletes.length - 1]);
    await waitFor(() => {
      const call = fn.mock.calls.find(
        (c) =>
          c[1] &&
          c[1].method === 'DELETE' &&
          String(c[0]).indexOf('/api/logs/9') !== -1,
      );
      expect(call).toBeTruthy();
    });
  });

  describe('tasks', () => {
    const eq = makeEquipment({ id: 4, name: 'Port engine', tags: ['Engines'] });
    // what the task form needs besides the page's own routes
    const formRoutes = [
      {
        match: (m, u) => m === 'GET' && u.indexOf('/api/equipment?') !== -1,
        body: { data: [eq], total: 1, page: 1, pageSize: 500 },
      },
      {
        match: (m, u) => m === 'GET' && u.indexOf('/api/health') !== -1,
        body: { defaults: { runtime_warning_hours: 10, time_warning_days: 7 } },
      },
      {
        match: (m, u) =>
          m === 'GET' && u.indexOf('/signalk/v1/api/vessels/self') !== -1,
        body: {},
      },
    ];

    it('logged out: no task add/edit affordances', async () => {
      mockFetch([
        ...formRoutes,
        ...routes(eq, [makeTask({ name: 'Oil change' })], []),
      ]);
      authState.value = { checked: true, isLoggedIn: false, username: null };
      render(html`<${EquipmentDetailPage} slug="port-engine" />`);
      await waitFor(() => expect(screen.getByText('Oil change')).toBeTruthy());
      expect(screen.queryByRole('button', { name: /New Task/ })).toBeNull();
      expect(screen.queryByLabelText('Edit task')).toBeNull();
    });

    it('New Task pre-selects this equipment and its tags', async () => {
      const fn = mockFetch([
        ...formRoutes,
        ...routes(eq, [], []),
        {
          match: (m, u) => m === 'POST' && u.indexOf('/api/tasks') !== -1,
          status: 201,
          body: makeTask({ slug: 'impeller' }),
        },
      ]);
      authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
      render(html`<${EquipmentDetailPage} slug="port-engine" />`);
      fireEvent.click(
        await waitFor(() => screen.getByRole('button', { name: /New Task/ })),
      );
      await waitFor(() =>
        expect(screen.getByLabelText('Equipment').value).toBe('4'),
      );
      // the tag is pre-filled in the form (it also shows in the page header)
      expect(
        document.getElementById('task-form').textContent.indexOf('Engines'),
      ).not.toBe(-1);
      fireEvent.input(screen.getByLabelText('Name'), {
        target: { value: 'Impeller' },
      });
      fireEvent.input(screen.getByLabelText('Time interval'), {
        target: { value: '12' },
      });
      fireEvent.submit(document.getElementById('task-form'));
      await waitFor(() => {
        const call = fn.mock.calls.find((c) => c[1] && c[1].method === 'POST');
        expect(call).toBeTruthy();
        const body = JSON.parse(call[1].body);
        expect(body.equipment_id).toBe(4);
        expect(body.tags).toEqual(['Engines']);
        expect(body.is_recurring).toBe(true);
      });
    });

    it('New Todo opens a one-off task', async () => {
      mockFetch([...formRoutes, ...routes(eq, [], [])]);
      authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
      render(html`<${EquipmentDetailPage} slug="port-engine" />`);
      fireEvent.click(
        await waitFor(() => screen.getByRole('button', { name: /New Todo/ })),
      );
      await waitFor(() =>
        expect(document.getElementById('task-form')).toBeTruthy(),
      );
      expect(screen.queryByLabelText('Time interval')).toBeNull();
    });

    it('the pencil edits that task', async () => {
      const task = makeTask({
        slug: 'oil-change',
        name: 'Oil change',
        equipment_id: 4,
      });
      const fn = mockFetch([
        ...formRoutes,
        ...routes(eq, [task], []),
        {
          match: (m, u) =>
            m === 'PUT' && u.indexOf('/api/tasks/oil-change') !== -1,
          body: task,
        },
      ]);
      authState.value = { checked: true, isLoggedIn: true, username: 'admin' };
      render(html`<${EquipmentDetailPage} slug="port-engine" />`);
      fireEvent.click(await waitFor(() => screen.getByLabelText('Edit task')));
      await waitFor(() =>
        expect(screen.getByLabelText('Name').value).toBe('Oil change'),
      );
      fireEvent.submit(document.getElementById('task-form'));
      await waitFor(() =>
        expect(fn.mock.calls.some((c) => c[1] && c[1].method === 'PUT')).toBe(
          true,
        ),
      );
    });
  });
});
