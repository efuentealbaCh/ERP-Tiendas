import { useRef, useState } from 'react';
import { errorMessage } from '@/lib/form-errors';

/** Una acción de un botón: evita repetirla y guarda el mensaje si falla. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // El estado no cambia hasta redibujar: la referencia frena el doble clic.
  const running = useRef(false);

  /** @returns Si terminó bien. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(errorMessage(caught));
      return false;
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  return { pending, error, run, clear: () => setError(null) };
}
