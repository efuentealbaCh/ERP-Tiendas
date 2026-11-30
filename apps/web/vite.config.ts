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
    nitro(),
    viteReact(),
  ],
});
