import {
  MODULE_KEYS,
  type BusinessModuleDto,
  type ModuleKey,
} from '@app/types';
import { useState } from 'react';
import { Notice } from '@/components/shared/notice';
import { useAction } from '@/hooks/use-action';
import { api } from '@/lib/api';
import { useBusiness, useChangeLock } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { MODULE_LABELS } from '@/lib/labels';
import { toast } from '@/lib/toast';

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
  const [saving, setSaving] = useState<ModuleKey | null>(null);

  const toggle = (module: ModuleKey, enabled: boolean) =>
    void run(async () => {
      setSaving(module);
      await api.request<BusinessModuleDto>(
        businessPath(membership.businessId, `/modules/${module}`),
        { method: 'PUT', body: { enabled } },
      );
      await reload();
      toast(
        `${MODULE_LABELS[module]}: ${enabled ? 'activado' : 'desactivado'}.`,
      );
    });

  return (
    <fieldset className="grid gap-4" disabled={locked}>
      <legend className="sr-only">Módulos activados</legend>
      <div className="-mx-3 grid">
        {MODULE_KEYS.map((module) => (
          <label
            key={module}
            className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-xl px-3 py-2 text-sm hover:bg-muted has-disabled:cursor-default has-disabled:hover:bg-transparent"
          >
            <span className="grid gap-0.5">
              <span className="font-medium">{MODULE_LABELS[module]}</span>
              <span className="text-xs text-muted-foreground">
                {DESCRIPTIONS[module]}
              </span>
            </span>
            <input
              type="checkbox"
              className="focus-ring relative h-6 w-10 shrink-0 cursor-[inherit] appearance-none rounded-full bg-input transition-colors duration-150 before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-card before:transition-transform before:duration-150 checked:bg-primary checked:before:translate-x-4 disabled:opacity-60"
              // Mientras se guarda ya se ve como va a quedar.
              checked={
                pending && saving === module
                  ? !business.modules[module]
                  : business.modules[module]
              }
              // `aria-disabled` conserva el foco mientras se guarda.
              aria-disabled={pending}
              onChange={(event) => {
                if (!pending) toggle(module, event.target.checked);
              }}
            />
          </label>
        ))}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </fieldset>
  );
}
