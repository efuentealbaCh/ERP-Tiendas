/// <reference types="vite/client" />
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router';
import { DevAccountSwitcher } from '@/components/dev/dev-account-switcher';
import { AuthProvider } from '@/lib/auth';
import appCss from '@/styles/globals.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'ERP-Tiendas' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: RootDocument,
});

function RootDocument() {
  return (
    <html lang="es-CL">
      <head>
        <HeadContent />
      </head>
      <body>
        <AuthProvider>
          <Outlet />
          {import.meta.env.DEV && <DevAccountSwitcher />}
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  );
}
