import { useState } from 'react';
import { browserStorage } from '@/lib/selection';

/** Una preferencia de sí o no de este navegador. */
export function useStoredFlag(key: string) {
  const [value, setValue] = useState(() => {
    try {
      return browserStorage()?.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  function change(next: boolean) {
    setValue(next);
    try {
      browserStorage()?.setItem(key, next ? '1' : '0');
    } catch {
      // Vale en esta pestaña; solo no se recordará.
    }
  }
  return [value, change] as const;
}
