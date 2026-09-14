import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Combina clases condicionales (clsx) y resuelve conflictos de Tailwind
 * (twMerge) — ej. `cn('px-2', condicion && 'px-4')` siempre termina en
 * un solo valor de padding-x, no ambos aplicados a la vez. Lo usan todos
 * los componentes de shadcn/ui.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
