import type {
  CatalogItemDetailDto,
  CatalogItemDto,
  CategoryDto,
} from '@app/types';
import { formatClp, formatQuantity } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { ItemImage } from '@/components/catalog/item-image';
import { ProductForm, ServiceForm } from '@/components/catalog/item-form';
import { StorePrices } from '@/components/catalog/store-prices';
import { BackLink } from '@/components/shared/back-link';
import { ResourceView } from '@/components/shared/feedback';
import { ImageUpload } from '@/components/shared/image-upload';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { Section } from '@/components/shared/section';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { businessPath, useBusiness } from '@/lib/business';
import { UNIT_LABELS } from '@/lib/catalog';

export const Route = createFileRoute('/_app/catalogo/$itemId')({
  component: ItemPage,
});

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
    <div className="grid w-full max-w-5xl grid-cols-[minmax(0,1fr)] gap-6">
      <BackLink to="/catalogo">Catálogo</BackLink>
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

  const noun = base.kind === 'product' ? 'producto' : 'servicio';
  return (
    <>
      <PageHeader
        title={base.name}
        description={base.kind === 'product' ? 'Producto' : 'Servicio'}
        actions={
          <>
            {!base.active && <StatusBadge>Inactivo</StatusBadge>}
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
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
        <div className="lg:order-last">
          <Section title="Foto">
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
                    className="size-32 rounded-lg bg-muted object-cover sm:size-40"
                  />
                ) : (
                  <ItemImage
                    photo={photo}
                    kind={base.kind}
                    name={base.name}
                    size="lg"
                  />
                )
              }
            />
          </Section>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <Section title="Datos">
            {!canManage ? (
              <ItemFacts item={base} categories={categories} />
            ) : base.kind === 'product' ? (
              <ProductForm
                key={formVersion}
                item={base}
                categories={categories}
                onSaved={setBase}
                onReload={reload}
              />
            ) : (
              <ServiceForm
                key={formVersion}
                item={base}
                categories={categories}
                onSaved={setBase}
                onReload={reload}
              />
            )}
          </Section>
          <StorePrices
            itemId={base.id}
            catalogPrice={base.price}
            prices={detail.storePrices}
            onChanged={refetch}
          />
          {!canManage && (
            <Notice static>
              Puedes ver este {noun}. Sus datos los cambia quien administra
              todos los locales del negocio.
            </Notice>
          )}
        </div>
      </div>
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
        variant="outline"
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
}: {
  item: CatalogItemDto;
  categories: readonly CategoryDto[];
}) {
  const category = categories.find((entry) => entry.id === item.categoryId);
  const facts: [string, string][] = [
    [
      'Precio del catálogo, con IVA',
      item.price === null ? 'A cotizar' : formatClp(item.price),
    ],
    ['IVA', item.taxRate === 0 ? 'Exento' : '19 %'],
    ['Categoría', category?.name ?? 'Sin categoría'],
    ...(item.kind === 'product'
      ? ([
          ['Se vende por', UNIT_LABELS[item.unit]],
          ['SKU', item.sku ?? '—'],
          ['Códigos de barras', item.barcodes.join(', ') || '—'],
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
    <dl className="grid gap-4 text-sm sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label} className="grid min-w-0 content-start gap-0.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
