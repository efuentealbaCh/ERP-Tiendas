import type {
  CatalogItemRowDto,
  CatalogLookupResponse,
  CategoryDto,
  IsoDate,
  Page,
  StoreDto,
} from '@app/types';
import { can, formatClp } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { ScanBarcode, Search, SearchX, Store, Tags } from 'lucide-react';
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { ItemImage } from '@/components/catalog/item-image';
import { Bill, EMPTY_SALE, type Sale } from '@/components/pos/bill';
import { CreditCustomerDialog } from '@/components/pos/credit-customer';
import { QuantityDialog } from '@/components/pos/quantity-dialog';
import { SalesOfDay } from '@/components/pos/sales-of-day';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import { FilterMenu, Segmented } from '@/components/shared/filters';
import { Modal } from '@/components/shared/modal';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api, ApiError } from '@/lib/api';
import { businessPath, useBusiness } from '@/lib/business';
import { readCache, writeCache } from '@/lib/cache';
import {
  addToCart,
  cartTotals,
  changeLine,
  readEntry,
  saleItem,
  scannedItem,
  type CartLine,
  type SaleItem,
} from '@/lib/cart';
import { PER_UNIT_LABELS } from '@/lib/catalog';
import { parseDay, todayIn } from '@/lib/dates';
import { errorMessage } from '@/lib/form-errors';
import { formatCount } from '@/lib/trade';

const BarcodeScanner = lazy(() =>
  import('@/components/barcode-scanner').then((module) => ({
    default: module.BarcodeScanner,
  })),
);

interface SearchParams {
  ver?: 'ventas';
  dia?: IsoDate;
}

export const Route = createFileRoute('/_app/caja')({
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    ver: search.ver === 'ventas' ? 'ventas' : undefined,
    dia: parseDay(search.dia),
  }),
  component: PosPage,
});

function PosPage() {
  const { store, membership } = useBusiness();
  const { ver, dia } = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!store) {
    return (
      <>
        <PageHeader title="Caja" />
        <EmptyState
          icon={Store}
          title="No hay un local activo"
          description="Se vende en un local. El dueño puede activar uno en Ajustes."
        />
      </>
    );
  }
  const today = todayIn(store.timezone);
  return (
    <>
      <PageHeader
        title="Caja"
        actions={
          <Segmented
            label="Qué ver"
            name="ver-caja"
            value={ver ?? 'vender'}
            onChange={(value) =>
              void navigate({
                search: value === 'ventas' ? { ver: 'ventas' } : {},
                replace: true,
              })
            }
            options={[
              { value: 'vender', label: 'Vender' },
              { value: 'ventas', label: 'Ventas del día' },
            ]}
          />
        }
      />
      {ver === 'ventas' ? (
        <SalesOfDay
          key={store.id}
          path={businessPath(
            membership.businessId,
            `/stores/${encodeURIComponent(store.id)}/sales`,
          )}
          // Un día que aún no llega no tiene ventas que mostrar.
          day={dia && dia < today ? dia : today}
          today={today}
          timeZone={store.timezone}
          onDay={(day) =>
            void navigate({
              search: { ver: 'ventas', dia: day === today ? undefined : day },
              replace: true,
            })
          }
        />
      ) : (
        <Register key={store.id} store={store} />
      )}
    </>
  );
}

type Dialog =
  | { kind: 'weigh'; item: SaleItem }
  | { kind: 'line'; line: CartLine }
  | { kind: 'customer' }
  | { kind: 'camera' };

const TYPING_MS = 150;

function Register({ store }: { store: StoreDto }) {
  const { membership } = useBusiness();
  const { businessId, roles } = membership;
  const catalogPath = businessPath(
    businessId,
    `/stores/${encodeURIComponent(store.id)}/catalog`,
  );
  // La cuenta a medias sobrevive a mirar otra pantalla, no a cerrar sesión.
  const saleKey = `caja|${catalogPath}`;
  const [sale, setSale] = useState<Sale>(
    () => readCache<Sale>(saleKey) ?? EMPTY_SALE,
  );
  useEffect(() => writeCache(saleKey, sale), [saleKey, sale]);

  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [billOpen, setBillOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQ(readEntry(text).code), TYPING_MS);
    return () => clearTimeout(timer);
  }, [text]);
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
  }, []);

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

  const change = (next: Partial<Sale>) =>
    setSale((current) => ({ ...current, ...next }));
  // Si cambia la cuenta, lo recibido ya no corresponde.
  const setLines = (update: (lines: CartLine[]) => CartLine[]) =>
    setSale((current) => ({
      ...current,
      lines: update(current.lines),
      received: null,
    }));

  function resetSearch() {
    setText('');
    setQ('');
    setProblem(null);
    // En una pantalla táctil abriría el teclado con cada producto.
    if (window.matchMedia('(pointer: fine)').matches) input.current?.focus();
  }

  function add(item: SaleItem, times = 1) {
    if (item.unit !== 'unit') {
      setDialog({ kind: 'weigh', item });
      return;
    }
    setLines((lines) => addToCart(lines, item, times));
    resetSearch();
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
  const closeDialog = () => setDialog(null);
  const bill = (
    <Bill
      sale={sale}
      onChange={change}
      onQuantity={({ item }, quantity) =>
        setLines((lines) => changeLine(lines, item.id, { quantity }))
      }
      onEdit={(line) => setDialog({ kind: 'line', line })}
      onChooseCustomer={() => setDialog({ kind: 'customer' })}
      onClear={() => {
        setSale(EMPTY_SALE);
        setBillOpen(false);
        resetSearch();
      }}
    />
  );
  const inBill = new Map(
    sale.lines.map(({ item, quantity }) => [
      item.id,
      item.unit === 'unit' ? quantity : 1,
    ]),
  );
  const count = [...inBill.values()].reduce((sum, each) => sum + each, 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_24rem] xl:gap-10">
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
              // La caja se usa con lector: el foco parte aquí.
              autoFocus={window.matchMedia('(pointer: fine)').matches}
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
              onClick={() => setDialog({ kind: 'camera' })}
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
          <p
            id="caja-problema"
            role="alert"
            className="text-sm text-destructive"
          >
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
      </section>
      <aside
        aria-label="Cuenta actual"
        className="sticky top-6 hidden max-h-[calc(100dvh-3rem)] overflow-y-auto rounded-2xl bg-muted p-5 lg:block"
      >
        {bill}
      </aside>

      {sale.lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 p-3 lg:hidden">
          <Button
            type="button"
            size="lg"
            className="w-full justify-between shadow-popover"
            onClick={() => setBillOpen(true)}
          >
            Ver la cuenta ({formatCount(count)})
            <span className="tabular-nums">
              {formatClp(cartTotals(sale.lines, sale.method).total)}
            </span>
          </Button>
        </div>
      )}
      {billOpen && (
        <Modal place="side" title="Cuenta" onClose={() => setBillOpen(false)}>
          {bill}
        </Modal>
      )}
      {dialog?.kind === 'weigh' && (
        <QuantityDialog
          item={dialog.item}
          needsAuthorization={false}
          onClose={closeDialog}
          onSave={({ quantity }) => {
            setLines((lines) => addToCart(lines, dialog.item, quantity));
            closeDialog();
            resetSearch();
          }}
        />
      )}
      {dialog?.kind === 'line' && (
        <QuantityDialog
          item={dialog.line.item}
          line={dialog.line}
          needsAuthorization={!can(roles, 'pos.discount.authorize')}
          onClose={closeDialog}
          onSave={(next) => {
            setLines((lines) => changeLine(lines, dialog.line.item.id, next));
            closeDialog();
          }}
          onRemove={() => {
            setLines((lines) =>
              changeLine(lines, dialog.line.item.id, { quantity: 0 }),
            );
            closeDialog();
          }}
        />
      )}
      {dialog?.kind === 'customer' && (
        <CreditCustomerDialog
          path={businessPath(businessId, '/customers')}
          onClose={closeDialog}
          onChoose={(customer) => {
            change({ customer });
            closeDialog();
          }}
        />
      )}
      {dialog?.kind === 'camera' && (
        <Suspense fallback={null}>
          <BarcodeScanner
            onClose={closeDialog}
            onRead={(code) => {
              closeDialog();
              void enter(code);
            }}
          />
        </Suspense>
      )}
    </div>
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
  return (
    <li>
      <button
        type="button"
        onClick={onAdd}
        className="focus-ring flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left hover:bg-muted active:bg-secondary"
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
    </li>
  );
}
