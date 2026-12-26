import {
  AUDIT_ACTIONS,
  type AuditEntryDto,
  type CategoryDto,
  type Page,
} from '@app/types';
import { createFileRoute } from '@tanstack/react-router';
import { ScrollText, SearchX } from 'lucide-react';
import {
  AuditFilters,
  type AuditSearch,
} from '@/components/audit/audit-filters';
import { AuditTable } from '@/components/audit/audit-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { AREAS, type AuditContext } from '@/lib/audit';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { parseDay, todayIn } from '@/lib/dates';
import { BUSINESS_TIMEZONE } from '@/lib/format';
import { UUID } from '@/lib/selection';

const idOf = (value: unknown) =>
  typeof value === 'string' && UUID.test(value) ? value : undefined;

export const Route = createFileRoute('/_app/auditoria')({
  validateSearch: (search: Record<string, unknown>): AuditSearch => ({
    tipo: AREAS.find(({ slug }) => slug === search.tipo)?.slug,
    local: idOf(search.local),
    persona: idOf(search.persona),
    elemento: idOf(search.elemento),
    accion: AUDIT_ACTIONS.find((action) => action === search.accion),
    desde: parseDay(search.desde),
    hasta: parseDay(search.hasta),
  }),
  component: AuditGate,
});

/** Con un cajero activo la auditoría no se lee: exige la cuenta (D5). */
function AuditGate() {
  const { acting } = useBusiness();
  if (!acting) return <AuditPage />;
  return (
    <>
      <PageHeader title="Auditoría" description="Quién hizo qué y cuándo." />
      <Notice tone="warning" static>
        <strong>Hay un cajero activo.</strong> La auditoría se ve solo con tu
        cuenta. Cierra sesión e ingresa con tu correo y clave.
      </Notice>
    </>
  );
}

function AuditPage() {
  const { membership, stores } = useBusiness();
  const { businessId, roles } = membership;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const path = businessPath(businessId, '/audit');
  const area = AREAS.find(({ slug }) => slug === search.tipo)?.area;
  const query = {
    area,
    storeId: search.local,
    actorUserId: search.persona,
    entityId: search.elemento,
    action: search.accion,
    from: search.desde,
    to: search.hasta,
  };
  const entries = usePaged(path, JSON.stringify(query), (cursor) =>
    api.request<Page<AuditEntryDto>>(path, { query: { ...query, cursor } }),
  );
  // Solo ponen nombre a las categorías del detalle: si no llegan, se lee igual.
  const categories = useResource(
    `categories|${businessId}`,
    () =>
      api.request<CategoryDto[]>(
        businessPath(businessId, '/catalog/categories'),
      ),
    { cache: true },
  );
  const context: AuditContext = {
    storeNames: new Map(stores.map((store) => [store.id, store.name])),
    categoryNames: new Map(
      (categories.data ?? []).map((category) => [category.id, category.name]),
    ),
  };
  const filtered = Object.values(search).some((value) => value !== undefined);
  const today = todayIn(BUSINESS_TIMEZONE);

  return (
    <>
      <PageHeader
        title="Auditoría"
        description={
          roles.includes('owner')
            ? 'Quién hizo cada cambio y quién lo autorizó. No se puede editar ni borrar.'
            : 'Los cambios de tus locales. Los del negocio completo los ve solo el dueño.'
        }
      />
      <AuditFilters
        search={search}
        entries={entries.stale ? null : entries.items}
        today={today}
        onChange={(patch) =>
          void navigate({
            search: (current) => ({ ...current, ...patch }),
            replace: true,
          })
        }
        onClear={() => void navigate({ search: {}, replace: true })}
      />

      <PagedView
        list={entries}
        loading={<ListSkeleton label="Cargando el registro…" />}
      >
        {(items) =>
          items.length > 0 ? (
            <AuditTable
              entries={items}
              more={entries.nextCursor !== null}
              context={context}
              today={today}
              showStore={stores.length > 1}
            />
          ) : filtered ? (
            <EmptyState
              icon={SearchX}
              title="Ninguna entrada coincide con los filtros"
              description="Prueba con más días o con otra acción."
            />
          ) : (
            <EmptyState
              icon={ScrollText}
              title="Todavía no hay cambios registrados"
            />
          )
        }
      </PagedView>
    </>
  );
}
