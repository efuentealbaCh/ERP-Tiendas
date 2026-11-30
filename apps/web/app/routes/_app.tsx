import { createFileRoute, Outlet } from '@tanstack/react-router';
import { AppShell } from '@/components/layout/app-shell';
import { DemoSessionProvider } from '@/lib/demo/session';

// Las pantallas con sesión se renderizan solo en el cliente.
export const Route = createFileRoute('/_app')({
  ssr: false,
  component: AppLayout,
});

function AppLayout() {
  return (
    <DemoSessionProvider>
      <AppShell>
        <Outlet />
      </AppShell>
    </DemoSessionProvider>
  );
}
