/**
 * Reglas del catálogo que la pantalla necesita para decidir qué ofrecer. La api
 * es la que autoriza (diseño de la fase 2, 5.2): esto solo evita botones que
 * van a fallar.
 */
import {
  MAX_BARCODES_PER_ITEM,
  type ActingMember,
  type BarcodeTakenDetails,
  type ProductUnit,
  PHOTO_CONTENT_TYPES,
  PHOTO_MAX_BYTES,
  type Role,
  type ValidationFailedDetails,
} from '@app/types';
import { can, canManageCatalog, normalizeBarcode } from '@app/utils';
import { ApiError } from './api';

export interface CatalogMember {
  /** Los roles que rigen: con un cajero activo, los del cajero. */
  roles: readonly Role[];
  /** Los de la membresía vigente (vacío: todos); con un cajero, solo el del dispositivo. */
  storeIds: readonly string[];
  cashier: Pick<ActingMember, 'storeId' | 'storeIds'> | null;
}

export interface CatalogAccess {
  /** Categorías, productos, servicios y códigos. */
  canManage: boolean;
  canViewCost: boolean;
  /** Fijar o quitar el precio propio de un local. */
  canSetStorePrice: (storeId: string) => boolean;
}

/**
 * Con un cajero activo el catálogo general se decide por los locales de **su
 * membresía** (D4): un dueño con su PIN lo cambia aunque el dispositivo sea de
 * un solo local. El precio de un local, en cambio, solo en el del dispositivo.
 */
export function catalogAccess({
  roles,
  storeIds,
  cashier,
}: CatalogMember): CatalogAccess {
  return {
    canManage: canManageCatalog({
      roles,
      storeIds: cashier ? cashier.storeIds : storeIds,
    }),
    canViewCost: can(roles, 'catalog.cost.view'),
    canSetStorePrice: (storeId) =>
      can(roles, 'catalog.store_price.manage') &&
      (cashier
        ? storeId === cashier.storeId
        : storeIds.length === 0 || storeIds.includes(storeId)),
  };
}

export const UNIT_LABELS: Record<ProductUnit, string> = {
  unit: 'Unidad',
  kg: 'Kilo',
  l: 'Litro',
};

/** Detrás del precio: «por kilo», nada si se vende por unidad. */
export const PER_UNIT_LABELS: Record<ProductUnit, string> = {
  unit: '',
  kg: ' por kg',
  l: ' por litro',
};

export interface BarcodeProblem {
  index: number;
  message: string;
  /** El producto que ya tiene el código, si es de otro. */
  itemId?: string;
}

const BARCODE_PATH = /^barcodes\.(\d+)$/;

/**
 * Los códigos que la api rechazó, por su posición en la lista: uno que ya es de
 * otro producto (`BARCODE_TAKEN`) o los de `barcodes.<índice>` de una
 * validación fallida.
 */
export function barcodeProblems(error: unknown): BarcodeProblem[] {
  if (!(error instanceof ApiError)) return [];
  if (error.code === 'BARCODE_TAKEN') {
    const details = error.details as BarcodeTakenDetails | undefined;
    if (details === undefined) return [];
    return [
      {
        index: details.index,
        message: 'Otro producto ya usa este código.',
        itemId: details.itemId,
      },
    ];
  }
  if (error.code !== 'VALIDATION_FAILED') return [];
  const details = error.details as ValidationFailedDetails | undefined;
  return (details?.fields ?? []).flatMap(({ path, message }) => {
    const index = BARCODE_PATH.exec(path)?.[1];
    return index === undefined ? [] : [{ index: Number(index), message }];
  });
}

/** El ítem que ya usa el SKU que se quiso guardar; `null` con cualquier otro error. */
export function takenBy(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== 'SKU_TAKEN') return null;
  const details = error.details as { itemId?: string } | undefined;
  return details?.itemId ?? null;
}

/**
 * Por qué una imagen elegida no se puede subir, antes de enviarla. El formato
 * real lo decide la api mirando los bytes.
 */
export function imageProblem(file: {
  type: string;
  size: number;
}): string | null {
  if (!(PHOTO_CONTENT_TYPES as readonly string[]).includes(file.type)) {
    return 'La imagen debe ser JPEG, PNG o WebP.';
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return 'La imagen pesa más de 8 MB. Elige una más liviana.';
  }
  return null;
}

export type CodeEntry =
  { ok: true; code: string } | { ok: false; message: string };

/**
 * Lee un código escrito, pegado o enviado por un lector (que teclea la ráfaga y
 * cierra con Enter, y a veces con espacios o tabulaciones). Entrega la forma
 * que se guarda o el motivo por el que no entra en la lista.
 */
export function readCodeEntry(
  raw: string,
  existing: readonly string[],
): CodeEntry {
  const text = raw.replace(/[\s\p{Cc}]/gu, '');
  if (text === '')
    return { ok: false, message: 'Escribe o escanea un código.' };
  const code = normalizeBarcode(text);
  if (!code) {
    return {
      ok: false,
      message:
        'No es un código de barras válido (EAN-8, EAN-13, UPC-A o UPC-E).',
    };
  }
  if (existing.includes(code)) {
    return { ok: false, message: 'Este código ya está en la lista.' };
  }
  if (existing.length >= MAX_BARCODES_PER_ITEM) {
    return {
      ok: false,
      message: `Usa como máximo ${MAX_BARCODES_PER_ITEM} códigos.`,
    };
  }
  return { ok: true, code };
}

/** Qué color de muestra le toca a una categoría: siempre el mismo. */
export function swatchOf(categoryId: string | null, count: number): number {
  let sum = 0;
  for (const char of categoryId ?? '') {
    sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  }
  return sum % count;
}
