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
import { PriceTag } from '@/components/shared/price-tag';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import {
  barcodeProblems,
  PER_UNIT_LABELS,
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
import { toast } from '@/lib/toast';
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
  /** Va junto al fleje, por ejemplo la foto. */
  aside?: ReactNode;
}

/** Cómo terminó el último envío, fuera de los errores de cada campo. */
type Outcome =
  | { kind: 'conflict' }
  | { kind: 'failed'; message: string; itemId?: string }
  | null;

function outcomeOf(error: unknown, message: string | null): Outcome {
  if (error instanceof ApiError && error.code === 'ITEM_CHANGED') {
    return { kind: 'conflict' };
  }
  return message === null ? null : { kind: 'failed', message };
}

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

/** Neto e IVA del precio que se está escribiendo, y lo que deja sobre el costo. */
function PriceHint({
  price,
  taxRate,
  cost = '',
}: {
  price: string;
  taxRate: string;
  cost?: string;
}) {
  const amount = parseAmount(price);
  if (amount === null) return null;
  const { net, tax } = splitTax(amount, Number(taxRate) as TaxRate);
  const paid = parseAmount(cost);
  return (
    <p className="text-xs text-muted-foreground tabular-nums">
      {tax > 0 && `Neto ${formatClp(net)} e IVA ${formatClp(tax)}. `}
      {paid !== null && net > 0 && (
        <span className={paid > net ? 'text-destructive' : undefined}>
          {paid > net
            ? 'Se vende bajo el costo.'
            : `Deja un margen de ${Math.round(((net - paid) / net) * 100)} %.`}
        </span>
      )}
    </p>
  );
}

/** El fleje tal como quedaría en la góndola con lo que se está escribiendo. */
function LiveTag({
  name,
  price,
  empty,
  detail,
}: {
  name: string;
  price: string;
  empty: string;
  detail?: string;
}) {
  const amount = parseAmount(price);
  return (
    <PriceTag
      name={cleanLine(name) || 'Nombre'}
      price={amount === null ? empty : formatClp(amount)}
      detail={detail}
    />
  );
}

/** Campos a la izquierda; fleje y foto al lado, o arriba en el teléfono. */
function FormLayout({
  tag,
  aside,
  children,
}: {
  tag: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-12">
      <div className="grid content-start gap-6 lg:sticky lg:top-6 lg:order-last lg:self-start">
        {tag}
        {aside}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-9">
        {children}
      </div>
    </div>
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
      <div className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-10 -my-3 flex flex-wrap gap-2 bg-card py-3 lg:bottom-0">
        <SubmitButton
          pending={pending}
          pendingLabel="Guardando…"
          disabled={locked || conflict}
        >
          {editing ? 'Guardar cambios' : `Crear ${noun}`}
        </SubmitButton>
        {!editing && (
          <Button asChild variant="ghost">
            <Link to="/catalogo">Cancelar</Link>
          </Button>
        )}
      </div>
    </>
  );
}

function Fields({ title, children }: { title: string; children: ReactNode }) {
  const { locked } = useCatalogAccess();
  return (
    <fieldset disabled={locked} className="grid min-w-0 gap-4">
      <legend className="mb-4 font-semibold">{title}</legend>
      <div className="grid items-start gap-x-4 gap-y-5 sm:grid-cols-2">
        {children}
      </div>
    </fieldset>
  );
}

const WIDE = 'sm:col-span-2';

const PRICE_LABELS: Record<ProductUnit, string> = {
  unit: 'Precio con IVA',
  kg: 'Precio por kilo, con IVA',
  l: 'Precio por litro, con IVA',
};

const MIN_STOCK_LABELS: Record<ProductUnit, string> = {
  unit: 'Stock mínimo, en unidades ',
  kg: 'Stock mínimo, en kilos',
  l: 'Stock mínimo, en litros',
};

export function ProductForm({
  item,
  categories,
  onSaved,
  onReload,
  aside,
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
  const [name, categoryId, price, taxRate, unit, barcodes, cost] = useWatch({
    control,
    name: [
      'name',
      'categoryId',
      'price',
      'taxRate',
      'unit',
      'barcodes',
      'cost',
    ],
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
        toast('Guardamos los cambios.');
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
    <form noValidate method="post" onSubmit={submit}>
      <FormLayout
        aside={aside}
        tag={
          <LiveTag
            name={name}
            price={price}
            empty="$"
            detail={
              unit === 'unit'
                ? undefined
                : `Precio${PER_UNIT_LABELS[unit]}, IVA incluido`
            }
          />
        }
      >
        <Fields title="Qué es">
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
        </Fields>
        <Fields title="Precio">
          <div className="grid gap-1.5">
            <FormField
              label={PRICE_LABELS[unit]}
              inputMode="numeric"
              autoComplete="off"
              placeholder="1.990"
              error={errors.price?.message}
              {...register('price')}
            />
            <PriceHint
              price={price}
              taxRate={taxRate}
              cost={canViewCost ? cost : ''}
            />
          </div>
          <TaxSelect error={errors.taxRate?.message} {...register('taxRate')} />
          {canViewCost && (
            <FormField
              label="Costo neto (opcional)"
              inputMode="numeric"
              autoComplete="off"
              hint="Lo que pagas al proveedor, sin IVA."
              error={errors.cost?.message}
              {...register('cost')}
            />
          )}
        </Fields>
        <Fields title="Stock y códigos">
          <FormField
            label={MIN_STOCK_LABELS[unit]}
            inputMode="decimal"
            autoComplete="off"
            hint="Al llegar a esta cantidad, avisa que falta."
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
          <div className={WIDE}>
            <Checkbox
              label="Tiene fecha de vencimiento"
              {...register('tracksExpiry')}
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
      </FormLayout>
    </form>
  );
}

export function ServiceForm({
  item,
  categories,
  onSaved,
  onReload,
  aside,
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
        toast('Guardamos los cambios.');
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
    <form noValidate method="post" onSubmit={submit}>
      <FormLayout
        aside={aside}
        tag={<LiveTag name={name} price={price} empty="A cotizar" />}
      >
        <Fields title="Qué es">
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
        </Fields>
        <Fields title="Precio">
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
              <PriceHint price={price} taxRate={taxRate} />
            )}
          </div>
          <TaxSelect error={errors.taxRate?.message} {...register('taxRate')} />
        </Fields>
        <Fields title="Tiempo y reserva">
          <div className={WIDE}>
            <div className="sm:w-1/2 sm:pr-2">
              <FormField
                label="Duración, en minutos"
                inputMode="numeric"
                autoComplete="off"
                placeholder="45"
                error={errors.durationMinutes?.message}
                {...register('durationMinutes')}
              />
            </div>
          </div>
          <FormField
            label="Preparación antes, en minutos"
            inputMode="numeric"
            autoComplete="off"
            error={errors.bufferBeforeMinutes?.message}
            {...register('bufferBeforeMinutes')}
          />
          <FormField
            label="Preparación después, en minutos"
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
      </FormLayout>
    </form>
  );
}
