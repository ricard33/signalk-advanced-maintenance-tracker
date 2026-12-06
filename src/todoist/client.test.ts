import { describe, expect, it, vi } from 'vitest';
import { TodoistClient, TodoistError } from './client';

function jsonResponse(body: unknown, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('TodoistClient (§10.5)', () => {
  it('sends the token and follows cursors when listing projects', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          results: [{ id: 'a', name: 'Boat' }],
          next_cursor: 'x.y',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            { id: 'b', name: 'Old', is_archived: true },
            { id: 'c', name: 'Home' },
          ],
          next_cursor: null,
        }),
      );
    const client = new TodoistClient({ token: 'secret', fetchImpl });

    expect(await client.listProjects()).toEqual([
      { id: 'a', name: 'Boat' },
      { id: 'c', name: 'Home' },
    ]);
    const [url, init] = fetchImpl.mock.calls[1];
    expect(url).toBe(
      'https://api.todoist.com/api/v1/projects?limit=200&cursor=x.y',
    );
    expect(init.headers.Authorization).toBe('Bearer secret');
  });

  it('clears a due date with due_string "no date"', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: 't1' }));
    const client = new TodoistClient({ token: 't', fetchImpl });
    await client.updateTask('t1', {
      content: 'Impeller',
      description: '',
      priority: 3,
      due_date: null,
    });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
      content: 'Impeller',
      description: '',
      priority: 3,
      due_string: 'no date',
    });
  });

  it('reads completed tasks over a date range', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        items: [{ id: 't1', completed_at: 'x' }],
        next_cursor: null,
      }),
    );
    const client = new TodoistClient({ token: 't', fetchImpl });
    const done = await client.completedBetween(
      new Date('2026-07-01T00:00:00Z'),
      new Date('2026-07-02T00:00:00Z'),
    );
    expect(done).toEqual([{ id: 't1', completed_at: 'x' }]);
    expect(fetchImpl.mock.calls[0][0]).toContain(
      '/tasks/completed/by_completion_date?since=2026-07-01T00%3A00%3A00.000Z&until=2026-07-02T00%3A00%3A00.000Z',
    );
  });

  it('maps failures to TodoistError with the HTTP status', async () => {
    const notFound = new TodoistClient({
      token: 't',
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({}, 404)),
    });
    await expect(notFound.closeTask('t1')).rejects.toMatchObject({
      status: 404,
      isNotFound: true,
    });

    const badToken = new TodoistClient({
      token: 't',
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({}, 401)),
    });
    await expect(badToken.listProjects()).rejects.toThrow(
      'Todoist rejected the API token',
    );

    const offline = new TodoistClient({
      token: 't',
      fetchImpl: vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    });
    const err = await offline.deleteTask('t1').catch((e) => e);
    expect(err).toBeInstanceOf(TodoistError);
    expect(err.status).toBe(0);
  });

  it('accepts an empty 204 answer', async () => {
    const client = new TodoistClient({
      token: 't',
      fetchImpl: vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    });
    await expect(client.closeTask('t1')).resolves.toBeUndefined();
  });
});
