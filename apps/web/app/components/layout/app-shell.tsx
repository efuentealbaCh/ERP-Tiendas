import type { MeResponse } from '@app/types';
import { can } from '@app/utils';
import { Link, Navigate, useRouterState } from '@tanstack/react-router';
import { ShieldAlert, Store, ToggleLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { useBusiness } from '@/lib/business';
import { accessTo, sectionOf, type Access } from '@/lib/navigation';
import { Shell } from './shell';

/** Por qué no se ve una sección, y a dónde ir en vez. */
function NoAccess({ access }: { access: Exclude<Access, 'allowed'> }) {
  const { icon, title, description } = NO_ACCESS[access];
  return (
    <>
      <h1 className="sr-only">{title}</h1>
      <EmptyState
        icon={icon}
        title={title}
        description={description}
        action={
          <Button asChild variant="secondary">
            <Link to="/inicio">Ir al inicio</Link>
          </Button>
        }
      />
    </>
  );
}

const NO_ACCESS = {
  module_disabled: {
    icon: ToggleLeft,
    title: 'Módulo desactivado',
    description: 'El negocio no tiene activado este módulo.',
  },
  forbidden: {
    icon: ShieldAlert,
    title: 'Sin acceso',
    description: 'Tu rol no permite ver esta sección.',
  },
};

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
    content = <NoAccess access={access} />;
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
