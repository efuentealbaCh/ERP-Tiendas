import {
  Boxes,
  CalendarDays,
  ClipboardList,
  House,
  Receipt,
  Settings,
  Tags,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { NavItem } from '@/lib/navigation';

export const NAV_ICONS: Record<NavItem['to'], LucideIcon> = {
  '/inicio': House,
  '/caja': Receipt,
  '/catalogo': Tags,
  '/inventario': Boxes,
  '/agenda': CalendarDays,
  '/clientes': Users,
  '/equipo': UserCog,
  '/auditoria': ClipboardList,
  '/ajustes': Settings,
};
