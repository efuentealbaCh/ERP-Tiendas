import type { PaymentMethod } from '@app/types';
import { formatClp, formatQuantity } from '@app/utils';
import { Minus, Pencil, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { FormField } from '@/components/shared/form-field';
import { ItemMenu } from '@/components/shared/item-menu';
import { Notice } from '@/components/shared/notice';
import { PriceTag } from '@/components/shared/price-tag';
import { Button } from '@/components/ui/button';
import { useItemActions } from '@/hooks/use-item-actions';
import {
  availableCredit,
  cartTotals,
  cashSuggestions,
  lineTotal,
  type CartLine,
  type Sale,
} from '@/lib/cart';
import { PER_UNIT_LABELS } from '@/lib/catalog';
import { cn } from '@/lib/utils';

const METHODS = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'debit', label: 'Débito' },
  { value: 'credit', label: 'Crédito' },
  { value: 'transfer', label: 'Transferencia' },
  { value: 'on_account', label: 'Fiado' },
] as const satisfies readonly { value: PaymentMethod; label: string }[];

/** La cuenta en curso: sus líneas, el total y con qué se paga. */
export function Bill({
  sale,
  onChange,
  onQuantity,
  onEdit,
  onChooseCustomer,
  onClear,
}: {
  sale: Sale;
  onChange: (change: Partial<Sale>) => void;
  onQuantity: (line: CartLine, quantity: number) => void;
  onEdit: (line: CartLine) => void;
  onChooseCustomer: () => void;
  onClear: () => void;
}) {
  // Está en el panel y en la hoja del teléfono: cada una con su grupo.
  const group = useId();
  const { lines, method, received, customer } = sale;
  const { total, rounding, discount } = cartTotals(lines, method);

  if (lines.length === 0) {
    return (
      <div className="grid justify-items-center gap-2 px-6 py-16 text-center">
        <ShoppingCart
          aria-hidden
          className="mb-1 size-6 text-muted-foreground"
        />
        <p className="font-semibold">La cuenta está vacía</p>
        <p className="max-w-60 text-sm text-pretty text-muted-foreground">
          Escanea un código o toca un producto para empezar.
        </p>
      </div>
    );
  }
  const detail = [
    discount > 0 && `Descuento ${formatClp(discount)}`,
    rounding !== 0 && `Redondeo ${formatClp(rounding)}`,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <ul aria-label="Productos de la cuenta" className="grid gap-1">
        {lines.map((line) => (
          <BillLine
            key={line.item.id}
            line={line}
            onQuantity={(quantity) => onQuantity(line, quantity)}
            onEdit={() => onEdit(line)}
          />
        ))}
      </ul>
      <PriceTag
        size="lg"
        name="Total a pagar"
        price={formatClp(total)}
        detail={detail || undefined}
      />
      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-2 text-sm font-medium">Cómo paga</legend>
        <div className="flex flex-wrap gap-1.5">
          {METHODS.map(({ value, label }) => (
            <label
              key={value}
              className="flex min-h-10 flex-auto cursor-pointer items-center justify-center rounded-lg bg-secondary px-3 text-sm font-medium select-none hover:bg-secondary/70 has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2"
            >
              <input
                type="radio"
                name={group}
                className="sr-only"
                checked={method === value}
                onChange={() => onChange({ method: value })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {method === 'cash' && (
        <CashPayment
          total={total}
          received={received}
          onReceived={(amount) => onChange({ received: amount })}
        />
      )}
      {method === 'on_account' && (
        <CreditPayment
          total={total}
          customer={customer}
          onChoose={onChooseCustomer}
        />
      )}
      <div className="grid gap-2">
        <Button type="button" size="lg" onClick={onClear}>
          Nueva cuenta
        </Button>
        <p className="text-center text-xs text-pretty text-muted-foreground">
          Las ventas todavía no se guardan: esta caja suma y calcula el vuelto.
        </p>
      </div>
    </div>
  );
}

/** Con cuánto paga y qué vuelto le toca. */
function CashPayment({
  total,
  received,
  onReceived,
}: {
  total: number;
  received: number | null;
  onReceived: (amount: number | null) => void;
}) {
  const change = received === null ? null : received - total;
  return (
    <div className="grid gap-2">
      <FormField
        label="Paga con"
        inputMode="numeric"
        autoComplete="off"
        placeholder={formatClp(total)}
        className="text-lg tabular-nums md:text-lg"
        value={received === null ? '' : formatClp(received)}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, 9);
          onReceived(digits ? Number(digits) : null);
        }}
      />
      <div className="flex flex-wrap gap-1.5">
        {cashSuggestions(total).map((amount) => (
          <Button
            key={amount}
            type="button"
            variant="outline"
            size="sm"
            className="flex-auto tabular-nums"
            onClick={() => onReceived(amount)}
          >
            {amount === total ? 'Justo' : formatClp(amount)}
          </Button>
        ))}
      </div>
      {change !== null && (
        <p
          role="status"
          className={cn(
            'flex items-baseline justify-between pt-1 font-semibold tabular-nums',
            change < 0 && 'text-destructive',
          )}
        >
          {change < 0 ? 'Falta' : 'Vuelto'}
          <span className="text-2xl tracking-tight">
            {formatClp(Math.abs(change))}
          </span>
        </p>
      )}
    </div>
  );
}

/** A quién se le fía y si le alcanza. */
function CreditPayment({
  total,
  customer,
  onChoose,
}: {
  total: number;
  customer: Sale['customer'];
  onChoose: () => void;
}) {
  const left = customer ? availableCredit(customer) - total : 0;
  return (
    <div className="grid gap-2">
      <Button type="button" variant="outline" onClick={onChoose}>
        <span className="truncate">
          {customer ? customer.name : 'Elegir cliente'}
        </span>
      </Button>
      {customer &&
        (left < 0 ? (
          <Notice tone="warning">
            Le faltan {formatClp(-left)} de fiado disponible.
          </Notice>
        ) : (
          <p className="text-sm text-muted-foreground tabular-nums">
            Le quedan {formatClp(left)} de fiado después de esta compra.
          </p>
        ))}
    </div>
  );
}

function BillLine({
  line,
  onQuantity,
  onEdit,
}: {
  line: CartLine;
  onQuantity: (quantity: number) => void;
  onEdit: () => void;
}) {
  const { item, quantity, discount } = line;
  const counted = item.unit === 'unit';
  const { catalogItem } = useItemActions();
  return (
    <ItemMenu
      actions={[
        {
          label: counted ? 'Cambiar cantidad' : 'Cambiar peso',
          icon: Pencil,
          onSelect: onEdit,
        },
        ...catalogItem({ id: item.id }),
        {
          label: 'Quitar de la cuenta',
          icon: Trash2,
          destructive: true,
          onSelect: () => onQuantity(0),
        },
      ]}
    >
      <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-1.5">
        <button
          type="button"
          aria-label={`Cambiar ${item.name}`}
          className="focus-ring col-span-2 flex cursor-pointer items-start justify-between gap-3 rounded-md text-left text-sm font-medium hover:text-primary"
          onClick={onEdit}
        >
          <span className="line-clamp-2 wrap-anywhere">{item.name}</span>
          <span className="shrink-0 tabular-nums">
            {formatClp(lineTotal(line))}
          </span>
        </button>
        <p className="text-xs text-muted-foreground tabular-nums">
          {counted
            ? `${formatClp(item.price)} cada uno`
            : `${formatQuantity(quantity, item.unit)} a ${formatClp(item.price)}${PER_UNIT_LABELS[item.unit]}`}
          {discount > 0 && (
            <span className="block text-success">
              {formatClp(discount)} de descuento
            </span>
          )}
        </p>
        {counted ? (
          <div className="flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Quitar uno de ${item.name}`}
              onClick={() => onQuantity(quantity - 1)}
            >
              <Minus aria-hidden />
            </Button>
            <span className="min-w-7 text-center text-sm font-semibold tabular-nums">
              {quantity}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Agregar uno de ${item.name}`}
              onClick={() => onQuantity(quantity + 1)}
            >
              <Plus aria-hidden />
            </Button>
          </div>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
            Cambiar peso
          </Button>
        )}
      </li>
    </ItemMenu>
  );
}
