import type { PaymentMethod } from '@app/types';
import { can, formatClp, roundCashTotal } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { Minus, Plus, ShoppingCart } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PRODUCTS } from '@/lib/demo/data';
import { useBusiness } from '@/lib/business';

export const Route = createFileRoute('/_app/caja')({ component: PosPage });

const METHODS: { key: PaymentMethod; label: string }[] = [
  { key: 'cash', label: 'Efectivo' },
  { key: 'debit', label: 'Débito' },
  { key: 'credit', label: 'Crédito' },
  { key: 'transfer', label: 'Transferencia' },
  { key: 'on_account', label: 'Fiado' },
];

interface Line {
  id: string;
  quantity: number;
  discount: number;
}

/*
 * Plantilla de caja. Los totales se calculan aquí solo para mostrar el diseño:
 * en la fase 4 el servidor calcula todos los precios y totales.
 */
function PosPage() {
  const { roles } = useBusiness().membership;
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [message, setMessage] = useState('');

  const matches = PRODUCTS.filter((product) =>
    product.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const cart = lines.map((line) => {
    const product = PRODUCTS.find((p) => p.id === line.id)!;
    const gross = product.price * line.quantity;
    const discount = Math.min(line.discount, gross);
    return { ...line, product, discount, total: gross - discount };
  });
  const subtotal = cart.reduce((sum, line) => sum + line.total, 0);
  const total = method === 'cash' ? roundCashTotal(subtotal) : subtotal;
  const hasDiscount = cart.some((line) => line.discount > 0);

  const focusSearch = () => searchRef.current?.focus();

  function add(id: string) {
    setMessage('');
    setLines((current) =>
      current.some((line) => line.id === id)
        ? current.map((line) =>
            line.id === id ? { ...line, quantity: line.quantity + 1 } : line,
          )
        : [...current, { id, quantity: 1, discount: 0 }],
    );
    setQuery('');
    focusSearch();
  }

  function update(id: string, change: Partial<Line>) {
    setLines((current) =>
      current
        .map((line) => (line.id === id ? { ...line, ...change } : line))
        .filter((line) => line.quantity > 0),
    );
  }

  // Un lector de código de barras escribe y presiona Enter.
  function submitSearch(event: FormEvent) {
    event.preventDefault();
    const [first] = matches;
    if (query.trim() && first) add(first.id);
  }

  return (
    <>
      <PageHeader title="Caja" description="Caja 1 · turno de ejemplo" />
      <div className="grid items-start gap-4 md:grid-cols-[1fr_22rem]">
        <section aria-label="Productos" className="grid gap-3">
          <form onSubmit={submitSearch}>
            <Input
              ref={searchRef}
              autoFocus
              className="h-11 bg-card"
              aria-label="Buscar o escanear producto"
              placeholder="Buscar o escanear producto"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </form>
          {matches.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No hay productos con ese nombre.
            </p>
          )}
          <ul className="grid grid-cols-2 gap-2 xl:grid-cols-3">
            {matches.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => add(product.id)}
                  className="grid h-full w-full content-between gap-2 rounded-lg border bg-card p-3 text-left hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <span className="text-sm font-medium">{product.name}</span>
                  <span className="font-semibold tabular-nums">
                    {formatClp(product.price)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <Card className="py-4">
          <CardContent className="grid gap-4 px-4">
            <h2 className="font-semibold">Venta actual</h2>
            {cart.length === 0 ? (
              <EmptyState
                icon={ShoppingCart}
                title="Sin productos"
                description="Escanea o toca un producto para empezar."
              />
            ) : (
              <ul className="grid gap-3">
                {cart.map((line) => (
                  <li key={line.id} className="grid gap-2 border-b pb-3">
                    <div className="flex justify-between gap-2 text-sm">
                      <span>{line.product.name}</span>
                      <span className="font-medium tabular-nums">
                        {formatClp(line.total)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={`Quitar uno de ${line.product.name}`}
                        onClick={() =>
                          update(line.id, { quantity: line.quantity - 1 })
                        }
                      >
                        <Minus aria-hidden />
                      </Button>
                      <span className="w-6 text-center tabular-nums">
                        {line.quantity}
                      </span>
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={`Agregar uno de ${line.product.name}`}
                        onClick={() =>
                          update(line.id, { quantity: line.quantity + 1 })
                        }
                      >
                        <Plus aria-hidden />
                      </Button>
                      <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                        Descuento $
                        <Input
                          inputMode="numeric"
                          className="w-20 text-right"
                          value={line.discount || ''}
                          onChange={(event) =>
                            update(line.id, {
                              discount: Number(
                                event.target.value
                                  .replace(/\D/g, '')
                                  .slice(0, 9),
                              ),
                            })
                          }
                        />
                      </label>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {hasDiscount && !can(roles, 'pos.discount.authorize') && (
              <p className="rounded-md bg-warning-surface p-3 text-sm text-warning">
                Este descuento necesita el PIN de un dueño o administrador.
              </p>
            )}

            <fieldset className="grid grid-cols-3 gap-2">
              <legend className="mb-2 text-sm font-medium">
                Medio de pago
              </legend>
              {METHODS.map(({ key, label }) => (
                <Button
                  key={key}
                  variant={method === key ? 'default' : 'outline'}
                  aria-pressed={method === key}
                  onClick={() => setMethod(key)}
                >
                  {label}
                </Button>
              ))}
            </fieldset>

            {method === 'on_account' && (
              <p className="text-sm text-muted-foreground">
                El fiado exige elegir un cliente con crédito disponible.
              </p>
            )}

            <dl className="grid gap-1 text-sm">
              {total !== subtotal && (
                <div className="flex justify-between text-muted-foreground">
                  <dt>Redondeo en efectivo</dt>
                  <dd className="tabular-nums">
                    {formatClp(total - subtotal)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between text-xl font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatClp(total)}</dd>
              </div>
            </dl>

            <Button
              size="lg"
              disabled={cart.length === 0}
              onClick={() => {
                setLines([]);
                setMessage('Plantilla: la venta no se registra.');
                focusSearch();
              }}
            >
              Cobrar
            </Button>
            <p
              role="status"
              className="text-center text-sm text-muted-foreground"
            >
              {message}
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
