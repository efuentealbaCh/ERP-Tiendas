import { createRouter } from '@tanstack/react-router';
import {
  createIsomorphicFn,
  getGlobalStartContext,
} from '@tanstack/react-start';
import { routeTree } from './routeTree.gen';

/** El nonce de la CSP de esta solicitud. El cliente lo lee de la página. */
const cspNonce = createIsomorphicFn()
  .server(() => getGlobalStartContext()?.nonce)
  .client(() => undefined);

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultNotFoundComponent: NotFound,
    ssr: { nonce: cspNonce() },
  });
}

function NotFound() {
  return (
    <main className="grid min-h-screen place-content-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-semibold">Página no encontrada</h1>
      <a className="text-primary underline" href="/">
        Volver al inicio
      </a>
    </main>
  );
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
