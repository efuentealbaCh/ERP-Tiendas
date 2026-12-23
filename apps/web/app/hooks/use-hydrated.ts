import { useSyncExternalStore } from 'react';

const never = () => () => undefined;

/** `true` cuando la aplicación ya responde en el navegador. */
export const useHydrated = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
