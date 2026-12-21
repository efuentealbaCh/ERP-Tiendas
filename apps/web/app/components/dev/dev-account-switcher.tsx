import { DEV_ACCOUNTS, type DevAccountKey } from '@app/types';
import { useState } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';
import { useAuth } from '@/lib/auth';
import { devAccount, switchDevAccount } from '@/lib/dev-session';

/** Selector flotante de rol. Solo se monta en desarrollo. */
export function DevAccountSwitcher() {
  const hydrated = useHydrated();
  const { state } = useAuth();
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (!hydrated) return null;

  const current =
    state.status === 'ready'
      ? (DEV_ACCOUNTS.find((account) => account.email === state.me.user.email)
          ?.key ?? '')
      : devAccount().key;

  async function change(key: DevAccountKey) {
    setPending(true);
    setFailure(null);
    try {
      await switchDevAccount(key);
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : 'No se pudo cambiar de rol.',
      );
      setPending(false);
    }
  }

  return (
    <div className="fixed right-3 bottom-3 z-50 grid max-w-[calc(100vw-1.5rem)] justify-items-end gap-1">
      {failure && (
        <p role="alert" className="rounded-md bg-card px-2 py-1 text-xs shadow">
          {failure} ¿Corriste <code>bun run dev:seed</code>?
        </p>
      )}
      <select
        aria-label="Rol de desarrollo"
        className="h-9 rounded-md border bg-card px-2 text-sm shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        value={current}
        disabled={pending}
        onChange={(event) => void change(event.target.value as DevAccountKey)}
      >
        {current === '' && <option value="">Otra cuenta</option>}
        {DEV_ACCOUNTS.map((account) => (
          <option key={account.key} value={account.key}>
            {account.label}
          </option>
        ))}
      </select>
    </div>
  );
}
