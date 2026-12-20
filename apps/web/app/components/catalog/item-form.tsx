/**
 * Formularios de alta y edición de productos y servicios. Sin `item` crean; con
 * `item` editan la versión guardada sobre la que se abrieron (`revision`).
 */
import type {
  CatalogItemDto,
  CatalogItemRowDto,
  CategoryDto,
  ItemKind,
  Page,
  ProductDto,
  ProductUnit,
  ServiceDto,
  TaxRate,
} from '@app/types';
import { cleanLine, formatClp, isNameTaken, splitTax } from '@app/utils';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { BarcodeField } from '@/components/catalog/barcode-field';
import { Checkbox, SelectField } from '@/components/shared/form-controls';
import { FormField } from '@/components/shared/form-field';
import { Notice } from '@/components/shared/notice';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { businessPath, useBusiness } from '@/lib/business';
import {
  barcodeProblems,
  readCodeEntry,
  takenBy,
  UNIT_LABELS,
  type BarcodeProblem,
} from '@/lib/catalog';
import {
  productDefaults,
  serviceDefaults,
  toCreateProduct,
  toCreateService,
  toUpdateProduct,
  toUpdateService,
} from '@/lib/catalog-form';
import {
  parseAmount,
  productFormSchema,
  serviceFormSchema,
} from '@/lib/validation';

interface FormProps<Item> {
  /** La versión guardada que se edita. Sin ella, el formulario crea. */
  item?: Item;
  categories: readonly CategoryDto[];
  onSaved: (saved: CatalogItemDto) => void;
  /** Trae la versión guardada y descarta lo escrito (tras un conflicto). */
  onReload?: () => Promise<void>;
}

/** Cómo terminó el último envío, fuera de los errores de cada campo. */
type Outcome =
  | { kind: 'saved' }
  | { kind: 'conflict' }
  | { kind: 'failed'; message: string; itemId?: string }
  | null;

function outcomeOf(error: unknown, message: string | null): Outcome {
  if (error instanceof ApiError && error.code === 'ITEM_CHANGED') {
    return { kind: 'conflict' };
  }
  return message === null ? null : { kind: 'failed', message };
}

const GRID = 'grid items-start gap-4 sm:grid-cols-2';
const WIDE = 'sm:col-span-2';

/**
 * Avisa antes de enviar que el nombre ya se usa en esa categoría. Es solo una
 * ayuda: si la consulta falla no dice nada, y quien decide es la api.
 */
function useNameWarning(
  kind: ItemKind,
  name: string,
  categoryId: string,
  ownId: string | undefined,
): string | null {
  const { membership } = useBusiness();
  const { businessId } = membership;
  const clean = cleanLine(name);
  const key = `${kind}|${categoryId}|${clean}`;
  const [found, setFound] = useState<string | null>(null);

  useEffect(() => {
    if (clean === '') return;
    let current = true;
    const timer = setTimeout(() => {
      api
        .request<Page<CatalogItemRowDto>>(
          businessPath(businessId, '/catalog/items'),
          {
            query: {
              q: clean.slice(0, 100),
              kind,
              categoryId: categoryId || 'none',
              active: 'all',
              limit: 100,
            },
          },
        )
        .then((page) => {
          if (!current) return;
          setFound(isNameTaken(clean, page.items, ownId) ? key : null);
        })
        .catch(() => undefined);
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [businessId, kind, categoryId, clean, ownId, key]);

  if (found !== key) return null;
  return `Ya hay un ${kind === 'product' ? 'producto' : 'servicio'} con este nombre ${
    categoryId ? 'en esta categoría' : 'sin categoría'
  }.`;
}

function Warning({ children }: { children: string | null }) {
  return (
    <p role="status" className="text-sm text-warning empty:hidden">
      {children}
    </p>
  );
}

function CategorySelect({
  categories,
  current,
  error,
  ...props
}: {
  categories: readonly CategoryDto[];
  /** La que ya tiene el ítem: se ofrece aunque esté inactiva. */
  current: string | null | undefined;
  error?: string;
} & React.ComponentProps<'select'>) {
  return (
    <SelectField label="Categoría" error={error} {...props}>
      <option value="">Sin categoría</option>
      {categories
        .filter((category) => category.active || category.id === current)
        .map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
            {category.active ? '' : ' (inactiva)'}
          </option>
        ))}
    </SelectField>
  );
}

function TaxSelect(props: React.ComponentProps<'select'> & { error?: string }) {
  return (
    <SelectField label="IVA" {...props}>
      <option value="19">19 %</option>
      <option value="0">Exento</option>
    </SelectField>
  );
}

/** Neto e IVA del precio que se está escribiendo, de referencia. */
function TaxHint({ price, taxRate }: { price: string; taxRate: string }) {
  const amount = parseAmount(price);
  if (amount === null || taxRate !== '19') return null;
  const { net, tax } = splitTax(amount, Number(taxRate) as TaxRate);
  return (
    <p className="text-xs text-muted-foreground">
      Neto {formatClp(net)} · IVA {formatClp(tax)}
    </p>
  );
}

function FormFooter({
  outcome,
  pending,
  editing,
  noun,
  onReload,
}: {
  outcome: Outcome;
  pending: boolean;
  editing: boolean;
  noun: 'producto' | 'servicio';
  onReload?: () => Promise<void>;
}) {
  const { locked } = useCatalogAccess();
  const [reloading, setReloading] = useState(false);
  const conflict = outcome?.kind === 'conflict';

  return (
    <>
      {conflict && (
        <Notice tone="warning" className="grid justify-items-start gap-3">
          <p>
            <strong>Alguien cambió este {noun} mientras lo editabas.</strong> Lo
            que escribiste sigue aquí. Para poder guardar, recarga: verás la
            versión actual y se descartará lo que escribiste.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-foreground"
            disabled={reloading}
            onClick={() => {
              setReloading(true);
              void onReload?.().finally(() => setReloading(false));
            }}
          >
            {reloading ? 'Recargando…' : 'Recargar'}
          </Button>
        </Notice>
      )}
      {outcome?.kind === 'failed' && (
        <Notice tone="error">
          {outcome.message}{' '}
          {outcome.itemId && (
            <Link
              to="/catalogo/$itemId"
              params={{ itemId: outcome.itemId }}
              target="_blank"
              className="font-medium underline underline-offset-4"
            >
              Ver ese producto
            </Link>
          )}
        </Notice>
      )}
      {outcome?.kind === 'saved' && (
        <Notice tone="success">Guardamos los cambios.</Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <SubmitButton
          pending={pending}
          pendingLabel="Guardando…"
          disabled={locked || conflict}
        >
          {editing ? 'Guardar cambios' : `Crear ${noun}`}
        </SubmitButton>
        {!editing && (
          <Button asChild variant="outline">
            <Link to="/catalogo">Cancelar</Link>
          </Button>
        )}
      </div>
    </>
  );
}

function Fields({ children }: { children: ReactNode }) {
  const { locked } = useCatalogAccess();
  return (
    <fieldset disabled={locked} className={`${GRID} min-w-0`}>
      {children}
    </fieldset>
  );
}

const PRICE_LABELS: Record<ProductUnit, string> = {
  unit: 'Precio con IVA',
  kg: 'Precio por kilo, con IVA',
  l: 'Precio por litro, con IVA',
};

const MIN_STOCK_LABELS: Record<ProductUnit, string> = {
  unit: 'Stock mínimo, en unidades (opcional)',
  kg: 'Stock mínimo, en kilos (opcional)',
  l: 'Stock mínimo, en litros (opcional)',
};

export function ProductForm({
  item,
  categories,
  onSaved,
  onReload,
}: FormProps<ProductDto>) {
  const { membership } = useBusiness();
  const { canViewCost } = useCatalogAccess();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [draft, setDraft] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [problems, setProblems] = useState<BarcodeProblem[]>([]);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(productFormSchema),
    defaultValues: productDefaults(item),
  });
  const [name, categoryId, price, taxRate, unit, barcodes] = useWatch({
    control,
    name: ['name', 'categoryId', 'price', 'taxRate', 'unit', 'barcodes'],
  });
  const nameWarning = useNameWarning('product', name, categoryId, item?.id);

  const submit = handleSubmit(async (values) => {
    setOutcome(null);
    setProblems([]);
    let codes = values.barcodes;
    // Un código escrito y sin agregar también se guarda.
    if (draft.trim() !== '') {
      const entry = readCodeEntry(draft, codes);
      if (!entry.ok) return setCodeError(entry.message);
      codes = [...codes, entry.code];
      setValue('barcodes', codes);
      setDraft('');
    }
    const output = { ...values, barcodes: codes };
    const path = businessPath(membership.businessId, '/catalog/items');
    try {
      const saved = await api.request<CatalogItemDto>(
        item ? `${path}/${item.id}` : path,
        item
          ? {
              method: 'PATCH',
              body: toUpdateProduct(output, canViewCost, item.revision),
            }
          : { method: 'POST', body: toCreateProduct(output, canViewCost) },
      );
      if (item && saved.kind === 'product') {
        reset(productDefaults(saved));
        setOutcome({ kind: 'saved' });
      }
      onSaved(saved);
    } catch (error) {
      const found = barcodeProblems(error);
      if (found.length > 0) return setProblems(found);
      const message = applyFormErrors(setError, error, [
        'name',
        'categoryId',
        'price',
        'taxRate',
        'sku',
        'unit',
        'minStock',
        'cost',
      ]);
      const owner = takenBy(error);
      setOutcome(
        owner && error instanceof ApiError
          ? { kind: 'failed', message: error.message, itemId: owner }
          : outcomeOf(error, message),
      );
    }
  });

  return (
    <form noValidate method="post" className="grid gap-6" onSubmit={submit}>
      <Fields>
        <div className={`grid gap-1.5 ${WIDE}`}>
          <FormField
            label="Nombre"
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <Warning>{nameWarning}</Warning>
        </div>
        <CategorySelect
          categories={categories}
          current={item?.categoryId}
          error={errors.categoryId?.message}
          {...register('categoryId')}
        />
        <SelectField
          label="Se vende por"
          error={errors.unit?.message}
          {...register('unit')}
        >
          {Object.entries(UNIT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <div className="grid gap-1.5">
          <FormField
            label={PRICE_LABELS[unit]}
            inputMode="numeric"
            autoComplete="off"
            placeholder="1.990"
            error={errors.price?.message}
            {...register('price')}
          />
          <TaxHint price={price} taxRate={taxRate} />
        </div>
        <TaxSelect error={errors.taxRate?.message} {...register('taxRate')} />
        {canViewCost && (
          <FormField
            label="Costo neto (opcional)"
            inputMode="numeric"
            autoComplete="off"
            error={errors.cost?.message}
            {...register('cost')}
          />
        )}
        <FormField
          label={MIN_STOCK_LABELS[unit]}
          inputMode="decimal"
          autoComplete="off"
          error={errors.minStock?.message}
          {...register('minStock')}
        />
        <FormField
          label="SKU o código interno (opcional)"
          autoComplete="off"
          autoCapitalize="characters"
          error={errors.sku?.message}
          {...register('sku')}
        />
        <div className={WIDE}>
          <Checkbox
            label="Tiene fecha de vencimiento"
            {...register('tracksExpiry')}
          />
        </div>
        <div className={WIDE}>
          <BarcodeField
            codes={barcodes}
            onChange={(codes) => {
              setValue('barcodes', codes, { shouldDirty: true });
              setProblems([]);
            }}
            draft={draft}
            onDraftChange={setDraft}
            error={codeError}
            onError={setCodeError}
            problems={problems}
          />
        </div>
      </Fields>
      <FormFooter
        outcome={outcome}
        pending={isSubmitting}
        editing={item !== undefined}
        noun="producto"
        onReload={onReload}
      />
    </form>
  );
}

export function ServiceForm({
  item,
  categories,
  onSaved,
  onReload,
}: FormProps<ServiceDto>) {
  const { membership } = useBusiness();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(serviceFormSchema),
    defaultValues: serviceDefaults(item),
  });
  const [name, categoryId, price, taxRate] = useWatch({
    control,
    name: ['name', 'categoryId', 'price', 'taxRate'],
  });
  const nameWarning = useNameWarning('service', name, categoryId, item?.id);

  const submit = handleSubmit(async (values) => {
    setOutcome(null);
    const path = businessPath(membership.businessId, '/catalog/items');
    try {
      const saved = await api.request<CatalogItemDto>(
        item ? `${path}/${item.id}` : path,
        item
          ? { method: 'PATCH', body: toUpdateService(values, item.revision) }
          : { method: 'POST', body: toCreateService(values) },
      );
      if (item && saved.kind === 'service') {
        reset(serviceDefaults(saved));
        setOutcome({ kind: 'saved' });
      }
      onSaved(saved);
    } catch (error) {
      setOutcome(
        outcomeOf(
          error,
          applyFormErrors(setError, error, [
            'name',
            'categoryId',
            'price',
            'taxRate',
            'durationMinutes',
            'bufferBeforeMinutes',
            'bufferAfterMinutes',
          ]),
        ),
      );
    }
  });

  return (
    <form noValidate method="post" className="grid gap-6" onSubmit={submit}>
      <Fields>
        <div className={`grid gap-1.5 ${WIDE}`}>
          <FormField
            label="Nombre"
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <Warning>{nameWarning}</Warning>
        </div>
        <CategorySelect
          categories={categories}
          current={item?.categoryId}
          error={errors.categoryId?.message}
          {...register('categoryId')}
        />
        <FormField
          label="Duración, en minutos"
          inputMode="numeric"
          autoComplete="off"
          placeholder="45"
          error={errors.durationMinutes?.message}
          {...register('durationMinutes')}
        />
        <div className="grid gap-1.5">
          <FormField
            label="Precio con IVA"
            inputMode="numeric"
            autoComplete="off"
            placeholder="A cotizar"
            error={errors.price?.message}
            {...register('price')}
          />
          {price.trim() === '' ? (
            <p className="text-xs text-muted-foreground">
              Déjalo vacío si el precio se cotiza con cada cliente.
            </p>
          ) : (
            <TaxHint price={price} taxRate={taxRate} />
          )}
        </div>
        <TaxSelect error={errors.taxRate?.message} {...register('taxRate')} />
        <FormField
          label="Preparación antes, en minutos (opcional)"
          inputMode="numeric"
          autoComplete="off"
          error={errors.bufferBeforeMinutes?.message}
          {...register('bufferBeforeMinutes')}
        />
        <FormField
          label="Preparación después, en minutos (opcional)"
          inputMode="numeric"
          autoComplete="off"
          error={errors.bufferAfterMinutes?.message}
          {...register('bufferAfterMinutes')}
        />
        <div className={WIDE}>
          <Checkbox
            label="Pide una seña para reservar"
            {...register('requiresDeposit')}
          />
        </div>
      </Fields>
      <FormFooter
        outcome={outcome}
        pending={isSubmitting}
        editing={item !== undefined}
        noun="servicio"
        onReload={onReload}
      />
    </form>
  );
}
