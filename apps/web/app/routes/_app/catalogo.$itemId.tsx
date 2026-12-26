import type {
  CatalogItemDetailDto,
  CatalogItemDto,
  CategoryDto,
} from '@app/types';
import { formatClp, formatQuantity } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { ItemImage } from '@/components/catalog/item-image';
import { ProductForm, ServiceForm } from '@/components/catalog/item-form';
import { StorePrices } from '@/components/catalog/store-prices';
import { ResourceView } from '@/components/shared/feedback';
import { ImageUpload } from '@/components/shared/image-upload';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader, type Crumb } from '@/components/shared/page-header';
import { PriceTag } from '@/components/shared/price-tag';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { PER_UNIT_LABELS, UNIT_LABELS } from '@/lib/catalog';

export const Route = createFileRoute('/_app/catalogo/$itemId')({
  component: ItemPage,
});

const CATALOG: Crumb = { label: 'Catálogo', link: { to: '/catalogo' } };

function ItemPage() {
  const { itemId } = Route.useParams();
  const { membership } = useBusiness();
  const { businessId } = membership;
  const path = (suffix: string) => businessPath(businessId, suffix);
  const item = useResource(`item|${businessId}|${itemId}`, () =>
    api.request<CatalogItemDetailDto>(path(`/catalog/items/${itemId}`)),
  );
  const categories = useResource(`categories|${businessId}`, () =>
    api.request<CategoryDto[]>(path('/catalog/categories')),
  );

  return (
    <div className="grid w-full max-w-5xl grid-cols-[minmax(0,1fr)] gap-7">
      {!(item.data && categories.data) && (
        <PageHeader parents={[CATALOG]} title="Ítem" />
      )}
      <ResourceView resource={item}>
        {(detail) => (
          <ResourceView resource={categories}>
            {(data) => (
              <ItemDetail
                key={detail.id}
                detail={detail}
                categories={data}
                refetch={item.reload}
              />
            )}
          </ResourceView>
        )}
      </ResourceView>
    </div>
  );
}

function ItemDetail({
  detail,
  categories,
  refetch,
}: {
  detail: CatalogItemDetailDto;
  categories: readonly CategoryDto[];
  refetch: () => Promise<void>;
}) {
  const { membership } = useBusiness();
  const { canManage, locked } = useCatalogAccess();
  const path = businessPath(
    membership.businessId,
    `/catalog/items/${detail.id}`,
  );
  /**
   * La versión sobre la que se edita. No sigue a `detail`: si otra persona la
   * cambia, el formulario conserva lo escrito y la api responde `ITEM_CHANGED`.
   */
  const [base, setBase] = useState<CatalogItemDto>(detail);
  const [formVersion, setFormVersion] = useState(0);
  const [photo, setPhoto] = useState(detail.photo);

  const reload = async () => {
    const fresh = await api.request<CatalogItemDetailDto>(path);
    setBase(fresh);
    setPhoto(fresh.photo);
    setFormVersion((version) => version + 1);
    void refetch();
  };

  const photoField = (
    <ImageUpload<CatalogItemDto>
      path={`${path}/photo`}
      noun="foto"
      editable={canManage}
      hasImage={photo !== null}
      disabled={locked}
      onChanged={(saved) => setPhoto(saved.photo)}
      image={(previewUrl) =>
        previewUrl ? (
          <img
            src={previewUrl}
            alt="Vista previa de la foto elegida"
            className="size-32 rounded-lg bg-secondary object-cover sm:size-40"
          />
        ) : (
          <ItemImage
            photo={photo}
            kind={base.kind}
            name={base.name}
            categoryId={base.categoryId}
            size="lg"
          />
        )
      }
    />
  );
  const category = categories.find(({ id }) => id === base.categoryId);
  return (
    <>
      <PageHeader
        parents={[
          CATALOG,
          ...(category
            ? [
                {
                  label: category.name,
                  link: {
                    to: '/catalogo' as const,
                    search: { categoria: category.id },
                  },
                },
              ]
            : []),
        ]}
        title={base.name}
        description={
          !base.active && (
            <StatusBadge className="mt-1">
              Inactivo: no se ofrece para vender
            </StatusBadge>
          )
        }
        actions={
          <>
            {canManage && (
              <ActiveToggle
                item={base}
                path={path}
                disabled={locked}
                onSaved={setBase}
                onReload={reload}
              />
            )}
          </>
        }
      />
      {!canManage ? (
        <ItemFacts item={base} categories={categories} photo={photoField} />
      ) : base.kind === 'product' ? (
        <ProductForm
          key={formVersion}
          item={base}
          categories={categories}
          onSaved={setBase}
          onReload={reload}
          aside={photoField}
        />
      ) : (
        <ServiceForm
          key={formVersion}
          item={base}
          categories={categories}
          onSaved={setBase}
          onReload={reload}
          aside={photoField}
        />
      )}
      <StorePrices
        itemId={base.id}
        catalogPrice={base.price}
        prices={detail.storePrices}
        onChanged={refetch}
      />
    </>
  );
}

/** Desactivar (con confirmación) o reactivar. No toca lo que se esté editando. */
function ActiveToggle({
  item,
  path,
  disabled,
  onSaved,
  onReload,
}: {
  item: CatalogItemDto;
  path: string;
  disabled: boolean;
  onSaved: (saved: CatalogItemDto) => void;
  onReload: () => Promise<void>;
}) {
  const { pending, error, run, clear } = useAction();
  const [open, setOpen] = useState(false);
  const set = (active: boolean) =>
    run(async () => {
      onSaved(
        await api.request<CatalogItemDto>(path, {
          method: 'PATCH',
          body: { active, revision: item.revision },
        }),
      );
      setOpen(false);
    });
  const close = () => {
    clear();
    setOpen(false);
  };
  const noun = item.kind === 'product' ? 'producto' : 'servicio';

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || pending}
        onClick={() => {
          if (item.active) return setOpen(true);
          void set(true).then((ok) => {
            if (!ok) setOpen(true);
          });
        }}
      >
        {item.active ? 'Desactivar' : 'Reactivar'}
      </Button>
      {open && (
        <Modal
          title={`${item.active ? 'Desactivar' : 'Reactivar'} «${item.name}»`}
          description={
            item.active
              ? `El ${noun} deja de ofrecerse y sale del listado de activos. Conserva sus datos y su foto, y puedes reactivarlo cuando quieras.`
              : undefined
          }
          onClose={close}
        >
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>
              Cancelar
            </Button>
            {error && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void onReload().then(close)}
              >
                Recargar
              </Button>
            )}
            <Button
              type="button"
              variant={item.active ? 'destructive' : 'default'}
              disabled={pending}
              onClick={() => void set(!item.active)}
            >
              {item.active ? 'Desactivar' : 'Reactivar'}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Los datos del ítem para quien no puede editarlos. */
function ItemFacts({
  item,
  categories,
  photo,
}: {
  item: CatalogItemDto;
  categories: readonly CategoryDto[];
  photo: ReactNode;
}) {
  const category = categories.find((entry) => entry.id === item.categoryId);
  const facts: [string, string][] = [
    ['IVA', item.taxRate === 0 ? 'Exento' : '19 %'],
    ['Categoría', category?.name ?? 'Sin categoría'],
    ...(item.kind === 'product'
      ? ([
          ['Se vende por', UNIT_LABELS[item.unit]],
          ['SKU', item.sku ?? 'Sin SKU'],
          ['Códigos de barras', item.barcodes.join(', ') || 'Sin códigos'],
          ['Stock mínimo', formatQuantity(item.minStock, item.unit)],
          ['Tiene fecha de vencimiento', item.tracksExpiry ? 'Sí' : 'No'],
          ...(item.cost === undefined || item.cost === null
            ? []
            : ([['Costo neto', formatClp(item.cost)]] as [string, string][])),
        ] as [string, string][])
      : ([
          ['Duración', `${item.durationMinutes} min`],
          ['Preparación antes', `${item.bufferBeforeMinutes} min`],
          ['Preparación después', `${item.bufferAfterMinutes} min`],
          ['Pide seña para reservar', item.requiresDeposit ? 'Sí' : 'No'],
        ] as [string, string][])),
  ];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-12">
      <div className="grid content-start gap-6 lg:order-last">
        <PriceTag
          name={item.name}
          price={item.price === null ? 'A cotizar' : formatClp(item.price)}
          detail={
            item.kind === 'product' && item.unit !== 'unit'
              ? `Precio${PER_UNIT_LABELS[item.unit]}, IVA incluido`
              : undefined
          }
        />
        {photo}
      </div>
      <div className="grid content-start gap-8">
        <dl className="grid gap-x-4 gap-y-5 text-sm sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label} className="grid min-w-0 content-start gap-0.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium wrap-anywhere tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">
          Estos datos los cambia quien administra todos los locales del negocio.
        </p>
      </div>
    </div>
  );
}
