import type { AppointmentDto } from '@app/types';
import { can, formatPhone } from '@app/utils';
import { History, UserRound } from 'lucide-react';
import { useBusiness } from '@/lib/business';
import {
  callAction,
  copyAction,
  openActions,
  type ItemAction,
  type ItemActions,
} from '@/lib/item-actions';
import { accessTo, sectionOf, type NavItem } from '@/lib/navigation';

/**
 * Las acciones que un mismo elemento ofrece en varias pantallas, según lo que la
 * persona puede ver.
 */
export function useItemActions() {
  const { membership, acting, enabledModules } = useBusiness();
  const { roles } = membership;

  const opens = (to: NavItem['to']) => {
    const section = sectionOf(to);
    return !!section && accessTo(section, roles, enabledModules) === 'allowed';
  };

  /** Sus cambios en Auditoría, que ningún cajero activo puede leer (D5). */
  const history = (entityId: string): ItemAction | null =>
    !acting && can(roles, 'audit.view')
      ? {
          label: 'Ver historial',
          icon: History,
          link: { to: '/auditoria', search: { elemento: entityId } },
        }
      : null;

  const catalogItem = (
    item: { id: string; sku?: string | null; barcodes?: readonly string[] },
    openLabel = 'Abrir en el catálogo',
  ): ItemActions => [
    ...(opens('/catalogo')
      ? openActions(openLabel, {
          to: '/catalogo/$itemId',
          params: { itemId: item.id },
        })
      : []),
    copyAction('el SKU', item.sku),
    copyAction('el código de barras', item.barcodes?.[0]),
    history(item.id),
  ];

  const appointment = ({ customer }: AppointmentDto): ItemActions => [
    opens('/clientes') && {
      label: 'Ver cliente',
      icon: UserRound,
      link: { to: '/clientes', search: { cliente: customer.id } },
    },
    callAction(customer.phone),
    copyAction('el teléfono', customer.phone && formatPhone(customer.phone)),
  ];

  return { opens, history, catalogItem, appointment };
}
