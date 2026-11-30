import { MODULE_KEYS, ROLES, type ModuleKey, type Role } from '@app/types';
import { Link, useRouterState } from '@tanstack/react-router';
import {
  CalendarDays,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Settings,
  ShieldAlert,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { DEMO_BUSINESS, ROLE_LABELS } from '@/lib/demo/data';
import { useDemoSession } from '@/lib/demo/session';
import {
  accessTo,
  NAV_ITEMS,
  visibleItems,
  type NavItem,
} from '@/lib/navigation';

const ICONS: Record<NavItem['to'], LucideIcon> = {
  '/inicio': LayoutDashboard,
  '/caja': Receipt,
  '/inventario': Package,
  '/agenda': CalendarDays,
  '/clientes': Users,
  '/equipo': UserCog,
  '/auditoria': History,
  '/ajustes': Settings,
};

const MODULE_LABELS: Record<ModuleKey, string> = {
  inventory: 'Inventario',
  pos: 'Caja',
  agenda: 'Agenda',
};

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { role, modules } = useDemoSession();

  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="px-2 pt-2">
        <p className="font-semibold text-sidebar-active-foreground">
          ERP-Tiendas
        </p>
        <p className="text-xs">
          {DEMO_BUSINESS.name} · {DEMO_BUSINESS.store}
        </p>
      </div>
      <nav aria-label="Secciones" className="grid gap-1">
        {visibleItems([role], modules).map((item) => {
          const Icon = ICONS[item.to];
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              className="flex min-h-10 items-center gap-3 rounded-md px-3 text-sm hover:bg-sidebar-active hover:text-sidebar-active-foreground"
              activeProps={{
                className:
                  'bg-sidebar-active font-medium text-sidebar-active-foreground',
              }}
            >
              <Icon aria-hidden className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <Link
        to="/ingresar"
        className="mt-auto flex min-h-10 items-center gap-3 rounded-md px-3 text-sm hover:bg-sidebar-active"
      >
        <LogOut aria-hidden className="size-4" />
        Salir
      </Link>
    </div>
  );
}

/** Barra exclusiva de la plantilla; se elimina al conectar la sesión real. */
function DemoToolbar() {
  const { role, modules, setRole, toggleModule } = useDemoSession();

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b bg-warning-surface px-4 py-2 text-sm text-warning">
      <strong>Plantilla con datos de ejemplo</strong>
      <label className="flex items-center gap-2">
        Rol
        <select
          className="h-8 rounded-md border border-input bg-card px-2 text-foreground"
          value={role}
          onChange={(event) => setRole(event.target.value as Role)}
        >
          {ROLES.map((key) => (
            <option key={key} value={key}>
              {ROLE_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-wrap items-center gap-3">
        <legend className="sr-only">Módulos activados</legend>
        {MODULE_KEYS.map((key) => (
          <label key={key} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={modules.includes(key)}
              onChange={() => toggleModule(key)}
            />
            {MODULE_LABELS[key]}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

/** Estructura de las pantallas con sesión: menú lateral, o cajón en móvil. */
export function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { role, modules } = useDemoSession();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  const current = NAV_ITEMS.find((item) => item.to === pathname);
  const access = current ? accessTo(current, [role], modules) : 'allowed';

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-screen bg-sidebar text-sidebar-foreground lg:block">
        <SidebarContent />
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-black/50"
            onClick={() => setMenuOpen(false)}
          />
          <div className="relative h-full w-64 bg-sidebar text-sidebar-foreground">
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
            <SidebarContent onNavigate={() => setMenuOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <div className="flex items-center gap-2 border-b bg-card px-3 py-2 lg:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Abrir menú"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Menu aria-hidden />
          </Button>
          <span className="font-semibold">ERP-Tiendas</span>
        </div>
        <DemoToolbar />
        <main className="mx-auto grid w-full max-w-6xl grid-cols-[minmax(0,1fr)] content-start gap-6 p-4 lg:p-8">
          {access === 'allowed' ? (
            children
          ) : (
            <EmptyState
              icon={ShieldAlert}
              title={
                access === 'module_disabled'
                  ? 'Módulo desactivado'
                  : 'Sin acceso'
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
          )}
        </main>
      </div>
    </div>
  );
}
