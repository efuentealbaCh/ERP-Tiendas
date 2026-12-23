import type { MeResponse, StockSummaryDto } from '@app/types';
import {
  Link,
  useLocation,
  type LinkComponentProps,
} from '@tanstack/react-router';
import {
  Building2,
  Ellipsis,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { Toaster } from '@/components/shared/toaster';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipProvider } from '@/components/ui/tooltip';
import { useResource } from '@/hooks/use-resource';
import { useStoredFlag } from '@/hooks/use-stored-flag';
import { api } from '@/lib/api';
import { businessPath, type CurrentBusiness } from '@/lib/business';
import { visibleGroups } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { AccountMenu } from './account-menu';
import { BrandMark } from './brand';
import { NAV_ICONS } from './nav-icons';
import { PlaceSwitcher } from './place-switcher';

const loadCommandMenu = () => import('./command-menu');
const CommandMenu = lazy(loadCommandMenu);

const COLLAPSED_KEY = 'erp.sidebarCollapsed';
/** En el teléfono caben cinco pestañas; con más, la última es «Más». */
const TABS = 5;

interface Section {
  to: LinkComponentProps['to'];
  label: string;
  icon: LucideIcon;
  count?: number;
}

/** Los productos en su mínimo, para el menú. Sin inventario no pregunta. */
function useLowStock(business: CurrentBusiness | null, visible: boolean) {
  const path =
    business?.store && visible
      ? businessPath(
          business.membership.businessId,
          `/stores/${business.store.id}/inventory/summary`,
        )
      : null;
  const { data } = useResource<StockSummaryDto | null>(
    path ?? '',
    async () => (path ? api.request<StockSummaryDto>(path) : null),
    { cache: true },
  );
  return data?.low ?? 0;
}

function useSections(
  business: CurrentBusiness | null,
  platform: boolean,
): Section[][] {
  const groups = business
    ? visibleGroups(business.membership.roles, business.enabledModules)
    : [];
  const lowStock = useLowStock(
    business,
    groups.flat().some((item) => item.to === '/inventario'),
  );
  if (platform) {
    return [[{ to: '/plataforma', label: 'Negocios', icon: Building2 }]];
  }
  return groups.map((group) =>
    group.map((item) => ({
      ...item,
      icon: NAV_ICONS[item.to],
      count: item.to === '/inventario' ? lowStock : 0,
    })),
  );
}

function Count({ value }: { value: number }) {
  return (
    <span className="ml-auto rounded-md bg-warning-surface px-1.5 text-xs font-medium text-warning tabular-nums">
      {value}
      <span className="sr-only"> con poco stock</span>
    </span>
  );
}

function SidebarLink({
  section: { to, label, icon: Icon, count = 0 },
  compact,
}: {
  section: Section;
  compact: boolean;
}) {
  return (
    <Tooltip label={label} disabled={!compact}>
      <Link
        to={to}
        aria-label={compact ? label : undefined}
        className={cn(
          'group/link focus-ring relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground [@media(max-height:36rem)]:h-8 hover:bg-foreground/5 hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-panel',
          compact && 'w-11 justify-center px-0',
        )}
      >
        <Icon
          aria-hidden
          className="size-4.5 shrink-0 group-aria-[current=page]/link:text-primary"
        />
        {!compact && <span className="truncate">{label}</span>}
        {count > 0 &&
          (compact ? (
            <span className="absolute top-1.5 right-2 size-2 rounded-full bg-chart-purchases" />
          ) : (
            <Count value={count} />
          ))}
      </Link>
    </Tooltip>
  );
}

function PhoneTabs({ sections }: { sections: Section[] }) {
  const [open, setOpen] = useState(false);
  const path = useLocation({ select: (location) => location.pathname });
  if (sections.length < 2) return null;
  const all = sections.length <= TABS;
  const tabs = all ? sections : sections.slice(0, TABS - 1);
  const rest = all ? [] : sections.slice(TABS - 1);
  const inRest = rest.some(({ to }) => to && path.startsWith(to));
  const restCount = rest.some((section) => section.count);
  const tab =
    'relative grid min-w-0 flex-1 justify-items-center gap-0.5 rounded-lg px-0.5 py-1.5 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:font-medium aria-[current=page]:text-primary';
  return (
    <>
      <nav
        aria-label="Secciones"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-card px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:hidden"
      >
        {tabs.map(({ to, label, icon: Icon, count = 0 }) => (
          <Link key={to} to={to} className={tab}>
            <Icon aria-hidden className="size-5" />
            <span className="max-w-full truncate">{label}</span>
            {count > 0 && (
              <span className="absolute top-1 left-1/2 ml-2 size-2 rounded-full bg-chart-purchases" />
            )}
          </Link>
        ))}
        {rest.length > 0 && (
          <button
            type="button"
            className={cn(tab, inRest && 'font-medium text-primary')}
            onClick={() => setOpen(true)}
          >
            <Ellipsis aria-hidden className="size-5" />
            Más
            {restCount && (
              <span className="absolute top-1 left-1/2 ml-2 size-2 rounded-full bg-chart-purchases" />
            )}
          </button>
        )}
      </nav>
      {open && (
        <Modal
          title="Más secciones"
          place="side"
          onClose={() => setOpen(false)}
        >
          <ul className="-mx-2 grid pb-[env(safe-area-inset-bottom)]">
            {rest.map(({ to, label, icon: Icon, count = 0 }) => (
              <li key={to}>
                <Link
                  to={to}
                  onClick={() => setOpen(false)}
                  className="focus-ring flex min-h-12 items-center gap-3 rounded-lg px-3 hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground"
                >
                  <Icon aria-hidden className="size-5 text-muted-foreground" />
                  {label}
                  {count > 0 && <Count value={count} />}
                </Link>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}

/** Los atajos del marco: Ctrl+K busca y Ctrl+B pliega el menú. */
function useShortcuts(actions: Record<string, (() => void) | null>) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
        return;
      }
      const action = actions[event.key.toLowerCase()];
      // Con una ventana abierta manda la ventana.
      if (!action || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      action();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
}

const FRAME =
  'min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:data-collapsed:grid-cols-[4.25rem_minmax(0,1fr)]';
const PANEL =
  'min-w-0 bg-card max-lg:min-h-dvh lg:my-2 lg:mr-2 lg:min-h-[calc(100dvh-1rem)] lg:rounded-2xl lg:shadow-panel';
const CONTENT =
  'mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] content-start gap-7 px-4 pt-4 pb-28 outline-none lg:px-8 lg:pt-7 lg:pb-12';

/**
 * El único marco de las pantallas con sesión: menú lateral y hoja de trabajo,
 * o pestañas abajo en el teléfono. Sin negocio (`business: null`) ofrece solo
 * la cuenta; con `platform`, el área del operador.
 */
export function Shell({
  me,
  business,
  platform = false,
  children,
}: {
  me: MeResponse;
  business: CurrentBusiness | null;
  platform?: boolean;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useStoredFlag(COLLAPSED_KEY);
  const [searching, setSearching] = useState(false);
  const groups = useSections(business, platform);
  const search = business ? () => setSearching(true) : null;
  useShortcuts({ k: search, b: () => setCollapsed(!collapsed) });

  const account = {
    me,
    platform,
    roles: business?.membership.roles ?? [],
  };
  const place = (compact: boolean) =>
    business ? (
      <PlaceSwitcher business={business} compact={compact} />
    ) : (
      <div className="flex items-center gap-2.5 p-1.5">
        <BrandMark className="size-8 shrink-0" />
        {!compact && <span className="text-sm font-semibold">ERP-Tiendas</span>}
      </div>
    );

  return (
    <TooltipProvider delayDuration={200}>
      <div className={FRAME} data-collapsed={collapsed || undefined}>
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-foreground focus:px-3 focus:py-2 focus:text-sm focus:text-background"
        >
          Saltar al contenido
        </a>
        <aside
          className={cn(
            'sticky top-0 hidden h-dvh flex-col gap-3 p-3 *:shrink-0 lg:flex',
            collapsed && 'items-center',
          )}
        >
          {place(collapsed)}
          {search && (
            <Tooltip label="Buscar" disabled={!collapsed}>
              <button
                type="button"
                aria-label="Buscar en todo"
                aria-keyshortcuts="Control+K"
                onClick={search}
                onPointerEnter={() => void loadCommandMenu()}
                className={cn(
                  'focus-ring flex h-9 items-center gap-2.5 rounded-lg bg-foreground/5 px-2.5 text-sm text-muted-foreground hover:bg-foreground/8 hover:text-foreground',
                  collapsed && 'w-11 justify-center px-0',
                )}
              >
                <Search aria-hidden className="size-4.5 shrink-0" />
                {!collapsed && (
                  <>
                    Buscar
                    <kbd className="ml-auto font-sans text-xs">Ctrl K</kbd>
                  </>
                )}
              </button>
            </Tooltip>
          )}
          {groups.length > 0 && (
            <nav
              aria-label="Secciones"
              className="-m-1 grid min-h-0 shrink! content-start gap-5 overflow-y-auto p-1 [@media(max-height:36rem)]:gap-2"
            >
              {groups.map((group) => (
                <div key={group[0]!.to} className="grid gap-0.5">
                  {group.map((section) => (
                    <SidebarLink
                      key={section.to}
                      section={section}
                      compact={collapsed}
                    />
                  ))}
                </div>
              ))}
            </nav>
          )}
          <div
            className={cn(
              'mt-auto flex items-center gap-1',
              collapsed && 'flex-col-reverse',
            )}
          >
            <div className="min-w-0 flex-1">
              <AccountMenu {...account} compact={collapsed} />
            </div>
            <Tooltip
              label={collapsed ? 'Abrir el menú' : 'Plegar el menú'}
              side={collapsed ? 'right' : 'top'}
            >
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={collapsed ? 'Abrir el menú' : 'Plegar el menú'}
                aria-keyshortcuts="Control+B"
                className="text-muted-foreground hover:bg-foreground/5"
                onClick={() => setCollapsed(!collapsed)}
              >
                {collapsed ? (
                  <PanelLeftOpen aria-hidden />
                ) : (
                  <PanelLeftClose aria-hidden />
                )}
              </Button>
            </Tooltip>
          </div>
        </aside>

        <div className={PANEL}>
          <div className="flex items-center gap-1 px-2.5 pt-2 lg:hidden">
            <div className="min-w-0 flex-1">{place(false)}</div>
            {search && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Buscar en todo"
                onClick={search}
              >
                <Search aria-hidden className="size-5" />
              </Button>
            )}
            <AccountMenu {...account} compact />
          </div>
          <main id="contenido" tabIndex={-1} className={CONTENT}>
            {me.acting && (
              <Notice static>
                <strong>Sesión de cajero: {me.acting.name}.</strong> Solo puedes
                usar este local con sus permisos. Para volver a tu cuenta,
                cierra sesión e ingresa de nuevo.
              </Notice>
            )}
            {children}
          </main>
        </div>
        <PhoneTabs sections={groups.flat()} />
      </div>
      {searching && (
        <Suspense>
          <CommandMenu onClose={() => setSearching(false)} />
        </Suspense>
      )}
      <Toaster />
    </TooltipProvider>
  );
}

/** El marco vacío mientras se abre la sesión o el negocio. */
export function ShellSkeleton({ label }: { label: string }) {
  const collapsed =
    typeof window !== 'undefined' &&
    window.localStorage.getItem(COLLAPSED_KEY) === '1';
  return (
    <div className={FRAME} data-collapsed={collapsed || undefined}>
      <p role="status" className="sr-only">
        {label}
      </p>
      <div className="hidden content-start gap-3 p-3 lg:grid">
        <div className="flex h-11 items-center gap-2.5 p-1.5">
          <Skeleton className="size-8 shrink-0 bg-foreground/8" />
          {!collapsed && <Skeleton className="h-3.5 w-28 bg-foreground/8" />}
        </div>
        <Skeleton className="h-9 bg-foreground/5" />
        <div className="grid gap-4 px-2.5 pt-3">
          {[24, 16, 20, 24, 28, 20].map((width, index) => (
            <Skeleton
              key={index}
              className={cn(
                'h-4 bg-foreground/6',
                collapsed || width === 28 ? 'w-full' : 'w-3/5',
              )}
            />
          ))}
        </div>
      </div>
      <div className={PANEL}>
        <div className={cn(CONTENT, 'max-lg:pt-18')}>
          <Skeleton className="h-8 w-40" />
          <div className="flex gap-12">
            <Skeleton className="h-14 w-32" />
            <Skeleton className="h-14 w-32" />
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
