/** Lo que se puede hacer con un elemento, para su «⋯» y su clic derecho. */
import type { LinkOptions } from '@tanstack/react-router';
import {
  Copy,
  ExternalLink,
  Phone,
  SquareArrowOutUpRight,
  type LucideIcon,
} from 'lucide-react';
import { toast } from './toast';

export interface ItemAction {
  label: string;
  icon: LucideIcon;
  /** Una de tres: hace algo, abre una pantalla o abre un `tel:` o `mailto:`. */
  onSelect?: () => void;
  link?: LinkOptions;
  href?: string;
  disabled?: boolean;
  destructive?: boolean;
}

/** Admite `cond && acción`: lo que no corresponde se omite. */
export type ItemActions = readonly (ItemAction | false | null | undefined)[];

export const actionsOf = (actions: ItemActions): ItemAction[] =>
  actions.filter((action) => !!action);

export const openAction = (label: string, link: LinkOptions): ItemAction => ({
  label,
  icon: SquareArrowOutUpRight,
  link,
});

/** Abrir en esta pestaña o en otra: el clic derecho reemplaza al del navegador. */
export const openActions = (label: string, link: LinkOptions): ItemAction[] => [
  openAction(label, link),
  {
    label: 'Abrir en otra pestaña',
    icon: ExternalLink,
    link: { ...link, target: '_blank' },
  },
];

/** `what` completa «Copiar …»: `el SKU`, `el teléfono`. Sin texto no hay acción. */
export const copyAction = (
  what: string,
  text: string | false | null | undefined,
): ItemAction | null =>
  text
    ? {
        label: `Copiar ${what}`,
        icon: Copy,
        onSelect: () =>
          void navigator.clipboard.writeText(text).then(
            () => toast(`Copiado: ${text}`),
            () => toast('El navegador no permitió copiar.', 'error'),
          ),
      }
    : null;

export const callAction = (
  phone: string | null | undefined,
): ItemAction | null =>
  phone ? { label: 'Llamar', icon: Phone, href: `tel:${phone}` } : null;
