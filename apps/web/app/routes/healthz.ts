import { createFileRoute } from '@tanstack/react-router';

/** Señal de vida del contenedor web. */
export const Route = createFileRoute('/healthz')({
  server: {
    handlers: {
      GET: () => new Response('ok', { status: 200 }),
    },
  },
});
