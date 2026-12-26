import { createRouter, Link } from '@tanstack/react-router';
import {
  createIsomorphicFn,
  getGlobalStartContext,
} from '@tanstack/react-start';
import { BrandMark } from './components/layout/brand';
import { Button } from './components/ui/button';
import { routeTree } from './routeTree.gen';

/** El nonce de la CSP de esta solicitud. El cliente lo lee de la página. */
const cspNonce = createIsomorphicFn()
  .server(() => getGlobalStartContext()?.nonce)
  .client(() => undefined);

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    // La pantalla ya está descargada cuando se hace clic.
    defaultPreload: 'intent',
    defaultNotFoundComponent: NotFound,
    ssr: { nonce: cspNonce() },
  });
}

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-2 p-6 text-center">
      <BrandMark className="mb-4 size-12" />
      <h1 className="text-2xl font-semibold tracking-tight">
        Esta página no existe
      </h1>
      <p className="max-w-sm text-sm text-pretty text-muted-foreground">
        La dirección está mal escrita o la página cambió de lugar.
      </p>
      <Button asChild className="mt-4">
        <Link to="/inicio">Ir al inicio</Link>
      </Button>
    </main>
  );
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
