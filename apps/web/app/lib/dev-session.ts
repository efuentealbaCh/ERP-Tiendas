/**
 * Ingreso sin formulario en desarrollo, con las cuentas de `bun run dev:seed`.
 * Usa el login normal; todo uso va tras `import.meta.env.DEV`, así que no llega
 * al build de producción.
 */
import { DEV_ACCOUNTS, DEV_PASSWORD, type DevAccountKey } from '@app/types';
import { authClient, toBetterAuthApiError } from './auth-client';

const STORAGE_KEY = 'erp.devAccount';

export function devAccount() {
  const saved = localStorage.getItem(STORAGE_KEY);
  return (
    DEV_ACCOUNTS.find((account) => account.key === saved) ?? DEV_ACCOUNTS[0]
  );
}

/** @throws {ApiError} Si no se pudo entrar, p. ej. porque falta el seed. */
async function signInAs(email: string): Promise<void> {
  const result = await authClient.signIn.email({
    email,
    password: DEV_PASSWORD,
  });
  if (result.error) throw toBetterAuthApiError(result.error);
}

async function enter(): Promise<void> {
  const session = await authClient.getSession();
  if (session.data || session.error) return;
  await signInAs(devAccount().email).catch(() => undefined);
}

let entering: Promise<void> | null = null;

/**
 * Entra con la cuenta elegida si no hay sesión. Si falla, queda el login normal.
 * Las llamadas simultáneas comparten el ingreso: React monta dos veces en
 * desarrollo y la api limita los intentos por correo.
 */
export function ensureDevSession(): Promise<void> {
  entering ??= enter().finally(() => {
    entering = null;
  });
  return entering;
}

/** Cambia de cuenta y recarga, para no arrastrar nada de la anterior. */
export async function switchDevAccount(key: DevAccountKey): Promise<void> {
  const account = DEV_ACCOUNTS.find((item) => item.key === key)!;
  await authClient.signOut();
  await signInAs(account.email);
  localStorage.setItem(STORAGE_KEY, key);
  window.location.assign(key === 'operator' ? '/plataforma' : '/inicio');
}
