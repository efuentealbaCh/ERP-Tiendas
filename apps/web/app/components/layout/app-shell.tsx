import type { MeResponse } from '@app/types';
import { can } from '@app/utils';
import { Link, Navigate, useRouterState } from '@tanstack/react-router';
import { ShieldAlert, Store, ToggleLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { useBusiness } from '@/lib/business';
import { accessTo, sectionOf } from '@/lib/navigation';
import { Shell } from './shell';

/** Las secciones del negocio, con sus estados de acceso. */
export function AppShell({
  me,
  children,
}: {
  me: MeResponse;
  children: ReactNode;
}) {
  const business = useBusiness();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const { roles } = business.membership;
  const current = sectionOf(pathname);
  const access = current
    ? accessTo(current, roles, business.enabledModules)
    : 'allowed';

  // Primer ingreso (D7): sin locales todavía no hay nada que mostrar.
  const unconfigured = business.stores.length === 0 && pathname !== '/cuenta';

  let content = children;
  if (unconfigured && !can(roles, 'settings.manage')) {
    content = (
      <>
        <h1 className="sr-only">Negocio sin configurar</h1>
        <EmptyState
          icon={Store}
          title="Tu negocio aún no está configurado"
          description="El dueño tiene que crear el primer local. Cuando lo haga, podrás usar el sistema."
        />
      </>
    );
  } else if (unconfigured && pathname !== '/ajustes') {
    content = <Navigate to="/ajustes" replace />;
  } else if (access !== 'allowed') {
    const off = access === 'module_disabled';
    content = (
      <>
        <h1 className="sr-only">{off ? 'Módulo desactivado' : 'Sin acceso'}</h1>
        <EmptyState
          icon={off ? ToggleLeft : ShieldAlert}
          title={off ? 'Módulo desactivado' : 'Sin acceso'}
          description={
            off
              ? 'El negocio no tiene activado este módulo.'
              : 'Tu rol no permite ver esta sección.'
          }
          action={
            <Button asChild variant="secondary">
              <Link to="/inicio">Ir al inicio</Link>
            </Button>
          }
        />
      </>
    );
  }

  return (
    <Shell me={me} business={business}>
      {business.readOnly && (
        <Notice tone="warning" static>
          <strong>Negocio suspendido.</strong> Puedes consultar la información,
          pero no hacer cambios.
        </Notice>
      )}
      {content}
    </Shell>
  );
}
