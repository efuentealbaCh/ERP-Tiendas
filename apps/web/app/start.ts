import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start';
import { mediaOrigin } from '@app/utils';
import { buildCsp, createNonce } from '@/lib/csp';

/**
 * Un nonce por solicitud: va en la CSP y, por el contexto, al router
 * (`router.tsx`), que lo pone en los scripts que insertan TanStack y React.
 */
const contentSecurityPolicy = createMiddleware({ type: 'request' }).server(
  async ({ next }) => {
    const nonce = createNonce();
    const result = await next({ context: { nonce } });
    // En desarrollo no: Vite inserta scripts y estilos en línea sin nonce.
    if (import.meta.env.PROD) {
      result.response.headers.set(
        'Content-Security-Policy',
        buildCsp(nonce, mediaOrigin(import.meta.env.VITE_APP_URL)),
      );
    }
    return result;
  },
);

// Al definir `requestMiddleware` se pierde el de fábrica: hay que declararlo.
const csrf = createCsrfMiddleware({
  filter: (context) => context.handlerType === 'serverFn',
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, contentSecurityPolicy],
}));
