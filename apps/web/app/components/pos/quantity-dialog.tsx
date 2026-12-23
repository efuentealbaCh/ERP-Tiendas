import {
  formatClp,
  lineAmount,
  parseQuantity,
  quantityInputValue,
} from '@app/utils';
import { useState, type FormEvent } from 'react';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import type { CartLine, SaleItem } from '@/lib/cart';
import { PER_UNIT_LABELS } from '@/lib/catalog';

const LABELS = { unit: 'Cantidad', kg: 'Peso, en kilos', l: 'Litros' };
const PLACEHOLDERS = { unit: '1', kg: '0,350', l: '1,5' };

const digits = (text: string) => Number(text.replace(/\D/g, '').slice(0, 9));

/** Pide el peso de algo que no se cuenta, o corrige una línea de la cuenta. */
export function QuantityDialog({
  item,
  line,
  needsAuthorization,
  onSave,
  onRemove,
  onClose,
}: {
  item: SaleItem;
  /** La línea que se corrige; sin ella, se agrega. */
  line?: CartLine;
  /** Quien vende no puede autorizar descuentos. */
  needsAuthorization: boolean;
  onSave: (change: Pick<CartLine, 'quantity' | 'discount'>) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(() =>
    line ? quantityInputValue(line.quantity, item.unit) : '',
  );
  const [discount, setDiscount] = useState(line?.discount ?? 0);
  const [error, setError] = useState<string>();
  const quantity = parseQuantity(text, item.unit);
  const amount =
    quantity === null ? null : lineAmount(item.price, quantity, item.unit);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (quantity === null || quantity === 0) {
      setError(
        item.unit === 'unit'
          ? 'Escribe un número entero, por ejemplo 2.'
          : 'Escribe la cantidad con coma, por ejemplo 0,350.',
      );
      return;
    }
    onSave({ quantity, discount: Math.min(discount, amount ?? 0) });
  }

  return (
    <Modal
      title={item.name}
      description={`${formatClp(item.price)}${PER_UNIT_LABELS[item.unit]}`}
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-5" onSubmit={submit}>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <FormField
            label={LABELS[item.unit]}
            data-autofocus
            inputMode={item.unit === 'unit' ? 'numeric' : 'decimal'}
            autoComplete="off"
            placeholder={PLACEHOLDERS[item.unit]}
            className="text-lg tabular-nums md:text-lg"
            value={text}
            error={error}
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              setText(event.target.value.replace('.', ','));
              setError(undefined);
            }}
          />
          {line && (
            <FormField
              label="Descuento, en pesos"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              className="text-lg tabular-nums md:text-lg"
              value={discount || ''}
              onChange={(event) => setDiscount(digits(event.target.value))}
            />
          )}
        </div>
        {amount !== null && discount > amount && (
          <Notice tone="warning">
            El descuento supera lo que vale la línea: queda en{' '}
            {formatClp(amount)}.
          </Notice>
        )}
        {discount > 0 && needsAuthorization && (
          <Notice tone="warning">
            Un descuento necesita el PIN de un dueño o administrador.
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {onRemove && (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={onRemove}
            >
              Quitar
            </Button>
          )}
          <p className="ml-auto text-lg font-semibold tabular-nums">
            {amount !== null && formatClp(Math.max(0, amount - discount))}
          </p>
          <Button type="submit">{line ? 'Guardar' : 'Agregar'}</Button>
        </div>
      </form>
    </Modal>
  );
}
