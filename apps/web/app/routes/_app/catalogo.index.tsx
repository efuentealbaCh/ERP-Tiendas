import {
  CATALOG_QUERY_MAX,
  type CatalogActiveFilter,
  type CatalogItemQuery,
  type CatalogItemRowDto,
  type CategoryDto,
  type ItemKind,
  type Page,
} from '@app/types';
import { formatClp } from '@app/utils';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CalendarClock, Package, Plus, SearchX, Tags } from 'lucide-react';
import { ItemImage } from '@/components/catalog/item-image';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import {
  ClearFilters,
  FilterMenu,
  SearchField,
  Toolbar,
} from '@/components/shared/filters';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { useItemActions } from '@/hooks/use-item-actions';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { PER_UNIT_LABELS } from '@/lib/catalog';
import { cn } from '@/lib/utils';

/** En la dirección: `?q=pan&tipo=producto&categoria=sin&estado=todos`. */
interface CatalogSearch {
  q?: string;
  tipo?: 'producto' | 'servicio';
  /** `sin`: sin categoría; si no, el id. */
  categoria?: string;
  estado?: 'inactivos' | 'todos';
}

const KIND_BY_TYPE = {
  producto: 'product',
  servicio: 'service',
} as const satisfies Record<NonNullable<CatalogSearch['tipo']>, ItemKind>;
const ACTIVE_BY_STATE = {
  inactivos: 'false',
  todos: 'all',
} as const satisfies Record<
  NonNullable<CatalogSearch['estado']>,
  CatalogActiveFilter
>;

const text = (value: unknown, max = 200) =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim().slice(0, max)
    : undefined;

export const Route = createFileRoute('/_app/catalogo/')({
  validateSearch: (search: Record<string, unknown>): CatalogSearch => ({
    q: text(search.q, CATALOG_QUERY_MAX),
    tipo:
      search.tipo === 'producto' || search.tipo === 'servicio'
        ? search.tipo
        : undefined,
    categoria: text(search.categoria, 40),
    estado:
      search.estado === 'inactivos' || search.estado === 'todos'
        ? search.estado
        : undefined,
  }),
  component: CatalogPage,
});

function itemQuery(search: CatalogSearch): CatalogItemQuery {
  return {
    q: search.q,
    kind: search.tipo ? KIND_BY_TYPE[search.tipo] : undefined,
    categoryId: search.categoria === 'sin' ? 'none' : search.categoria,
    active: search.estado ? ACTIVE_BY_STATE[search.estado] : undefined,
  };
}

function CatalogPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { membership, store } = useBusiness();
  const { canManage, locked } = useCatalogAccess();
  const { businessId } = membership;
  const path = (suffix: string) => businessPath(businessId, suffix);

  const categories = useResource(
    `categories|${businessId}`,
    () => api.request<CategoryDto[]>(path('/catalog/categories')),
    { cache: true },
  );
  // Con un local activo, el listado trae el precio que rige en él.
  const listPath = store
    ? path(`/stores/${store.id}/catalog/items`)
    : path('/catalog/items');
  const query = itemQuery(search);
  const entries = usePaged(listPath, JSON.stringify(query), (cursor) =>
    api.request<Page<CatalogItemRowDto>>(listPath, {
      query: { ...query, cursor },
    }),
  );

  const filtered = Object.values(search).some((value) => value !== undefined);
  const categoryNames = new Map(
    (categories.data ?? []).map((category) => [category.id, category.name]),
  );
  const setFilter = (name: keyof CatalogSearch, value: string) =>
    void navigate({
      search: (current) => ({ ...current, [name]: value || undefined }),
      replace: true,
    });

  return (
    <>
      <PageHeader
        title="Catálogo"
        actions={
          <>
            <Button asChild variant="outline">
              <Link to="/catalogo/categorias">
                <Tags aria-hidden />
                Categorías
              </Link>
            </Button>
            {canManage && <NewItemMenu locked={locked} />}
          </>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Toolbar>
          <SearchField
            label="Buscar en el catálogo"
            placeholder="Nombre, SKU o código de barras"
            value={search.q ?? ''}
            onSearch={(q) => setFilter('q', q.trim())}
          />
          <FilterMenu
            label="Tipo"
            value={search.tipo ?? ''}
            onChange={(value) => setFilter('tipo', value)}
            options={[
              { value: '', label: 'Productos y servicios' },
              { value: 'producto', label: 'Productos' },
              { value: 'servicio', label: 'Servicios' },
            ]}
          />
          <FilterMenu
            label="Categoría"
            value={search.categoria ?? ''}
            onChange={(value) => setFilter('categoria', value)}
            options={[
              { value: '', label: 'Todas las categorías' },
              ...(categories.data ?? []).map((category) => ({
                value: category.id,
                label: category.active
                  ? category.name
                  : `${category.name} (inactiva)`,
              })),
              { value: 'sin', label: 'Sin categoría' },
            ]}
          />
          <FilterMenu
            label="Estado"
            value={search.estado ?? ''}
            onChange={(value) => setFilter('estado', value)}
            options={[
              { value: '', label: 'Activos' },
              { value: 'inactivos', label: 'Inactivos' },
              { value: 'todos', label: 'Activos e inactivos' },
            ]}
          />
          <ClearFilters
            visible={filtered}
            onClear={() => void navigate({ search: {}, replace: true })}
          />
        </Toolbar>
        <PagedView
          list={entries}
          loading={<ListSkeleton media label="Cargando el catálogo…" />}
        >
          {(rows) =>
            rows.length > 0 ? (
              <ItemTable rows={rows} categoryNames={categoryNames} />
            ) : filtered ? (
              <EmptyState
                icon={SearchX}
                title="Nada coincide con la búsqueda"
                description="Prueba con otro nombre o quita algún filtro."
              />
            ) : (
              <EmptyState
                icon={Tags}
                title="Todavía no hay productos ni servicios"
                description={
                  canManage
                    ? 'Crea el primero para empezar a armar el catálogo.'
                    : 'Quien administra el negocio puede crearlos.'
                }
              />
            )
          }
        </PagedView>
      </div>
    </>
  );
}

function NewItemMenu({ locked }: { locked: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button disabled={locked}>
          <Plus aria-hidden />
          Nuevo
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem asChild>
          <Link to="/catalogo/nuevo" search={{ tipo: 'producto' }}>
            <Package aria-hidden />
            <span className="grid">
              Producto
              <span className="text-xs text-muted-foreground">
                Se vende por unidad, kilo o litro
              </span>
            </span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/catalogo/nuevo" search={{ tipo: 'servicio' }}>
            <CalendarClock aria-hidden />
            <span className="grid">
              Servicio
              <span className="text-xs text-muted-foreground">
                Toma tiempo y se reserva en la agenda
              </span>
            </span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ItemTable({
  rows,
  categoryNames,
}: {
  rows: CatalogItemRowDto[];
  categoryNames: ReadonlyMap<string, string>;
}) {
  const categoryOf = (row: CatalogItemRowDto) =>
    row.categoryId ? categoryNames.get(row.categoryId) : undefined;
  const { catalogItem } = useItemActions();
  return (
    <DataTable
      caption="Productos y servicios, en orden alfabético"
      rows={rows}
      rowKey={(row) => row.id}
      menu={{
        label: (row) => `Acciones de ${row.name}`,
        from: 'md',
        actions: (row) =>
          catalogItem(
            {
              id: row.id,
              ...(row.kind === 'product' && {
                sku: row.sku,
                barcodes: row.barcodes,
              }),
            },
            'Abrir',
          ),
      }}
      columns={[
        {
          header: 'Nombre',
          className: 'w-full @3xl:w-1/2',
          cell: (row) => (
            <div className="flex min-w-0 items-center gap-3">
              <ItemImage
                photo={row.photo}
                kind={row.kind}
                name={row.name}
                categoryId={row.categoryId}
              />
              <div className="grid min-w-0 gap-0.5">
                <Link
                  to="/catalogo/$itemId"
                  params={{ itemId: row.id }}
                  data-row-action
                  className={cn(ROW_ACTION, 'line-clamp-2 wrap-anywhere')}
                >
                  {row.name}
                </Link>
                {categoryOf(row) && (
                  <span className="line-clamp-1 text-xs wrap-anywhere text-muted-foreground @xl:hidden">
                    {categoryOf(row)}
                  </span>
                )}
                {!row.active && <StatusBadge>Inactivo</StatusBadge>}
              </div>
            </div>
          ),
        },
        {
          header: 'Categoría',
          from: 'md',
          className: 'whitespace-nowrap text-muted-foreground',
          cell: (row) => (
            <span className="block max-w-48 truncate">
              {categoryOf(row) ?? 'Sin categoría'}
            </span>
          ),
        },
        {
          header: 'Código',
          from: 'lg',
          className: 'whitespace-nowrap tabular-nums text-muted-foreground',
          cell: (row) =>
            row.kind === 'product'
              ? (row.sku ?? row.barcodes[0] ?? '')
              : `${row.durationMinutes} min`,
        },
        {
          header: 'Precio',
          numeric: true,
          className: 'whitespace-nowrap',
          cell: (row) => <RowPrice row={row} />,
        },
      ]}
    />
  );
}

function RowPrice({ row }: { row: CatalogItemRowDto }) {
  if (row.effectivePrice === null) {
    return <span className="text-muted-foreground">A cotizar</span>;
  }
  return (
    <span className="grid justify-items-end">
      <span className="font-medium">
        {formatClp(row.effectivePrice)}
        {row.kind === 'product' && row.unit !== 'unit' && (
          <span className="font-normal text-muted-foreground">
            {PER_UNIT_LABELS[row.unit]}
          </span>
        )}
      </span>
      {row.priceSource === 'store' && (
        <span className="text-xs text-muted-foreground">precio del local</span>
      )}
    </span>
  );
}
