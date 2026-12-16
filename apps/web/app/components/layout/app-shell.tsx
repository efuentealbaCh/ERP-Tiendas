import type { MeResponse } from '@app/types';
import { can } from '@app/utils';
import { Link, Navigate, useRouterState } from '@tanstack/react-router';
import {
  Building2,
  CalendarDays,
  History,
  LayoutDashboard,
  Menu,
  Package,
  Receipt,
  Settings,
  ShieldAlert,
  Store,
  Tags,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { EmptyState } from '@/components/shared/empty-state';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { useBusiness, type CurrentBusiness } from '@/lib/business';
import {
  accessTo,
  sectionOf,
  visibleItems,
  type NavItem,
} from '@/lib/navigation';

const ICONS: Record<NavItem['to'], LucideIcon> = {
  '/inicio': LayoutDashboard,
  '/caja': Receipt,
  '/catalogo': Tags,
  '/inventario': Package,
  '/agenda': CalendarDays,
  '/clientes': Users,
  '/equipo': UserCog,
  '/auditoria': History,
  '/ajustes': Settings,
};

const LINK =
  'flex min-h-10 items-center gap-3 rounded-md px-3 text-sm hover:bg-sidebar-active hover:text-sidebar-active-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-active-foreground/60 focus-visible:outline-none';
const ACTIVE_LINK = {
  className: 'bg-sidebar-active font-medium text-sidebar-active-foreground',
};

/** Negocio o local: un selector solo si hay más de una opción. */
function Switcher({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onChange: (id: string) => void;
}) {
  if (options.length < 2) {
    return options[0] ? (
      <p className="truncate text-sm" title={options[0].name}>
        <span className="sr-only">{label}: </span>
        {options[0].name}
      </p>
    ) : null;
  }
  return (
    <label className="grid gap-1 text-xs">
      {label}
      <select
        className="h-9 w-full min-w-0 rounded-md border border-sidebar-active bg-sidebar-active px-2 text-sm text-sidebar-active-foreground focus-visible:ring-[3px] focus-visible:ring-sidebar-active-foreground/60 focus-visible:outline-none"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function SidebarContent({
  me,
  business,
  onNavigate,
}: {
  me: MeResponse;
  business: CurrentBusiness | null;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <div className="grid gap-2 px-2 pt-2">
        <p className="font-semibold text-sidebar-active-foreground">
          ERP-Tiendas
        </p>
        {business && (
          <>
            <Switcher
              label="Negocio"
              value={business.membership.businessId}
              options={business.memberships.map((membership) => ({
                id: membership.businessId,
                name: membership.businessName,
              }))}
              onChange={business.selectBusiness}
            />
            <Switcher
              label="Local"
              value={business.store?.id ?? ''}
              options={business.stores.filter((store) => store.active)}
              onChange={business.selectStore}
            />
          </>
        )}
      </div>
      {business && (
        <nav aria-label="Secciones" className="grid gap-1">
          {visibleItems(business.membership.roles, business.enabledModules).map(
            (item) => {
              const Icon = ICONS[item.to];
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onNavigate}
                  className={LINK}
                  activeProps={ACTIVE_LINK}
                >
                  <Icon aria-hidden className="size-4" />
                  {item.label}
                </Link>
              );
            },
          )}
        </nav>
      )}
      <div className="mt-auto grid gap-1 border-t border-sidebar-active pt-3">
        <p className="truncate px-3 pb-1 text-xs" title={me.user.email}>
          {me.acting ? me.acting.name : me.user.name}
        </p>
        <Link
          to="/cuenta"
          onClick={onNavigate}
          className={LINK}
          activeProps={ACTIVE_LINK}
        >
          <UserRound aria-hidden className="size-4" />
          Mi cuenta
        </Link>
        {me.user.isPlatformAdmin && (
          <Link to="/plataforma" onClick={onNavigate} className={LINK}>
            <Building2 aria-hidden className="size-4" />
            Plataforma
          </Link>
        )}
        <SignOutButton
          variant="ghost"
          className="min-h-10 justify-start gap-3 px-3 font-normal hover:bg-sidebar-active hover:text-sidebar-active-foreground"
        />
      </div>
    </div>
  );
}

/**
 * Estructura de las pantallas con sesión: menú lateral, o cajón en móvil. Sin
 * negocio (`business: null`) solo ofrece la cuenta y cerrar sesión.
 */
export function Shell({
  me,
  business,
  children,
}: {
  me: MeResponse;
  business: CurrentBusiness | null;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    const opener = openButton.current;
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      // Al cerrar el cajón, el foco vuelve a quien lo abrió.
      opener?.focus();
    };
  }, [menuOpen]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:shadow"
      >
        Saltar al contenido
      </a>
      <aside className="sticky top-0 hidden h-screen bg-sidebar text-sidebar-foreground lg:block">
        <SidebarContent me={me} business={business} />
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Cerrar menú"
            tabIndex={-1}
            className="absolute inset-0 bg-black/50"
            onClick={() => setMenuOpen(false)}
          />
          <div className="relative h-full w-72 max-w-[85vw] bg-sidebar text-sidebar-foreground">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Cerrar menú"
              className="absolute top-2 right-2"
              onClick={() => setMenuOpen(false)}
              autoFocus
            >
              <X aria-hidden />
            </Button>
            <SidebarContent
              me={me}
              business={business}
              onNavigate={() => setMenuOpen(false)}
            />
          </div>
        </div>
      )}

      {/* `inert`: con el cajón abierto, el teclado no sale de él. */}
      <div className="flex min-w-0 flex-col" inert={menuOpen}>
        <div className="flex items-center gap-2 border-b bg-card px-3 py-2 lg:hidden">
          <Button
            ref={openButton}
            variant="ghost"
            size="icon"
            aria-label="Abrir menú"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Menu aria-hidden />
          </Button>
          <span className="truncate font-semibold">
            {business?.membership.businessName ?? 'ERP-Tiendas'}
          </span>
        </div>
        <main
          id="contenido"
          tabIndex={-1}
          className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] content-start gap-6 p-4 outline-none lg:p-8"
        >
          {me.acting && (
            <Notice>
              <strong>Sesión de cajero: {me.acting.name}.</strong> Solo puedes
              usar este local con sus permisos. El cambio de cajero llega con la
              caja; para volver a tu cuenta, cierra sesión e ingresa de nuevo.
            </Notice>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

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
    content = (
      <>
        <h1 className="sr-only">
          {access === 'module_disabled' ? 'Módulo desactivado' : 'Sin acceso'}
        </h1>
        <EmptyState
          icon={ShieldAlert}
          title={
            access === 'module_disabled' ? 'Módulo desactivado' : 'Sin acceso'
          }
          description={
            access === 'module_disabled'
              ? 'El negocio no tiene activado este módulo.'
              : 'Tu rol no permite ver esta sección.'
          }
          action={
            <Button asChild variant="outline">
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
        <Notice tone="warning">
          <strong>Negocio suspendido.</strong> Puedes consultar la información,
          pero no hacer cambios.
        </Notice>
      )}
      {current?.demo && access === 'allowed' && !unconfigured && (
        <Notice tone="warning" static>
          <strong>Datos de ejemplo.</strong> Esta sección todavía no está
          conectada: lo que ves es ficticio y nada se guarda.
        </Notice>
      )}
      {content}
    </Shell>
  );
}
