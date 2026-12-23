import type { MeResponse } from '@app/types';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ShellSkeleton } from '@/components/layout/shell';
import { ErrorState } from '@/components/shared/feedback';
import { useAuth } from '@/lib/auth';
import { safeNext } from '@/lib/safe-next';

function ToLogin({ keepDestination }: { keepDestination: boolean }) {
  const navigate = useNavigate();
  const href = useRouterState({ select: (state) => state.location.href });
  // La pantalla en la que estaba: al navegar, la ubicación ya es otra.
  const [destination] = useState(href);

  useEffect(() => {
    void navigate({
      to: '/ingresar',
      search: keepDestination ? { next: safeNext(destination) } : {},
      replace: true,
    });
  }, [navigate, destination, keepDestination]);

  return <ShellSkeleton label="Abriendo el ingreso…" />;
}

/**
 * Protege una pantalla: consulta la sesión y, si no hay, lleva a
 * `/ingresar?next=…`. Solo decide qué se muestra; quien autoriza es la api.
 */
export function RequireSession({
  children,
}: {
  children: (me: MeResponse) => ReactNode;
}) {
  const { state, load } = useAuth();
  const idle = state.status === 'idle';

  useEffect(() => {
    if (idle) void load();
  }, [idle, load]);

  switch (state.status) {
    case 'ready':
      return children(state.me);
    case 'anonymous':
      return <ToLogin keepDestination />;
    case 'signed_out':
      return <ToLogin keepDestination={false} />;
    case 'error':
      return (
        <main className="mx-auto grid min-h-dvh max-w-md content-center p-4">
          <h1 className="sr-only">No se pudo abrir la aplicación</h1>
          <ErrorState error={state.error} onRetry={() => void load()} />
        </main>
      );
    default:
      return <ShellSkeleton label="Cargando tu sesión…" />;
  }
}
