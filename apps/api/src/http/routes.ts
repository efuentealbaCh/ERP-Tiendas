import type { Request, Response, Router } from 'express';

/**
 * Qué exige una ruta. Por ahora solo existen rutas públicas; las tareas de
 * sesiones y negocios agregan aquí sus requisitos (negocio, local, rol y módulo).
 */
export interface RoutePolicy {
  /** La ruta no necesita sesión. Se declara explícitamente. */
  readonly public: true;
}

export interface Route {
  readonly method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Relativa a `/api`. */
  readonly path: `/${string}`;
  readonly policy: RoutePolicy;
  /** Express 5 envía al manejador de errores lo que lance o rechace. */
  readonly handler: (
    request: Request,
    response: Response,
  ) => void | Promise<void>;
}

/**
 * Registra las rutas de los controladores. Falla cerrado: como todavía no hay
 * control de acceso, rechaza cualquier ruta que no se declare pública.
 *
 * @throws Si una ruta no es pública.
 */
export function registerRoutes(router: Router, routes: readonly Route[]): void {
  for (const route of routes) {
    if (route.policy?.public !== true) {
      throw new Error(
        `Route ${route.method.toUpperCase()} ${route.path} is not public and access control does not exist yet`,
      );
    }
    router[route.method](route.path, route.handler);
  }
}
