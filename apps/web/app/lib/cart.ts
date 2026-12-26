/**
 * La cuenta que arma la caja. Sirve para mostrarla mientras se escribe: al
 * vender, los precios y totales los calcula la api (fase 4).
 */
import type {
  CatalogItemRowDto,
  CatalogLookupResponse,
  CustomerRowDto,
  ItemKind,
  MediaImageDto,
  PaymentMethod,
  ProductUnit,
  Uuid,
} from '@app/types';
import { UNIT_BASE_FACTOR } from '@app/types';
import { lineAmount, roundCashTotal } from '@app/utils';

export interface SaleItem {
  id: Uuid;
  name: string;
  kind: ItemKind;
  /** Un servicio se cobra por vez. */
  unit: ProductUnit;
  price: number;
  photo: MediaImageDto | null;
  categoryId: Uuid | null;
}

export interface CartLine {
  item: SaleItem;
  /** En unidad base. */
  quantity: number;
  discount: number;
}

/** `null` si está «a cotizar»: sin precio no se puede sumar. */
export function saleItem(row: CatalogItemRowDto): SaleItem | null {
  if (row.effectivePrice === null) return null;
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    unit: row.kind === 'product' ? row.unit : 'unit',
    price: row.effectivePrice,
    photo: row.photo,
    categoryId: row.categoryId,
  };
}

export const scannedItem = ({
  item,
  price,
}: CatalogLookupResponse): SaleItem => ({
  id: item.id,
  name: item.name,
  kind: item.kind,
  unit: item.unit,
  price,
  photo: item.photo,
  categoryId: item.categoryId,
});

/** Suma a la línea que ya existe, o la agrega al final. */
export function addToCart(
  lines: readonly CartLine[],
  item: SaleItem,
  quantity: number = UNIT_BASE_FACTOR[item.unit],
): CartLine[] {
  return lines.some((line) => line.item.id === item.id)
    ? lines.map((line) =>
        line.item.id === item.id
          ? { ...line, item, quantity: line.quantity + quantity }
          : line,
      )
    : [...lines, { item, quantity, discount: 0 }];
}

/** Cambia una línea; sin cantidad, la quita. */
export function changeLine(
  lines: readonly CartLine[],
  itemId: Uuid,
  change: Partial<Pick<CartLine, 'quantity' | 'discount'>>,
): CartLine[] {
  return lines
    .map((line) => (line.item.id === itemId ? { ...line, ...change } : line))
    .filter((line) => line.quantity > 0);
}

const grossOf = ({ item, quantity }: CartLine) =>
  lineAmount(item.price, quantity, item.unit);

/** El descuento nunca supera lo que vale la línea. */
export const lineTotal = (line: CartLine) =>
  Math.max(0, grossOf(line) - line.discount);

export function cartTotals(lines: readonly CartLine[], method: PaymentMethod) {
  const gross = lines.reduce((sum, line) => sum + grossOf(line), 0);
  const subtotal = lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const total = method === 'cash' ? roundCashTotal(subtotal) : subtotal;
  return {
    discount: gross - subtotal,
    rounding: total - subtotal,
    total,
  };
}

/**
 * Lee lo escrito en el buscador de la caja: `3*7801234567894` es tres veces ese
 * código.
 */
export function readEntry(text: string): { times: number; code: string } {
  const match = /^([1-9]\d{0,2})\s*[*x]\s*(.+)$/i.exec(text.trim());
  return match
    ? { times: Number(match[1]), code: match[2]! }
    : { times: 1, code: text.trim() };
}

/** Con qué billetes suele pagar: el justo y los siguientes que lo cubren. */
export function cashSuggestions(total: number): number[] {
  if (total <= 0) return [];
  const next = [1000, 5000, 10_000, 20_000].map(
    (bill) => Math.ceil(total / bill) * bill,
  );
  return [...new Set([total, ...next])].sort((a, b) => a - b).slice(0, 4);
}

/** La venta que se está armando. */
export interface Sale {
  lines: CartLine[];
  method: PaymentMethod;
  /** Con cuánto paga en efectivo; `null` si no se ha escrito. */
  received: number | null;
  customer: CustomerRowDto | null;
}

export const EMPTY_SALE: Sale = {
  lines: [],
  method: 'cash',
  received: null,
  customer: null,
};

/** Cuánto más se le puede fiar. */
export const availableCredit = ({
  creditLimit,
  balance,
}: Pick<CustomerRowDto, 'creditLimit' | 'balance'>) =>
  Math.max(0, (creditLimit ?? 0) - balance);
