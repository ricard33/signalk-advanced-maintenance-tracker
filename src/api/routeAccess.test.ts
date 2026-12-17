import express from 'express';
import type { Router } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import pluginFactory from '../index';
import { ADMIN_ROUTES, accessLevel, withRouteAccess } from './routeAccess';

type Recorded = { level: string; method: string; path: string };

const ROUTE_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** Express router with the Signal K `router.access(level)` extension, recording
 * the level each route is registered at. */
function signalKRouter() {
  const router = express.Router();
  const recorded: Recorded[] = [];
  const direct: Record<string, (...args: unknown[]) => Router> = {};
  for (const method of ROUTE_METHODS) {
    direct[method] = (router[method] as (...a: unknown[]) => Router).bind(
      router,
    );
    (router as any)[method] = (path: string, ...handlers: unknown[]) => {
      recorded.push({ level: 'admin', method, path });
      direct[method](path, ...handlers);
      return router;
    };
  }
  (router as any).access = (level: 'readonly' | 'readwrite') => {
    const scoped: Record<string, unknown> = {};
    for (const method of ROUTE_METHODS) {
      scoped[method] = (path: string, ...handlers: unknown[]) => {
        recorded.push({ level, method, path });
        direct[method](path, ...handlers);
        return scoped;
      };
    }
    return scoped;
  };
  return { router, recorded };
}

/** Express router without `access()`, as on older Signal K servers. */
function plainRouter() {
  const router = express.Router();
  const recorded: Recorded[] = [];
  for (const method of ROUTE_METHODS) {
    const direct = (router[method] as (...a: unknown[]) => Router).bind(router);
    (router as any)[method] = (path: string, ...handlers: unknown[]) => {
      recorded.push({ level: 'admin', method, path });
      return direct(path, ...handlers);
    };
  }
  return { router, recorded };
}

const base = '/plugins/signalk-advanced-maintenance-tracker';

const EXPECTED_ROUTES = [
  // readonly: every GET route
  'readonly GET /api/tasks',
  'readonly GET /api/tasks/:slug',
  'readonly GET /api/todoist',
  'readonly GET /api/todoist/projects',
  'readonly GET /api/tasks/:slug/logs',
  'readonly GET /api/logs',
  'readonly GET /api/tags',
  'readonly GET /api/equipment',
  'readonly GET /api/equipment/:slug',
  'readonly GET /api/health',
  // readwrite: creating and editing tasks, logs and equipment, completing tasks
  'readwrite POST /api/tasks',
  'readwrite PUT /api/tasks/:slug',
  'readwrite POST /api/todoist/sync',
  'readwrite POST /api/tasks/:slug/logs',
  'readwrite POST /api/logs',
  'readwrite PUT /api/logs/:id',
  'readwrite POST /api/equipment',
  'readwrite PUT /api/equipment/:slug',
  // admin: deletes and Todoist configuration
  'admin DELETE /api/tasks/:slug',
  'admin PUT /api/todoist/token',
  'admin DELETE /api/todoist/token',
  'admin PUT /api/todoist/project',
  'admin DELETE /api/logs/:id',
  'admin DELETE /api/equipment/:slug',
];

describe('route access levels', () => {
  it('GET routes are readonly and mutations are readwrite', () => {
    expect(accessLevel('get', '/api/tasks')).toBe('readonly');
    expect(accessLevel('GET', '/api/health')).toBe('readonly');
    expect(accessLevel('post', '/api/tasks')).toBe('readwrite');
    expect(accessLevel('post', '/api/tasks/:slug/logs')).toBe('readwrite');
    expect(accessLevel('put', '/api/logs/:id')).toBe('readwrite');
    expect(accessLevel('patch', '/api/equipment/:slug')).toBe('readwrite');
  });

  it('deletes and Todoist configuration are admin-only', () => {
    expect(accessLevel('delete', '/api/tasks/:slug')).toBe('admin');
    expect(accessLevel('delete', '/api/logs/:id')).toBe('admin');
    expect(accessLevel('delete', '/api/equipment/:slug')).toBe('admin');
    expect(accessLevel('put', '/api/todoist/token')).toBe('admin');
    expect(accessLevel('delete', '/api/todoist/token')).toBe('admin');
    expect(accessLevel('put', '/api/todoist/project')).toBe('admin');
    expect(ADMIN_ROUTES.size).toBe(6);
    // GETs and other writes fall back to their default levels
    expect(accessLevel('get', '/api/todoist/projects')).toBe('readonly');
    expect(accessLevel('post', '/api/todoist/sync')).toBe('readwrite');
  });

  it('registerWithRouter registers every route at its access level', () => {
    const { router, recorded } = signalKRouter();
    const plugin = pluginFactory({} as any);
    plugin.registerWithRouter(router as unknown as Router);

    const got = recorded
      .map((r) => `${r.level} ${r.method.toUpperCase()} ${r.path}`)
      .sort();
    expect(got).toEqual([...EXPECTED_ROUTES].sort());
    expect(new Set(recorded.map((r) => `${r.method} ${r.path}`)).size).toBe(
      recorded.length,
    );

    // GET routes really go through access('readonly'), not the admin router
    expect(
      recorded
        .filter((r) => r.level === 'readonly')
        .map((r) => r.path)
        .sort(),
    ).toEqual(
      EXPECTED_ROUTES.filter((r) => r.startsWith('readonly '))
        .map((r) => r.split(' ')[2])
        .sort(),
    );
  });

  it('wrapped router still dispatches requests (503 until the plugin starts)', async () => {
    const { router } = signalKRouter();
    pluginFactory({} as any).registerWithRouter(router as unknown as Router);
    const app = express();
    app.use(base, router);

    const list = await request(app).get(`${base}/api/tasks`);
    expect(list.status).toBe(503);
    expect(list.body.error.code).toBe('not_started');

    const health = await request(app).get(`${base}/api/health`);
    expect(health.status).toBe(503);

    const create = await request(app).post(`${base}/api/tasks`).send({});
    expect(create.status).toBe(503);
  });

  it('falls back to the plain router when access() is unavailable', async () => {
    const { router, recorded } = plainRouter();
    pluginFactory({} as any).registerWithRouter(router as unknown as Router);

    // Every route stays admin-only (registered directly on the router)
    expect(recorded.filter((r) => r.level !== 'admin')).toEqual([]);
    expect(
      recorded.map((r) => `${r.method.toUpperCase()} ${r.path}`).sort(),
    ).toEqual(EXPECTED_ROUTES.map((r) => r.slice(r.indexOf(' ') + 1)).sort());

    const app = express();
    app.use(base, router);
    const list = await request(app).get(`${base}/api/tasks`);
    expect(list.status).toBe(503);
  });

  it('withRouteAccess returns the plain router unchanged without access()', () => {
    const { router } = plainRouter();
    expect(withRouteAccess(router)).toBe(router);
  });
});
