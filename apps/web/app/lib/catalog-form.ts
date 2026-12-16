/**
 * Del formulario del catálogo a la api y de vuelta. Los campos del formulario
 * son texto; los esquemas de `validation.ts` los validan y estas funciones los
 * pasan a los cuerpos de `@app/types`.
 */
import type {
  CatalogItemDto,
  CreateProductRequest,
  CreateServiceRequest,
  ProductDto,
  ServiceDto,
  UpdateProductRequest,
  UpdateServiceRequest,
} from '@app/types';
import { parseQuantity, quantityInputValue } from '@app/utils';
import type { z } from 'zod';
import type { productFormSchema, serviceFormSchema } from './validation';

export type ProductFormValues = z.input<typeof productFormSchema>;
export type ProductFormOutput = z.output<typeof productFormSchema>;
export type ServiceFormValues = z.input<typeof serviceFormSchema>;
export type ServiceFormOutput = z.output<typeof serviceFormSchema>;

const amountText = (amount: number | null | undefined) =>
  amount === null || amount === undefined ? '' : String(amount);

export function productDefaults(item?: ProductDto): ProductFormValues {
  return {
    name: item?.name ?? '',
    categoryId: item?.categoryId ?? '',
    price: amountText(item?.price),
    taxRate: item ? (String(item.taxRate) as '19' | '0') : '19',
    sku: item?.sku ?? '',
    unit: item?.unit ?? 'unit',
    minStock: item ? quantityInputValue(item.minStock, item.unit) : '',
    cost: amountText(item?.cost),
    tracksExpiry: item?.tracksExpiry ?? false,
    barcodes: item?.barcodes ?? [],
  };
}

export function serviceDefaults(item?: ServiceDto): ServiceFormValues {
  return {
    name: item?.name ?? '',
    categoryId: item?.categoryId ?? '',
    price: amountText(item?.price),
    taxRate: item ? (String(item.taxRate) as '19' | '0') : '19',
    durationMinutes: item ? String(item.durationMinutes) : '',
    bufferBeforeMinutes: item ? String(item.bufferBeforeMinutes) : '',
    bufferAfterMinutes: item ? String(item.bufferAfterMinutes) : '',
    requiresDeposit: item?.requiresDeposit ?? false,
  };
}

/**
 * Los campos que el formulario envía. `cost` solo viaja si la persona puede
 * verlo: sin ese permiso el campo no existe y no se debe tocar.
 */
function productFields(values: ProductFormOutput, includeCost: boolean) {
  return {
    name: values.name,
    categoryId: values.categoryId || null,
    price: values.price,
    taxRate: Number(values.taxRate) as 19 | 0,
    sku: values.sku,
    unit: values.unit,
    minStock: parseQuantity(values.minStock || '0', values.unit) ?? 0,
    tracksExpiry: values.tracksExpiry,
    barcodes: values.barcodes,
    ...(includeCost ? { cost: values.cost } : {}),
  };
}

export function toCreateProduct(
  values: ProductFormOutput,
  includeCost: boolean,
): CreateProductRequest {
  return { kind: 'product', ...productFields(values, includeCost) };
}

export function toUpdateProduct(
  values: ProductFormOutput,
  includeCost: boolean,
  revision: number,
): UpdateProductRequest {
  return { ...productFields(values, includeCost), revision };
}

function serviceFields(values: ServiceFormOutput) {
  return {
    name: values.name,
    categoryId: values.categoryId || null,
    price: values.price,
    taxRate: Number(values.taxRate) as 19 | 0,
    durationMinutes: values.durationMinutes,
    bufferBeforeMinutes: values.bufferBeforeMinutes,
    bufferAfterMinutes: values.bufferAfterMinutes,
    requiresDeposit: values.requiresDeposit,
  };
}

export function toCreateService(
  values: ServiceFormOutput,
): CreateServiceRequest {
  return { kind: 'service', ...serviceFields(values) };
}

export function toUpdateService(
  values: ServiceFormOutput,
  revision: number,
): UpdateServiceRequest {
  return { ...serviceFields(values), revision };
}

/** Los productos pueden traer el costo; los servicios nunca. */
export const isProduct = (item: CatalogItemDto): item is ProductDto =>
  item.kind === 'product';
