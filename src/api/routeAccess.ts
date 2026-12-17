import type { Router } from 'express';

/**
 * Access levels for the plugin REST routes (issue #5, spec §9). Signal K
 * treats every route registered directly on the plugin router as admin-only;
 * routes registered through `router.access('readonly' | 'readwrite')` are
 * opened to lower user levels.
 *
 * GET routes default to readonly and other methods to readwrite. Deletes and
 * the Todoist configuration stay admin-only.
 */
export const ADMIN_ROUTES = new Set([
  'DELETE /api/tasks/:slug',
  'DELETE /api/logs/:id',
  'DELETE /api/equipment/:slug',
  'PUT /api/todoist/token',
  'DELETE /api/todoist/token',
  'PUT /api/todoist/project',
]);

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
type Method = (typeof METHODS)[number];

export type RouteAccess = 'readonly' | 'readwrite' | 'admin';

/** Minimal shape of the Signal K plugin router's `access()` extension. */
export type PluginRouter = Router & {
  access?: (level: 'readonly' | 'readwrite') => Router;
};

export function accessLevel(method: string, path: string): RouteAccess {
  const upper = method.toUpperCase();
  if (ADMIN_ROUTES.has(`${upper} ${path}`)) return 'admin';
  return upper === 'GET' ? 'readonly' : 'readwrite';
}

/**
 * Wraps the router passed to `registerWithRouter` so the route code can keep
 * calling `router.get/post/put/delete` while each route is registered at its
 * level via `router.access()`. Older Signal K servers without `router.access`
 * get the plain router, where every route stays admin-only as before.
 */
export function withRouteAccess(router: PluginRouter): Router {
  if (typeof router.access !== 'function') return router;
  const access = router.access.bind(router);

  const wrapped = {
    use(...args: Parameters<Router['use']>) {
      router.use(...args);
      return wrapped;
    },
  } as unknown as Router;

  for (const method of METHODS) {
    wrapped[method] = ((path: string, ...handlers: unknown[]) => {
      const level = accessLevel(method, path);
      if (level === 'admin') {
        (router[method] as (...a: unknown[]) => unknown)(path, ...handlers);
      } else {
        (access(level)[method] as (...a: unknown[]) => unknown)(
          path,
          ...handlers,
        );
      }
      return wrapped;
    }) as Router[Method];
  }

  return wrapped;
}
