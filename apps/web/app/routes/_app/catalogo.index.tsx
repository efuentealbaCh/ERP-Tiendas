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
import { Tags } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ItemImage } from '@/components/catalog/item-image';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState, ListSkeleton } from '@/components/shared/feedback';
import { SelectField } from '@/components/shared/form-controls';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { businessPath, useBusiness } from '@/lib/business';
import { PER_UNIT_LABELS } from '@/lib/catalog';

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

  const categories = useResource(`categories|${businessId}`, () =>
    api.request<CategoryDto[]>(path('/catalog/categories')),
  );
  // Con un local activo, el listado trae el precio que rige en él.
  const listPath = store
    ? path(`/stores/${store.id}/catalog/items`)
    : path('/catalog/items');
  const query = itemQuery(search);
  const entries = usePaged(`${listPath}|${JSON.stringify(query)}`, (cursor) =>
    api.request<Page<CatalogItemRowDto>>(listPath, {
      query: { ...query, cursor },
    }),
  );

  // Lo escrito llega a la dirección con una pausa; si la dirección cambia por
  // otro lado (el menú, «Quitar filtros»), manda ella.
  const q = search.q ?? '';
  const [typed, setTyped] = useState(q);
  const [applied, setApplied] = useState(q);
  if (q !== applied) {
    setApplied(q);
    if (q !== typed.trim()) setTyped(q);
  }
  useEffect(() => {
    const wanted = typed.trim();
    if (wanted === applied) return;
    const timer = setTimeout(
      () =>
        void navigate({
          search: (current) => ({ ...current, q: wanted || undefined }),
          replace: true,
        }),
      300,
    );
    return () => clearTimeout(timer);
  }, [typed, applied, navigate]);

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
        description={
          store
            ? `Productos y servicios, con los precios del local ${store.name}.`
            : 'Productos y servicios del negocio.'
        }
        actions={
          <>
            <Button asChild variant="outline">
              <Link to="/catalogo/categorias">
                <Tags aria-hidden />
                Categorías
              </Link>
            </Button>
            {canManage && (
              <>
                <NewItemButton tipo="producto" locked={locked}>
                  Nuevo producto
                </NewItemButton>
                <NewItemButton
                  tipo="servicio"
                  locked={locked}
                  variant="outline"
                >
                  Nuevo servicio
                </NewItemButton>
              </>
            )}
          </>
        }
      />

      <form
        method="post"
        role="search"
        aria-label="Buscar en el catálogo"
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void navigate({
            search: (current) => ({ ...current, q: typed.trim() || undefined }),
            replace: true,
          });
        }}
      >
        <label className="grid gap-1.5 text-sm font-medium">
          Buscar
          <Input
            type="search"
            name="q"
            value={typed}
            maxLength={CATALOG_QUERY_MAX}
            autoComplete="off"
            placeholder="Nombre, SKU o código de barras"
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <SelectField
            label="Tipo"
            value={search.tipo ?? ''}
            onChange={(event) => setFilter('tipo', event.target.value)}
          >
            <option value="">Todos</option>
            <option value="producto">Productos</option>
            <option value="servicio">Servicios</option>
          </SelectField>
          <SelectField
            label="Estado"
            value={search.estado ?? ''}
            onChange={(event) => setFilter('estado', event.target.value)}
          >
            <option value="">Activos</option>
            <option value="inactivos">Inactivos</option>
            <option value="todos">Todos</option>
          </SelectField>
          <div className="col-span-2 sm:col-span-1">
            <SelectField
              label="Categoría"
              value={search.categoria ?? ''}
              onChange={(event) => setFilter('categoria', event.target.value)}
            >
              <option value="">Todas</option>
              <option value="sin">Sin categoría</option>
              {(categories.data ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.active ? '' : ' (inactiva)'}
                </option>
              ))}
            </SelectField>
          </div>
        </div>
      </form>

      <CatalogResults
        entries={entries}
        filtered={filtered}
        canManage={canManage}
        categoryNames={categoryNames}
      />
    </>
  );
}

function CatalogResults({
  entries,
  filtered,
  canManage,
  categoryNames,
}: {
  entries: ReturnType<typeof usePaged<CatalogItemRowDto>>;
  filtered: boolean;
  canManage: boolean;
  categoryNames: ReadonlyMap<string, string>;
}) {
  return (
    <>
      {entries.error !== null && (
        <ErrorState
          error={entries.error}
          onRetry={() => void entries.retry()}
        />
      )}
      {entries.items === null ? (
        entries.error === null && <ListSkeleton label="Cargando el catálogo…" />
      ) : entries.items.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={Tags}
            title="Nada coincide con la búsqueda"
            description="Prueba con otro nombre o quita algún filtro."
            action={
              <Button asChild variant="outline">
                <Link to="/catalogo">Quitar filtros</Link>
              </Button>
            }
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
      ) : (
        <ul
          aria-label="Productos y servicios, en orden alfabético"
          className="grid gap-0.5 rounded-lg border bg-card p-1"
        >
          {entries.items.map((row) => (
            <li key={row.id}>
              <ItemRow row={row} categoryName={categoryNames} />
            </li>
          ))}
        </ul>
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

/** Con el negocio suspendido el botón se ve, pero no lleva a ningún lado. */
function NewItemButton({
  tipo,
  locked,
  variant,
  children,
}: {
  tipo: 'producto' | 'servicio';
  locked: boolean;
  variant?: 'outline';
  children: string;
}) {
  if (locked) {
    return (
      <Button variant={variant} disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button asChild variant={variant}>
      <Link to="/catalogo/nuevo" search={{ tipo }}>
        {children}
      </Link>
    </Button>
  );
}

function ItemRow({
  row,
  categoryName,
}: {
  row: CatalogItemRowDto;
  categoryName: ReadonlyMap<string, string>;
}) {
  const details =
    row.kind === 'product'
      ? [
          row.categoryId && categoryName.get(row.categoryId),
          row.sku && `SKU ${row.sku}`,
        ]
      : [
          'Servicio',
          `${row.durationMinutes} min`,
          row.categoryId && categoryName.get(row.categoryId),
        ];
  const unitNote =
    row.kind === 'product' && row.unit !== 'unit'
      ? PER_UNIT_LABELS[row.unit].trim()
      : null;

  return (
    <Link
      to="/catalogo/$itemId"
      params={{ itemId: row.id }}
      className="flex min-h-16 items-center gap-3 rounded-md px-2.5 py-2 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <ItemImage photo={row.photo} kind={row.kind} name={row.name} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="line-clamp-2 font-medium break-words">{row.name}</span>
        <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span className="truncate">
            {details.filter(Boolean).join(' · ') || 'Producto'}
          </span>
          {!row.active && <StatusBadge>Inactivo</StatusBadge>}
        </span>
      </span>
      <span className="grid shrink-0 justify-items-end gap-0.5 text-right">
        <span className="font-medium tabular-nums">
          {row.effectivePrice === null
            ? 'A cotizar'
            : formatClp(row.effectivePrice)}
        </span>
        {(unitNote || row.priceSource === 'store') && (
          <span className="text-xs text-muted-foreground">
            {[unitNote, row.priceSource === 'store' && 'Precio del local']
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </span>
    </Link>
  );
}
