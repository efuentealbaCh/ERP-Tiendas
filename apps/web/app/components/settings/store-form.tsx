import { DEFAULT_TIMEZONE, type StoreDto } from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { SelectField } from '@/components/shared/form-controls';
import { FormField } from '@/components/shared/form-field';
import { Notice } from '@/components/shared/notice';
import { SubmitButton } from '@/components/shared/submit-button';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { storeSchema } from '@/lib/validation';

/** Las zonas horarias de Chile. Un local con otra la conserva. */
const TIMEZONES: Record<string, string> = {
  'America/Santiago': 'Chile continental (Santiago)',
  'America/Punta_Arenas': 'Magallanes (Punta Arenas)',
  'Pacific/Easter': 'Isla de Pascua (Rapa Nui)',
};

export const timezoneLabel = (timezone: string) =>
  TIMEZONES[timezone] ?? timezone;

/** Crea un local, o edita `store`. */
export function StoreForm({
  path,
  store,
  submitLabel,
  onSaved,
  onStale,
}: {
  /** `/businesses/:businessId/stores` */
  path: string;
  store?: StoreDto;
  submitLabel: string;
  onSaved: (saved: StoreDto) => void | Promise<void>;
  /** Otra persona cambió el local mientras se editaba. */
  onStale?: (message: string) => void;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(storeSchema),
    defaultValues: {
      name: store?.name ?? '',
      address: store?.address ?? '',
      timezone: store?.timezone ?? DEFAULT_TIMEZONE,
    },
  });
  const timezones = Object.keys(TIMEZONES);
  if (store && !timezones.includes(store.timezone)) {
    timezones.push(store.timezone);
  }

  const submit = handleSubmit(async ({ name, address, timezone }) => {
    setFailure(null);
    const fields = { name, address: address || null, timezone };
    try {
      const saved = await api.request<StoreDto>(
        store ? `${path}/${store.id}` : path,
        store
          ? { method: 'PATCH', body: { ...fields, revision: store.revision } }
          : { method: 'POST', body: fields },
      );
      await onSaved(saved);
    } catch (error) {
      if (
        onStale &&
        error instanceof ApiError &&
        error.code === 'STORE_CHANGED'
      ) {
        onStale(error.message);
        return;
      }
      setFailure(
        applyFormErrors(setError, error, ['name', 'address', 'timezone']),
      );
    }
  });

  return (
    <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
      <FormField
        label="Nombre del local"
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <FormField
        label="Dirección (opcional)"
        autoComplete="off"
        error={errors.address?.message}
        {...register('address')}
      />
      <SelectField
        label="Zona horaria"
        error={errors.timezone?.message}
        {...register('timezone')}
      >
        {timezones.map((timezone) => (
          <option key={timezone} value={timezone}>
            {timezoneLabel(timezone)}
          </option>
        ))}
      </SelectField>
      {failure && <Notice tone="error">{failure}</Notice>}
      <SubmitButton
        pending={isSubmitting}
        pendingLabel="Guardando…"
        className="justify-self-start"
      >
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
