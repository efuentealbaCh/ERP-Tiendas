import {
  MODULE_KEYS,
  type BusinessModuleDto,
  type ModuleKey,
} from '@app/types';
import { useState } from 'react';
import { Notice } from '@/components/shared/notice';
import { useAction } from '@/hooks/use-action';
import { api } from '@/lib/api';
import { businessPath, useBusiness, useChangeLock } from '@/lib/business';
import { MODULE_LABELS } from '@/lib/labels';

const DESCRIPTIONS: Record<ModuleKey, string> = {
  inventory: 'Stock por local, movimientos y alertas.',
  pos: 'Ventas, cajas, arqueo y fiado.',
  agenda: 'Reservas, profesionales y señas.',
};

/** Activa y desactiva módulos; cada cambio se guarda al marcar. */
export function ModulesForm() {
  const { membership, business, reload } = useBusiness();
  const { locked } = useChangeLock('settings.manage');
  const { pending, error, run } = useAction();
  const [saved, setSaved] = useState<string | null>(null);

  const toggle = (module: ModuleKey, enabled: boolean) =>
    void run(async () => {
      setSaved(null);
      await api.request<BusinessModuleDto>(
        businessPath(membership.businessId, `/modules/${module}`),
        { method: 'PUT', body: { enabled } },
      );
      await reload();
      setSaved(
        `${MODULE_LABELS[module]}: ${enabled ? 'activado' : 'desactivado'}.`,
      );
    });

  return (
    <fieldset className="grid gap-3" disabled={locked}>
      <legend className="sr-only">Módulos activados</legend>
      {MODULE_KEYS.map((module) => (
        <label key={module} className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-primary"
            checked={business.modules[module]}
            // `aria-disabled` conserva el foco mientras se guarda.
            aria-disabled={pending}
            onChange={(event) => toggle(module, event.target.checked)}
          />
          <span className="grid">
            <span className="font-medium">{MODULE_LABELS[module]}</span>
            <span className="text-muted-foreground">
              {DESCRIPTIONS[module]}
            </span>
          </span>
        </label>
      ))}
      <p role="status" className="min-h-5 text-sm text-success">
        {pending ? 'Guardando…' : saved}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
    </fieldset>
  );
}
