import {
  AUDIT_ACTIONS,
  type AuditEntryDto,
  type AuditQuery,
  type CategoryDto,
  type Page,
} from '@app/types';
import { createFileRoute } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { DataTable } from '@/components/shared/data-table';
import { ErrorState, Loading } from '@/components/shared/feedback';
import { SelectField } from '@/components/shared/form-controls';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import {
  ACTION_LABELS,
  describeActing,
  describeChanges,
  ENTITY_LABELS,
} from '@/lib/audit';
import { businessPath, useBusiness } from '@/lib/business';
import { formatDateTime } from '@/lib/format';

export const Route = createFileRoute('/_app/auditoria')({
  component: AuditGate,
});

type Filters = Pick<AuditQuery, 'storeId' | 'action' | 'from' | 'to'>;
const FILTER_NAMES = ['storeId', 'action', 'from', 'to'] as const;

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
  const [filters, setFilters] = useState<Filters>({});
  const [rangeError, setRangeError] = useState(false);
  const entries = usePaged(
    `${businessId}|${JSON.stringify(filters)}`,
    (cursor) =>
      api.request<Page<AuditEntryDto>>(businessPath(businessId, '/audit'), {
        query: { ...filters, cursor },
      }),
  );
  // Solo ponen nombre a las categorías del detalle: si no llegan, se lee igual.
  const categories = useResource(`categories|${businessId}`, () =>
    api.request<CategoryDto[]>(businessPath(businessId, '/catalog/categories')),
  );
  const context = {
    storeNames: new Map(stores.map((store) => [store.id, store.name])),
    categoryNames: new Map(
      (categories.data ?? []).map((category) => [category.id, category.name]),
    ),
  };
  const filtered = Object.keys(filters).length > 0;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = Object.fromEntries(
      FILTER_NAMES.flatMap((name) => {
        const value = String(data.get(name) ?? '');
        return value ? [[name, value]] : [];
      }),
    ) as Filters;
    const inverted = Boolean(next.from && next.to && next.from > next.to);
    setRangeError(inverted);
    if (!inverted) setFilters(next);
  }

  return (
    <>
      <PageHeader
        title="Auditoría"
        description="Quién hizo cada cambio y quién lo autorizó. No se puede editar ni borrar."
      />
      {!roles.includes('owner') && (
        <p className="text-sm text-muted-foreground">
          Ves las entradas de tus locales. Las del negocio completo solo las ve
          el dueño.
        </p>
      )}
      <form
        method="post"
        role="search"
        aria-label="Filtros del registro"
        onSubmit={apply}
        onReset={() => {
          setRangeError(false);
          setFilters({});
        }}
        className="grid items-end gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_10rem_10rem_auto]"
      >
        <SelectField label="Local" name="storeId" defaultValue="">
          <option value="">Todos</option>
          {stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Acción" name="action" defaultValue="">
          <option value="">Todas</option>
          {AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {ACTION_LABELS[action]}
            </option>
          ))}
        </SelectField>
        <label className="grid gap-1.5 text-sm font-medium">
          Desde
          <Input name="from" type="date" />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Hasta
          <Input name="to" type="date" aria-invalid={rangeError} />
        </label>
        <div className="flex gap-2">
          <Button type="submit">Filtrar</Button>
          <Button type="reset" variant="outline">
            Limpiar
          </Button>
        </div>
      </form>
      {rangeError && (
        <Notice tone="error">
          La fecha «Desde» no puede ser posterior a «Hasta».
        </Notice>
      )}

      {entries.error !== null && (
        <ErrorState
          error={entries.error}
          onRetry={() => void entries.retry()}
        />
      )}
      {entries.items === null ? (
        entries.error === null && <Loading label="Cargando el registro…" />
      ) : (
        <DataTable
          caption="Registro de auditoría, de lo más nuevo a lo más antiguo"
          emptyMessage={
            filtered
              ? 'Ninguna entrada coincide con los filtros.'
              : 'Todavía no hay cambios registrados.'
          }
          rows={entries.items}
          columns={[
            {
              header: 'Fecha',
              cell: (row) => (
                <time dateTime={row.at}>{formatDateTime(row.at)}</time>
              ),
            },
            {
              header: 'Quién',
              cell: (row) => {
                if (row.actor.kind === 'platform') return 'Plataforma';
                const acting = describeActing(row.actingStoreId, context);
                if (!acting) return row.actor.name;
                return (
                  <div className="grid">
                    {row.actor.name}
                    <span className="text-xs text-muted-foreground">
                      {acting}
                    </span>
                  </div>
                );
              },
            },
            {
              header: 'Autorizó',
              cell: (row) => row.authorizedBy?.name ?? '—',
            },
            {
              header: 'Acción',
              cell: (row) => (
                <div className="grid">
                  <span className="font-medium">
                    {ACTION_LABELS[row.action] ?? row.action}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {ENTITY_LABELS[row.entity] ?? row.entity}
                    {row.storeId &&
                      ` · ${context.storeNames.get(row.storeId) ?? 'Otro local'}`}
                  </span>
                </div>
              ),
            },
            {
              header: 'Detalle',
              cell: (row) => {
                const changes = describeChanges(row, context);
                if (changes.length === 0 && !row.reason) return '—';
                return (
                  <ul className="w-64 whitespace-normal">
                    {changes.map((change) => (
                      <li key={change.label}>
                        <span className="text-muted-foreground">
                          {change.label}:
                        </span>{' '}
                        {change.before !== null && (
                          <>
                            {change.before}
                            <span aria-hidden> → </span>
                            <span className="sr-only"> pasó a </span>
                          </>
                        )}
                        {change.after ?? '—'}
                      </li>
                    ))}
                    {row.reason && (
                      <li>
                        <span className="text-muted-foreground">Motivo:</span>{' '}
                        {row.reason}
                      </li>
                    )}
                  </ul>
                );
              },
            },
          ]}
        />
      )}
      {entries.nextCursor && (
        <Button
          type="button"
          variant="outline"
          className="justify-self-center"
          disabled={entries.loading}
          onClick={() => void entries.loadMore()}
        >
          {entries.loading ? 'Cargando…' : 'Cargar más'}
        </Button>
      )}
    </>
  );
}
