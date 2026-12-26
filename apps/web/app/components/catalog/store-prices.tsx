import type { StoreDto, StorePriceDto } from '@app/types';
import { effectivePrice, formatClp } from '@app/utils';
import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ItemMenu } from '@/components/shared/item-menu';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { Section } from '@/components/shared/section';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { api } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { copyAction } from '@/lib/item-actions';
import { storePriceFormSchema } from '@/lib/validation';

/**
 * El precio que rige en cada local al que llega la persona, con la opción de
 * darle uno propio o quitárselo. No toca la revisión del ítem.
 */
export function StorePrices({
  itemId,
  catalogPrice,
  prices,
  onChanged,
}: {
  itemId: string;
  catalogPrice: number | null;
  prices: readonly StorePriceDto[];
  onChanged: () => Promise<void>;
}) {
  const { membership, stores } = useBusiness();
  const { canSetStorePrice, locked } = useCatalogAccess();
  const { pending, error, run, clear } = useAction();
  const [editing, setEditing] = useState<StoreDto | null>(null);
  const path = (storeId: string) =>
    businessPath(
      membership.businessId,
      `/stores/${storeId}/catalog/items/${itemId}/price`,
    );
  const own = new Map(prices.map((price) => [price.storeId, price.price]));
  const shown = stores.filter((store) => store.active || own.has(store.id));
  if (shown.length === 0) return null;

  return (
    <Section
      title="Precios por local"
      description="Un local puede tener su propio precio. Los demás usan el del catálogo."
    >
      {error && <Notice tone="error">{error}</Notice>}
      <ul className="grid gap-4">
        {shown.map((store) => {
          const override = own.get(store.id) ?? null;
          const price = effectivePrice(catalogPrice, override);
          const canEdit = store.active && canSetStorePrice(store.id);
          const edit = () => {
            clear();
            setEditing(store);
          };
          const applyCatalogPrice = () =>
            void run(async () => {
              await api.request(path(store.id), { method: 'DELETE' });
              await onChanged();
            });
          const editLabel = override === null ? 'Fijar precio' : 'Cambiar';
          return (
            <ItemMenu
              key={store.id}
              actions={[
                canEdit && {
                  label: editLabel,
                  icon: Pencil,
                  disabled: locked || pending,
                  onSelect: edit,
                },
                canEdit &&
                  override !== null && {
                    label: 'Usar el del catálogo',
                    icon: Undo2,
                    disabled: locked || pending,
                    onSelect: applyCatalogPrice,
                  },
                copyAction('el precio', price !== null && formatClp(price)),
              ]}
            >
              <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="grid min-w-0 gap-0.5">
                  <span className="font-medium">
                    {store.name}
                    {!store.active && (
                      <span className="font-normal text-muted-foreground">
                        {' '}
                        (desactivado)
                      </span>
                    )}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    <span className="text-foreground tabular-nums">
                      {price === null ? 'A cotizar' : formatClp(price)}
                    </span>
                    {override === null
                      ? ', del catálogo'
                      : ', precio del local'}
                  </span>
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={locked || pending}
                      aria-label={`${override === null ? 'Fijar' : 'Cambiar'} el precio en ${store.name}`}
                      onClick={edit}
                    >
                      {editLabel}
                    </Button>
                    {override !== null && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={locked || pending}
                        aria-label={`Volver al precio del catálogo en ${store.name}`}
                        onClick={applyCatalogPrice}
                      >
                        Usar el del catálogo
                      </Button>
                    )}
                  </div>
                )}
              </li>
            </ItemMenu>
          );
        })}
      </ul>
      {editing && (
        <StorePriceModal
          store={editing}
          path={path(editing.id)}
          current={own.get(editing.id) ?? null}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await onChanged();
            setEditing(null);
          }}
        />
      )}
    </Section>
  );
}

function StorePriceModal({
  store,
  path,
  current,
  onClose,
  onSaved,
}: {
  store: StoreDto;
  path: string;
  current: number | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(storePriceFormSchema),
    defaultValues: { price: current === null ? '' : String(current) },
  });

  const submit = handleSubmit(async (body) => {
    setFailure(null);
    try {
      await api.request<StorePriceDto>(path, { method: 'PUT', body });
      await onSaved();
    } catch (error) {
      setFailure(applyFormErrors(setError, error, ['price']));
    }
  });

  return (
    <Modal title={`Precio en ${store.name}`} onClose={onClose}>
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="Precio con IVA"
          inputMode="numeric"
          autoComplete="off"
          data-autofocus
          error={errors.price?.message}
          {...register('price')}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <SubmitButton pending={isSubmitting} pendingLabel="Guardando…">
            Guardar precio
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
