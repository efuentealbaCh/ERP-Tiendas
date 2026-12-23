import type { RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * Devuelve el foco al buscador de la caja para el próximo escaneo. En una
 * pantalla táctil no: abriría el teclado con cada producto.
 */
export function focusSearch(input: RefObject<HTMLInputElement | null>) {
  if (window.matchMedia('(pointer: fine)').matches) input.current?.focus();
}

/**
 * Cierra una ventana y deja el foco en el buscador. Al cerrarse, la ventana lo
 * devuelve al botón que la abrió, y el Enter del próximo escaneo lo apretaría.
 */
export function closeToSearch(
  input: RefObject<HTMLInputElement | null>,
  close: () => void,
) {
  flushSync(close);
  focusSearch(input);
}
