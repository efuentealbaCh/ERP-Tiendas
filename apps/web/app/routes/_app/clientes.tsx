import type {
  CustomerDetailDto,
  CustomerFilter,
  CustomerRowDto,
  CustomersSummaryDto,
  Page,
} from '@app/types';
import { CUSTOMER_MOVEMENTS } from '@app/types';
import { formatClp, formatPhone } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { SearchX, Users } from 'lucide-react';
import { Avatar } from '@/components/shared/avatar';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import {
  ListSkeleton,
  Loading,
  PagedView,
  ResourceView,
} from '@/components/shared/feedback';
import {
  ClearFilters,
  FilterMenu,
  SearchField,
  Toolbar,
} from '@/components/shared/filters';
import { Modal } from '@/components/shared/modal';
import { PageHeader } from '@/components/shared/page-header';
import { Stat, Stats, StatsSkeleton } from '@/components/shared/stat-card';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { formatDateTime } from '@/lib/format';
import { callAction, copyAction, openActions } from '@/lib/item-actions';
import { formatCount } from '@/lib/trade';
import { cn } from '@/lib/utils';

const CREDIT_FILTERS = {
  deben: 'debt',
  habilitado: 'credit',
} as const satisfies Record<string, CustomerFilter>;

interface Search {
  q?: string;
  fiado?: keyof typeof CREDIT_FILTERS;
  /** El cliente con su ficha abierta. */
  cliente?: string;
}

const text = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined;

export const Route = createFileRoute('/_app/clientes')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    q: text(search.q),
    fiado:
      search.fiado === 'deben' || search.fiado === 'habilitado'
        ? search.fiado
        : undefined,
    cliente: text(search.cliente),
  }),
  component: CustomersPage,
});

function CustomersPage() {
  const { membership } = useBusiness();
  const { q, fiado, cliente } = Route.useSearch();
  const navigate = Route.useNavigate();
  const path = businessPath(membership.businessId, '/customers');
  const query = { q, filter: fiado && CREDIT_FILTERS[fiado] };
  const rows = usePaged(path, JSON.stringify(query), (cursor) =>
    api.request<Page<CustomerRowDto>>(path, { query: { ...query, cursor } }),
  );
  const summary = useResource(
    `${path}/summary`,
    () => api.request<CustomersSummaryDto>(`${path}/summary`),
    { cache: true },
  );
  const setSearch = (change: Search) =>
    void navigate({
      search: (current) => ({ ...current, ...change }),
      replace: true,
    });
  const filtered = q !== undefined || fiado !== undefined;

  return (
    <>
      <PageHeader title="Clientes" />
      <ResourceView
        resource={summary}
        loading={<StatsSkeleton label="Cargando el resumen" count={3} />}
      >
        {({ customers, debtors, owed }) => (
          <Stats label="Resumen de clientes">
            <Stat label="Clientes" value={formatCount(customers)} />
            <Stat label="Deben" value={formatCount(debtors)} />
            <Stat label="Fiado por cobrar" value={formatClp(owed)} />
          </Stats>
        )}
      </ResourceView>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Toolbar>
          <SearchField
            label="Buscar clientes"
            placeholder="Nombre o teléfono"
            value={q ?? ''}
            onSearch={(value) => setSearch({ q: value.trim() || undefined })}
          />
          <FilterMenu
            label="Fiado"
            value={fiado ?? ''}
            onChange={(value) =>
              setSearch({ fiado: (value || undefined) as Search['fiado'] })
            }
            options={[
              { value: '', label: 'Todos los clientes' },
              { value: 'deben', label: 'Con deuda' },
              { value: 'habilitado', label: 'Con fiado habilitado' },
            ]}
          />
          <ClearFilters
            visible={filtered}
            onClear={() => setSearch({ q: undefined, fiado: undefined })}
          />
        </Toolbar>
        <PagedView
          list={rows}
          loading={<ListSkeleton media label="Cargando los clientes…" />}
        >
          {(items) =>
            items.length > 0 ? (
              <DataTable
                caption="Clientes, en orden alfabético"
                rows={items}
                rowKey={(row) => row.id}
                selected={cliente}
                menu={{
                  label: (row) => `Acciones de ${row.name}`,
                  from: 'md',
                  actions: (row) => [
                    ...openActions('Ver cuenta', {
                      to: '/clientes',
                      search: { q, fiado, cliente: row.id },
                    }),
                    callAction(row.phone),
                    copyAction(
                      'el teléfono',
                      row.phone && formatPhone(row.phone),
                    ),
                  ],
                }}
                columns={[
                  {
                    header: 'Nombre',
                    className: 'w-full @3xl:w-1/2',
                    cell: (row) => (
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={row.name} />
                        <div className="grid min-w-0 gap-0.5">
                          <button
                            type="button"
                            data-row-action
                            className={cn(
                              ROW_ACTION,
                              'line-clamp-2 cursor-pointer wrap-anywhere',
                            )}
                            onClick={() => setSearch({ cliente: row.id })}
                          >
                            {row.name}
                          </button>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {row.phone
                              ? formatPhone(row.phone)
                              : 'Sin teléfono'}
                          </span>
                        </div>
                      </div>
                    ),
                  },
                  {
                    header: 'Uso del fiado',
                    from: 'lg',
                    cell: (row) => (
                      <CreditUse
                        balance={row.balance}
                        limit={row.creditLimit}
                      />
                    ),
                  },
                  {
                    header: 'Límite',
                    from: 'md',
                    numeric: true,
                    className: 'whitespace-nowrap text-muted-foreground',
                    cell: (row) =>
                      row.creditLimit === null
                        ? 'Sin fiado'
                        : formatClp(row.creditLimit),
                  },
                  {
                    header: 'Debe',
                    numeric: true,
                    className: 'whitespace-nowrap',
                    cell: (row) =>
                      row.balance === 0 ? (
                        <span className="text-muted-foreground">Al día</span>
                      ) : (
                        <span className="font-medium">
                          {formatClp(row.balance)}
                        </span>
                      ),
                  },
                ]}
              />
            ) : filtered ? (
              <EmptyState
                icon={SearchX}
                title="Nada coincide con la búsqueda"
                description="Prueba con otro nombre o quita el filtro."
              />
            ) : (
              <EmptyState
                icon={Users}
                title="Todavía no hay clientes"
                description="Aparecen aquí quienes compran al fiado o reservan una cita."
              />
            )
          }
        </PagedView>
      </div>
      {cliente && (
        <CustomerDetail
          key={cliente}
          path={`${path}/${encodeURIComponent(cliente)}`}
          onClose={() => setSearch({ cliente: undefined })}
        />
      )}
    </>
  );
}

/** Cuánto del límite está ocupado; pasa a alerta cuando queda menos del 10 %. */
function CreditUse({
  balance,
  limit,
  wide = false,
}: {
  balance: number;
  limit: number | null;
  wide?: boolean;
}) {
  if (!limit) return null;
  const share = Math.max(0, Math.min(1, balance / limit));
  return (
    <svg
      aria-hidden
      height={6}
      className={cn('block', wide ? 'w-full' : 'w-24 @3xl:w-36')}
    >
      <rect width="100%" height={6} rx={3} className="fill-secondary" />
      {share > 0 && (
        <rect
          width={`${share * 100}%`}
          height={6}
          rx={3}
          className={share > 0.9 ? 'fill-warning' : 'fill-primary'}
        />
      )}
    </svg>
  );
}

function CustomerDetail({
  path,
  onClose,
}: {
  path: string;
  onClose: () => void;
}) {
  const customer = useResource(
    path,
    () => api.request<CustomerDetailDto>(path),
    { cache: true },
  );
  const { data } = customer;
  return (
    <Modal
      place="side"
      title={data?.name ?? 'Cliente'}
      description={
        data &&
        (data.phone ? (
          <a
            href={`tel:${data.phone}`}
            className="focus-ring rounded-sm tabular-nums underline-offset-4 hover:underline"
          >
            {formatPhone(data.phone)}
          </a>
        ) : (
          'Sin teléfono'
        ))
      }
      media={data && <Avatar name={data.name} />}
      onClose={onClose}
    >
      <ResourceView
        resource={customer}
        loading={<Loading label="Cargando el cliente…" />}
      >
        {({ balance, creditLimit, movements }) => (
          <>
            <div className="grid gap-3">
              <p className="grid gap-0.5">
                <span className="text-sm text-muted-foreground">
                  {balance > 0 ? 'Debe' : 'Al día'}
                </span>
                <span className="text-4xl font-semibold tracking-tight tabular-nums">
                  {formatClp(balance)}
                </span>
              </p>
              <CreditUse balance={balance} limit={creditLimit} wide />
              <p className="text-sm text-muted-foreground tabular-nums">
                {creditLimit === null
                  ? 'No tiene fiado habilitado.'
                  : balance >= creditLimit
                    ? `Llegó a su límite de ${formatClp(creditLimit)}.`
                    : `Puede fiar ${formatClp(creditLimit - balance)} más, de un límite de ${formatClp(creditLimit)}.`}
              </p>
            </div>
            <section className="mt-3 grid gap-3">
              <h3 className="font-semibold">Movimientos</h3>
              {movements.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Todavía no tiene compras fiadas ni abonos.
                </p>
              ) : (
                <ul className="grid gap-3.5 text-sm">
                  {movements.map((movement) => (
                    <li
                      key={movement.id}
                      className="flex items-start justify-between gap-4"
                    >
                      <span className="grid">
                        <span className="font-medium">
                          {movement.kind === 'charge'
                            ? 'Compra fiada'
                            : 'Abono'}
                        </span>
                        <time
                          dateTime={movement.at}
                          className="text-xs text-muted-foreground tabular-nums"
                        >
                          {formatDateTime(movement.at)}
                        </time>
                      </span>
                      <span
                        className={cn(
                          'font-medium tabular-nums',
                          movement.kind === 'payment' && 'text-success',
                        )}
                      >
                        {movement.kind === 'payment' && '−'}
                        {formatClp(movement.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {movements.length === CUSTOMER_MOVEMENTS && (
                <p className="text-xs text-muted-foreground">
                  Se muestran los últimos {CUSTOMER_MOVEMENTS} movimientos.
                </p>
              )}
            </section>
          </>
        )}
      </ResourceView>
    </Modal>
  );
}
