/** Avisos breves de algo que ya pasó. Los errores de un formulario van en él. */
export interface Toast {
  id: number;
  tone: 'success' | 'warning' | 'error';
  text: string;
}

let toasts: readonly Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: readonly Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

export function toast(text: string, tone: Toast['tone'] = 'success'): void {
  // Tres a la vez: más tapan la pantalla y nadie alcanza a leerlos.
  publish([...toasts, { id: nextId++, tone, text }].slice(-3));
}

export const dismissToast = (id: number) =>
  publish(toasts.filter((item) => item.id !== id));

export const readToasts = () => toasts;

export function onToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
