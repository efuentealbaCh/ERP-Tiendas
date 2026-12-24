import type {
  CatalogItemRowDto,
  CatalogLookupResponse,
  CategoryDto,
  Page,
} from '@app/types';
import { formatClp } from '@app/utils';
import { Plus, ScanBarcode, Search, SearchX, Tags } from 'lucide-react';
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type FormEvent,
  type RefObject,
} from 'react';
import { ItemImage } from '@/components/catalog/item-image';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import { FilterMenu } from '@/components/shared/filters';
import { ItemMenu } from '@/components/shared/item-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useItemActions } from '@/hooks/use-item-actions';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api, ApiError } from '@/lib/api';
import { businessPath } from '@/lib/business-path';
import { readEntry, saleItem, scannedItem, type SaleItem } from '@/lib/cart';
import { PER_UNIT_LABELS } from '@/lib/catalog';
import { errorMessage } from '@/lib/form-errors';
import { closeToSearch, focusSearch } from '@/lib/focus-search';
import { formatCount } from '@/lib/trade';
import { QuantityDialog } from './quantity-dialog';

const BarcodeScanner = lazy(() =>
  import('@/components/barcode-scanner').then((module) => ({
    default: module.BarcodeScanner,
  })),
);

const TYPING_MS = 150;

/**
 * De dónde salen los productos de la cuenta: se escanean, se buscan o se tocan.
 * Lo que va por peso pregunta cuánto antes de agregarse.
 */
export function ProductPicker({
  businessId,
  catalogPath,
  input,
  inBill,
  onAdd,
}: {
  businessId: string;
  /** `/businesses/:businessId/stores/:storeId/catalog` */
  catalogPath: string;
  /** El buscador, para devolverle el foco desde afuera. */
  input: RefObject<HTMLInputElement | null>;
  /** Cuántos de cada uno hay ya en la cuenta. */
  inBill: ReadonlyMap<string, number>;
  onAdd: (item: SaleItem, quantity: number) => void;
}) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [weighing, setWeighing] = useState<SaleItem | null>(null);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQ(readEntry(text).code), TYPING_MS);
    return () => clearTimeout(timer);
  }, [text]);
  // La caja se usa con lector: el foco parte aquí.
  useEffect(() => focusSearch(input), [input]);
  // F2 vuelve al buscador desde cualquier parte de la caja.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'F2' || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [input]);

  const query = { q: q || undefined, categoryId: category || undefined };
  const items = usePaged(
    `${catalogPath}/items`,
    JSON.stringify(query),
    (cursor) =>
      api.request<Page<CatalogItemRowDto>>(`${catalogPath}/items`, {
        query: { ...query, cursor },
      }),
  );
  const categories = useResource(
    `categories|${businessId}`,
    () =>
      api.request<CategoryDto[]>(
        businessPath(businessId, '/catalog/categories'),
      ),
    { cache: true },
  );

  function added(item: SaleItem, quantity: number) {
    onAdd(item, quantity);
    setText('');
    setQ('');
    setProblem(null);
    focusSearch(input);
  }

  function add(item: SaleItem, times = 1) {
    if (item.unit === 'unit') added(item, times);
    else setWeighing(item);
  }

  function addRow(row: CatalogItemRowDto, times?: number) {
    const item = saleItem(row);
    if (item) add(item, times);
    else setProblem(`«${row.name}» está a cotizar: ponle un precio primero.`);
  }

  /** Enter o el lector: primero como código; si no lo es, como nombre. */
  async function enter(entry: string) {
    const { times, code } = readEntry(entry);
    if (code === '') return;
    setProblem(null);
    try {
      add(
        scannedItem(
          await api.request<CatalogLookupResponse>(`${catalogPath}/lookup`, {
            query: { code },
          }),
        ),
        times,
      );
      return;
    } catch (error) {
      const notACode =
        error instanceof ApiError &&
        (error.status === 404 || error.code === 'VALIDATION_FAILED');
      if (!notACode) {
        setProblem(errorMessage(error));
        return;
      }
    }
    try {
      const found = await api.request<Page<CatalogItemRowDto>>(
        `${catalogPath}/items`,
        { query: { q: code, limit: 2 } },
      );
      const [only, another] = found.items;
      if (only && !another) addRow(only, times);
      else {
        setProblem(
          only
            ? 'Hay varios que coinciden: elige uno de la lista.'
            : `No hay ningún producto con «${code}».`,
        );
      }
    } catch (error) {
      setProblem(errorMessage(error));
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void enter(text);
  };

  return (
    <section
      aria-label="Productos"
      className="grid grid-cols-[minmax(0,1fr)] gap-4"
    >
      <form
        role="search"
        method="post"
        noValidate
        onSubmit={submit}
        className="flex flex-wrap gap-2"
      >
        <div className="relative min-w-60 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-3.5 left-3.5 size-5 text-muted-foreground"
          />
          <Input
            ref={input}
            type="search"
            enterKeyHint="go"
            autoComplete="off"
            maxLength={100}
            aria-label="Buscar o escanear producto"
            aria-keyshortcuts="F2"
            aria-describedby={problem ? 'caja-problema' : undefined}
            placeholder="Escanea o busca"
            className="h-12 pr-12 pl-11 text-base md:text-base"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Escanear con la cámara"
            className="absolute top-1.5 right-1.5 text-muted-foreground"
            onClick={() => setScanning(true)}
          >
            <ScanBarcode aria-hidden />
          </Button>
        </div>
        <FilterMenu
          label="Categoría"
          className="sm:h-12"
          value={category}
          onChange={setCategory}
          options={[
            { value: '', label: 'Todas las categorías' },
            ...(categories.data ?? [])
              .filter((each) => each.active)
              .map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
      </form>
      {problem && (
        <p id="caja-problema" role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <PagedView
        list={items}
        loading={<ListSkeleton media label="Cargando los productos…" />}
      >
        {(rows) =>
          rows.length > 0 ? (
            <div className="@container">
              <ul className="-mx-2 grid grid-cols-[minmax(0,1fr)] gap-1 @lg:grid-cols-2 @lg:gap-2 @4xl:grid-cols-3">
                {rows.map((row) => (
                  <ItemTile
                    key={row.id}
                    row={row}
                    count={inBill.get(row.id) ?? 0}
                    onAdd={() => addRow(row)}
                  />
                ))}
              </ul>
            </div>
          ) : q || category ? (
            <EmptyState
              icon={SearchX}
              title="Nada coincide con la búsqueda"
              description="Prueba con otro nombre o revisa el código."
            />
          ) : (
            <EmptyState
              icon={Tags}
              title="Todavía no hay qué vender"
              description="Los productos y servicios se crean en el Catálogo."
            />
          )
        }
      </PagedView>
      {weighing && (
        <QuantityDialog
          item={weighing}
          needsAuthorization={false}
          onClose={() => setWeighing(null)}
          onSave={({ quantity }) => {
            closeToSearch(input, () => setWeighing(null));
            added(weighing, quantity);
          }}
        />
      )}
      {scanning && (
        <Suspense fallback={null}>
          <BarcodeScanner
            onClose={() => setScanning(false)}
            onRead={(code) => {
              setScanning(false);
              void enter(code);
            }}
          />
        </Suspense>
      )}
    </section>
  );
}

function ItemTile({
  row,
  count,
  onAdd,
}: {
  row: CatalogItemRowDto;
  /** Cuántos hay ya en la cuenta. */
  count: number;
  onAdd: () => void;
}) {
  const { catalogItem } = useItemActions();
  return (
    <li>
      <ItemMenu
        actions={[
          { label: 'Agregar a la cuenta', icon: Plus, onSelect: onAdd },
          ...catalogItem({
            id: row.id,
            sku: row.kind === 'product' ? row.sku : null,
          }),
        ]}
      >
        <button
          type="button"
          onClick={onAdd}
          className="focus-ring flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left hover:bg-muted active:bg-secondary data-[state=open]:bg-muted"
        >
          <ItemImage
            photo={row.photo}
            kind={row.kind}
            name=""
            categoryId={row.categoryId}
            size="md"
          />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="line-clamp-2 text-sm leading-snug wrap-anywhere">
              {row.name}
            </span>
            <span className="font-semibold tabular-nums">
              {row.effectivePrice === null ? (
                <span className="font-normal text-muted-foreground">
                  A cotizar
                </span>
              ) : (
                formatClp(row.effectivePrice)
              )}
              {row.kind === 'product' && row.unit !== 'unit' && (
                <span className="text-xs font-normal text-muted-foreground">
                  {PER_UNIT_LABELS[row.unit]}
                </span>
              )}
            </span>
          </span>
          {count > 0 && (
            <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
              {formatCount(count)}
              <span className="sr-only"> en la cuenta</span>
            </span>
          )}
        </button>
      </ItemMenu>
    </li>
  );
}
