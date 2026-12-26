import type { MeResponse } from '@app/types';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError } from './api';
import { authClient, toBetterAuthApiError } from './auth-client';
import { clearCache } from './cache';
import { ensureDevSession } from './dev-session';

export type AuthState =
  /** Nadie ha preguntado todavía: las páginas públicas no consultan la sesión. */
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; me: MeResponse }
  /** La sesión no existe o venció: al volver a ingresar se retoma la pantalla. */
  | { status: 'anonymous' }
  /** La persona la cerró. */
  | { status: 'signed_out' }
  /** No se pudo averiguar (red, 429 o 5xx). No significa que no haya sesión. */
  | { status: 'error'; error: unknown };

export interface Auth {
  state: AuthState;
  /** Consulta `/auth/me` mostrando la carga. */
  load: () => Promise<void>;
  /** La vuelve a consultar sin interrumpir la pantalla. */
  refresh: () => Promise<void>;
  /** Con la respuesta de ingresar o de aceptar una invitación. */
  signIn: (me: MeResponse) => void;
  /** @throws {ApiError} Si la api no pudo cerrarla: la persona sigue dentro. */
  signOut: () => Promise<void>;
  /** La api ya revocó las sesiones (clave nueva por enlace). */
  forget: () => void;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'idle' });
  // Descarta respuestas de `/auth/me` que llegan después de otro cambio.
  const generation = useRef(0);

  const replace = useCallback((next: AuthState) => {
    generation.current += 1;
    // Lo guardado es de la cuenta anterior.
    clearCache();
    setState(next);
  }, []);

  const load = useCallback(async () => {
    replace({ status: 'loading' });
    const mine = generation.current;
    try {
      // En desarrollo se entra solo, sin pasar por `/ingresar`.
      if (import.meta.env.DEV) await ensureDevSession();
      const me = await api.request<MeResponse>('/auth/me');
      if (mine === generation.current) setState({ status: 'ready', me });
    } catch (error) {
      if (mine !== generation.current) return;
      setState(
        error instanceof ApiError && error.code === 'UNAUTHENTICATED'
          ? { status: 'anonymous' }
          : { status: 'error', error },
      );
    }
  }, [replace]);

  const refresh = useCallback(async () => {
    const mine = generation.current;
    try {
      const me = await api.request<MeResponse>('/auth/me');
      if (mine !== generation.current) return;
      setState((current) => {
        // Sin cambios se conserva el objeto: nada se vuelve a dibujar.
        if (
          current.status === 'ready' &&
          JSON.stringify(current.me) === JSON.stringify(me)
        ) {
          return current;
        }
        return { status: 'ready', me };
      });
    } catch {
      // Es una actualización de fondo: si la sesión terminó lo avisa
      // `onSessionLost`; con otro fallo se conserva lo que ya se mostraba.
    }
  }, []);

  useEffect(() => {
    const stopLost = api.onSessionLost(() => {
      generation.current += 1;
      clearCache();
      setState((current) =>
        current.status === 'idle' || current.status === 'signed_out'
          ? current
          : { status: 'anonymous' },
      );
    });
    const stopCashier = api.onCashierSwitchRequired(() => void refresh());
    return () => {
      stopLost();
      stopCashier();
    };
  }, [refresh]);

  // Al volver a la pestaña: roles, negocios o el cajero pudieron cambiar.
  const ready = state.status === 'ready';
  useEffect(() => {
    if (!ready) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [ready, refresh]);

  const value = useMemo<Auth>(
    () => ({
      state,
      load,
      refresh,
      signIn: (me) => replace({ status: 'ready', me }),
      signOut: async () => {
        const result = await authClient.signOut();
        if (result.error) throw toBetterAuthApiError(result.error);
        replace({ status: 'signed_out' });
      },
      forget: () => replace({ status: 'signed_out' }),
    }),
    [state, load, refresh, replace],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('Falta AuthProvider');
  return auth;
}
