import type { MembershipSummary, MeResponse } from '@app/types';
import {
  createFileRoute,
  Navigate,
  Outlet,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { Store, UserRoundX } from 'lucide-react';
import { useState } from 'react';
import { RequireSession } from '@/components/auth/require-session';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { AppShell } from '@/components/layout/app-shell';
import { Shell, ShellSkeleton } from '@/components/layout/shell';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState } from '@/components/shared/feedback';
import { useAuth } from '@/lib/auth';
import { BusinessProvider, useBusinessData } from '@/lib/business';
import {
  browserStorage,
  BUSINESS_KEY,
  pickById,
  readSelection,
  writeSelection,
} from '@/lib/selection';

// Las pantallas con sesión se renderizan solo en el cliente.
export const Route = createFileRoute('/_app')({
  ssr: false,
  component: () => (
    <RequireSession>{(me) => <SessionArea me={me} />}</RequireSession>
  ),
});

/** Un cajero que dejó de ser válido no deja volver a la cuenta sin salir. */
function BlockedCashier() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-lg content-center gap-4 p-4">
      <h1 className="sr-only">Sesión de cajero bloqueada</h1>
      <EmptyState
        icon={UserRoundX}
        title="El cajero de este equipo ya no puede entrar"
        description="Su acceso o el local cambiaron. El cambio de cajero llega con la caja: por ahora cierra sesión e ingresa con tu correo y tu clave."
        action={<SignOutButton variant="default" />}
      />
    </main>
  );
}

function SessionArea({ me }: { me: MeResponse }) {
  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const [chosen, setChosen] = useState(() =>
    readSelection(browserStorage(), BUSINESS_KEY),
  );

  if (me.acting && !me.acting.valid) return <BlockedCashier />;

  const membership = pickById(
    me.memberships,
    (item) => item.businessId,
    chosen,
  );
  if (!membership) {
    if (pathname === '/cuenta') {
      return (
        <Shell me={me} business={null}>
          <Outlet />
        </Shell>
      );
    }
    if (me.user.isPlatformAdmin) return <Navigate to="/plataforma" replace />;
    return (
      <Shell me={me} business={null}>
        <h1 className="sr-only">Sin negocio</h1>
        <EmptyState
          icon={Store}
          title="No perteneces a ningún negocio"
          description="Pide a la persona que administra el negocio que te invite."
        />
      </Shell>
    );
  }

  const handleSelectBusiness = (businessId: string) => {
    writeSelection(browserStorage(), BUSINESS_KEY, businessId);
    setChosen(businessId);
    void navigate({ to: '/inicio' });
  };

  return (
    <BusinessArea
      // Al cambiar de persona o de negocio no sobrevive nada en memoria.
      key={`${me.user.id}:${membership.businessId}`}
      me={me}
      membership={membership}
      selectBusiness={handleSelectBusiness}
    />
  );
}

function BusinessArea({
  me,
  membership,
  selectBusiness,
}: {
  me: MeResponse;
  membership: MembershipSummary;
  selectBusiness: (businessId: string) => void;
}) {
  const { refresh } = useAuth();
  const { data, error, reload } = useBusinessData(membership);

  if (!data) {
    if (error === null) return <ShellSkeleton label="Cargando el negocio…" />;
    return (
      <Shell me={me} business={null}>
        <h1 className="text-xl font-semibold">
          No pudimos abrir {membership.businessName}
        </h1>
        <ErrorState
          error={error}
          onRetry={() => {
            // La membresía pudo haber cambiado.
            void refresh();
            void reload();
          }}
        />
      </Shell>
    );
  }

  return (
    <BusinessProvider
      data={data}
      membership={membership}
      memberships={me.memberships}
      cashier={me.acting}
      reload={reload}
      selectBusiness={selectBusiness}
    >
      <AppShell me={me}>
        <Outlet />
      </AppShell>
    </BusinessProvider>
  );
}
