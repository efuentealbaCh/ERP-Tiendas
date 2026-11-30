import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./app', import.meta.url)) },
  },
  plugins: [
    tailwindcss(),
    tanstackStart({ srcDirectory: 'app' }),
    nitro({
      // Solo en desarrollo: `/api` va a la api, para que compartan origen como
      // con Caddy en producción. El `server.proxy` de Vite no sirve aquí: la web
      // responde antes. `127.0.0.1` porque `localhost` puede resolver a `::1`.
      devProxy: {
        '/api/**': {
          target: process.env.API_INTERNAL_URL || 'http://127.0.0.1:3000',
        },
      },
    }),
    viteReact(),
  ],
});
