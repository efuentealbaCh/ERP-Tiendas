import type { StoreDto } from '@app/types';
import { can, formatClp } from '@app/utils';
import { useRef, useState } from 'react';
import { Modal } from '@/components/shared/modal';
import { Button } from '@/components/ui/button';
import { useSale } from '@/hooks/use-sale';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { addToCart, cartTotals, changeLine, type CartLine } from '@/lib/cart';
import { closeToSearch } from '@/lib/focus-search';
import { formatCount } from '@/lib/trade';
import { Bill } from './bill';
import { CreditCustomerDialog } from './credit-customer';
import { ProductPicker } from './product-picker';
import { QuantityDialog } from './quantity-dialog';

/** La caja de un local: los productos y la cuenta. Se monta con `key` por local. */
export function Register({ store }: { store: StoreDto }) {
  const { membership } = useBusiness();
  const { businessId, roles } = membership;
  const catalogPath = businessPath(
    businessId,
    `/stores/${encodeURIComponent(store.id)}/catalog`,
  );
  const { sale, change, setLines, clear } = useSale(`caja|${catalogPath}`);
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<CartLine | null>(null);
  const [choosingCustomer, setChoosingCustomer] = useState(false);
  const [billOpen, setBillOpen] = useState(false);

  const bill = (
    <Bill
      sale={sale}
      onChange={change}
      onQuantity={({ item }, quantity) =>
        setLines((lines) => changeLine(lines, item.id, { quantity }))
      }
      onEdit={setEditing}
      onChooseCustomer={() => setChoosingCustomer(true)}
      onClear={() => {
        clear();
        closeToSearch(input, () => setBillOpen(false));
      }}
    />
  );
  // Lo que va por peso cuenta como uno.
  const inBill = new Map(
    sale.lines.map(({ item, quantity }) => [
      item.id,
      item.unit === 'unit' ? quantity : 1,
    ]),
  );
  const count = [...inBill.values()].reduce((sum, each) => sum + each, 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_24rem] xl:gap-10">
      <ProductPicker
        businessId={businessId}
        catalogPath={catalogPath}
        input={input}
        inBill={inBill}
        onAdd={(item, quantity) =>
          setLines((lines) => addToCart(lines, item, quantity))
        }
      />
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
      {editing && (
        <QuantityDialog
          item={editing.item}
          line={editing}
          needsAuthorization={!can(roles, 'pos.discount.authorize')}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            setLines((lines) => changeLine(lines, editing.item.id, next));
            closeToSearch(input, () => setEditing(null));
          }}
          onRemove={() => {
            setLines((lines) =>
              changeLine(lines, editing.item.id, { quantity: 0 }),
            );
            closeToSearch(input, () => setEditing(null));
          }}
        />
      )}
      {choosingCustomer && (
        <CreditCustomerDialog
          path={businessPath(businessId, '/customers')}
          onClose={() => setChoosingCustomer(false)}
          onChoose={(customer) => {
            change({ customer });
            closeToSearch(input, () => setChoosingCustomer(false));
          }}
        />
      )}
    </div>
  );
}
