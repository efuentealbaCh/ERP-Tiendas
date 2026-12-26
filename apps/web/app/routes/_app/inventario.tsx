import type {
  CategoryDto,
  Page,
  StockRowDto,
  StockStatus,
  StockSummaryDto,
} from '@app/types';
import { formatClp, formatQuantity, lineAmount } from '@app/utils';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Boxes, PanelRight, SearchX, Store } from 'lucide-react';
import { useState } from 'react';
import { ItemImage } from '@/components/catalog/item-image';
import { StockLevel, StockWarning } from '@/components/inventory/stock-level';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { Facts } from '@/components/shared/facts';
import {
  ListSkeleton,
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
import { Button } from '@/components/ui/button';
import { useItemActions } from '@/hooks/use-item-actions';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { formatCount } from '@/lib/trade';
import { cn } from '@/lib/utils';

const STATUS_FILTERS = {
  bajo: 'low',
  agotado: 'out',
  suficiente: 'ok',
  'sin-registro': 'untracked',
} as const satisfies Record<string, StockStatus>;
type StatusFilter = keyof typeof STATUS_FILTERS;

interface Search {
  q?: string;
  categoria?: string;
  estado?: StatusFilter;
}

const text = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined;

export const Route = createFileRoute('/_app/inventario')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const status = text(search.estado);
    return {
      q: text(search.q),
      categoria: text(search.categoria),
      estado:
        status !== undefined && Object.hasOwn(STATUS_FILTERS, status)
          ? (status as StatusFilter)
          : undefined,
    };
  },
  component: InventoryPage,
});

function InventoryPage() {
  const { store } = useBusiness();
  if (!store) {
    return (
      <>
        <PageHeader title="Inventario" />
        <EmptyState
          icon={Store}
          title="No hay un local activo"
          description="El stock se lleva por local. El dueño puede activar uno en Ajustes."
        />
      </>
    );
  }
  return <Stock key={store.id} storeId={store.id} />;
}

function Stock({ storeId }: { storeId: string }) {
  const { membership } = useBusiness();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { catalogItem } = useItemActions();
  const [open, setOpen] = useState<StockRowDto | null>(null);
  const path = businessPath(
    membership.businessId,
    `/stores/${encodeURIComponent(storeId)}/inventory`,
  );
  const query = {
    q: search.q,
    categoryId: search.categoria === 'sin' ? 'none' : search.categoria,
    status: search.estado && STATUS_FILTERS[search.estado],
  };
  const rows = usePaged(path, JSON.stringify(query), (cursor) =>
    api.request<Page<StockRowDto>>(path, { query: { ...query, cursor } }),
  );
  const summary = useResource(
    `${path}/summary`,
    () => api.request<StockSummaryDto>(`${path}/summary`),
    { cache: true },
  );
  const categories = useResource(
    `categories|${membership.businessId}`,
    () =>
      api.request<CategoryDto[]>(
        businessPath(membership.businessId, '/catalog/categories'),
      ),
    { cache: true },
  );
  const categoryNames = new Map(
    (categories.data ?? []).map(({ id, name }) => [id, name]),
  );
  const setFilter = (name: keyof Search, value: string) =>
    void navigate({
      search: (current) => ({ ...current, [name]: value || undefined }),
      replace: true,
    });
  const filtered = Object.values(search).some((value) => value !== undefined);

  return (
    <>
      <PageHeader title="Inventario" />
      <ResourceView
        resource={summary}
        loading={<StatsSkeleton label="Cargando el resumen" count={4} />}
      >
        {({ products, low, out, value }) => (
          <Stats label="Resumen del inventario">
            <Stat label="Productos" value={formatCount(products)} />
            <Stat
              label="Con poco stock"
              value={formatCount(low)}
              tone={low > 0 ? 'warning' : undefined}
            />
            <Stat label="Agotados" value={formatCount(out)} />
            <Stat label="Valor al costo neto" value={formatClp(value)} />
          </Stats>
        )}
      </ResourceView>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Toolbar>
          <SearchField
            label="Buscar en el inventario"
            placeholder="Nombre, SKU o código de barras"
            value={search.q ?? ''}
            onSearch={(q) => setFilter('q', q.trim())}
          />
          <FilterMenu
            label="Estado"
            value={search.estado ?? ''}
            onChange={(value) => setFilter('estado', value)}
            options={[
              { value: '', label: 'Todos los estados' },
              { value: 'bajo', label: 'Con poco stock' },
              { value: 'agotado', label: 'Agotados' },
              { value: 'suficiente', label: 'Con stock suficiente' },
              { value: 'sin-registro', label: 'Sin registro' },
            ]}
          />
          <FilterMenu
            label="Categoría"
            value={search.categoria ?? ''}
            onChange={(value) => setFilter('categoria', value)}
            options={[
              { value: '', label: 'Todas las categorías' },
              ...(categories.data ?? []).map(({ id, name }) => ({
                value: id,
                label: name,
              })),
              { value: 'sin', label: 'Sin categoría' },
            ]}
          />
          <ClearFilters
            visible={filtered}
            onClear={() => void navigate({ search: {}, replace: true })}
          />
        </Toolbar>
        <PagedView
          list={rows}
          loading={<ListSkeleton media label="Cargando el inventario…" />}
        >
          {(items) =>
            items.length > 0 ? (
              <DataTable
                caption="Stock por producto, en orden alfabético"
                rows={items}
                rowKey={(row) => row.itemId}
                selected={open?.itemId}
                menu={{
                  label: (row) => `Acciones de ${row.name}`,
                  from: 'md',
                  actions: (row) => [
                    {
                      label: 'Ver existencias',
                      icon: PanelRight,
                      onSelect: () => setOpen(row),
                    },
                    ...catalogItem({ id: row.itemId, sku: row.sku }),
                  ],
                }}
                columns={[
                  {
                    header: 'Producto',
                    className: 'w-full @3xl:w-1/2',
                    cell: (row) => (
                      <div className="flex min-w-0 items-center gap-3">
                        <ItemImage
                          photo={row.photo}
                          kind="product"
                          name={row.name}
                          categoryId={row.categoryId}
                        />
                        <button
                          type="button"
                          data-row-action
                          className={cn(
                            ROW_ACTION,
                            'line-clamp-2 cursor-pointer wrap-anywhere',
                          )}
                          onClick={() => setOpen(row)}
                        >
                          {row.name}
                        </button>
                      </div>
                    ),
                  },
                  {
                    header: 'Nivel',
                    from: 'md',
                    cell: (row) => <StockLevel row={row} />,
                  },
                  {
                    header: 'Mínimo',
                    from: 'lg',
                    numeric: true,
                    className: 'whitespace-nowrap text-muted-foreground',
                    cell: (row) => formatQuantity(row.minStock, row.unit),
                  },
                  {
                    header: 'Stock',
                    numeric: true,
                    className: 'whitespace-nowrap',
                    cell: (row) => <Quantity row={row} />,
                  },
                ]}
              />
            ) : filtered ? (
              <EmptyState
                icon={SearchX}
                title="Nada coincide con la búsqueda"
                description="Prueba con otro nombre o quita algún filtro."
              />
            ) : (
              <EmptyState
                icon={Boxes}
                title="Todavía no hay productos"
                description="Cuando el catálogo tenga productos, su stock aparece aquí."
              />
            )
          }
        </PagedView>
      </div>
      {open && (
        <StockDetail
          row={open}
          category={open.categoryId ? categoryNames.get(open.categoryId) : null}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function Quantity({ row }: { row: StockRowDto }) {
  if (row.quantity === null) {
    return <span className="text-muted-foreground">Sin registro</span>;
  }
  return (
    <span className="flex flex-wrap-reverse items-center whitespace-nowrap @xl:flex-nowrap justify-end gap-x-3 gap-y-0.5">
      <StockWarning status={row.status} />
      <span className="min-w-10 font-medium">
        {formatQuantity(row.quantity, row.unit)}
      </span>
    </span>
  );
}

/** Cuánto falta o sobra frente al mínimo, en una frase. */
function describeLevel({ quantity, minStock, unit }: StockRowDto): string {
  if (quantity === null) {
    return 'Este local nunca registró stock de este producto.';
  }
  const missing = minStock - quantity;
  if (missing > 0) {
    return `Faltan ${formatQuantity(missing, unit)} para llegar al mínimo.`;
  }
  if (minStock === 0) return 'No tiene un mínimo definido.';
  if (missing === 0) return 'Está justo en su mínimo.';
  return `Le quedan ${formatQuantity(-missing, unit)} sobre el mínimo.`;
}

function StockDetail({
  row,
  category,
  onClose,
}: {
  row: StockRowDto;
  category: string | null | undefined;
  onClose: () => void;
}) {
  const { quantity, minStock, unit, cost } = row;
  return (
    <Modal
      place="side"
      title={row.name}
      description={category ?? 'Sin categoría'}
      media={
        <ItemImage
          photo={row.photo}
          kind="product"
          name={row.name}
          categoryId={row.categoryId}
        />
      }
      onClose={onClose}
      footer={
        <Button asChild variant="secondary" className="flex-1">
          <Link to="/catalogo/$itemId" params={{ itemId: row.itemId }}>
            Abrir en el catálogo
          </Link>
        </Button>
      }
    >
      <div className="grid gap-3">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-4xl font-semibold tracking-tight tabular-nums">
            {quantity === null
              ? 'Sin registro'
              : formatQuantity(quantity, unit)}
          </span>
          <StockWarning status={row.status} />
        </p>
        <StockLevel row={row} wide />
        <p className="text-sm text-pretty text-muted-foreground">
          {describeLevel(row)}
        </p>
      </div>
      <Facts
        rows={[
          ['Stock mínimo', formatQuantity(minStock, unit)],
          ['SKU', row.sku ?? 'Sin SKU'],
          ['Costo neto', cost === null ? 'Sin costo' : formatClp(cost)],
          [
            'Valor en stock',
            cost === null || quantity === null
              ? 'Sin calcular'
              : formatClp(lineAmount(cost, Math.max(0, quantity), unit)),
          ],
        ]}
      />
    </Modal>
  );
}
