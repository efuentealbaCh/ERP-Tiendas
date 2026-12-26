/**
 * Qué ofrece la pantalla de equipo a quien la usa. Refleja las reglas de la api
 * (diseño de la fase 1, secciones 7.5 y 8.2) para no mostrar botones que van a
 * fallar; quien autoriza es la api.
 */
import type { InvitationDto, MemberDto, Role, StoreDto } from '@app/types';
import { assignableRoles, can, changeNeedsAccount } from '@app/utils';
import { ApiError } from './api';

export interface TeamActor {
  roles: readonly Role[];
  /** Vacío: todos los locales. */
  storeIds: readonly string[];
  /** Hay un cajero activo en el equipo. */
  acting: boolean;
}

/** Con un cajero activo el equipo solo se consulta (D5). */
const canChangeTeam = (actor: TeamActor) =>
  can(actor.roles, 'members.manage') &&
  !(actor.acting && changeNeedsAccount('members.manage'));

const canAssignAll = (actor: TeamActor, roles: readonly Role[]) => {
  const assignable = new Set(assignableRoles(actor.roles));
  return canChangeTeam(actor) && roles.every((role) => assignable.has(role));
};

/**
 * Cambiar roles, locales o estado: nadie el propio, solo un dueño el de un
 * dueño, y quien está limitado solo el de quien no sale de sus locales.
 */
export function canEditMember(actor: TeamActor, member: MemberDto): boolean {
  if (member.isSelf || !canAssignAll(actor, member.roles)) return false;
  if (actor.storeIds.length === 0) return true;
  const reach = new Set(actor.storeIds);
  return (
    member.storeIds.length > 0 && member.storeIds.every((id) => reach.has(id))
  );
}

export function canResetPin(actor: TeamActor, member: MemberDto): boolean {
  return (
    canChangeTeam(actor) &&
    (!member.roles.includes('owner') || actor.roles.includes('owner'))
  );
}

/** La api ya lista solo las que están dentro de los locales de la persona. */
export function canManageInvitation(
  actor: TeamActor,
  invitation: Pick<InvitationDto, 'roles'>,
): boolean {
  return canAssignAll(actor, invitation.roles);
}

/** Los locales de una persona, en texto. */
export function describeStores(
  storeIds: readonly string[],
  stores: readonly Pick<StoreDto, 'id' | 'name'>[],
): string {
  if (storeIds.length === 0) return 'Todos';
  // Quien consulta puede no ver todos los locales (o alguno está desactivado).
  const names = storeIds.flatMap(
    (id) => stores.find((store) => store.id === id)?.name ?? [],
  );
  const unknown = storeIds.length - names.length;
  if (names.length === 0) {
    return unknown === 1 ? '1 local' : `${unknown} locales`;
  }
  return unknown === 0
    ? names.join(', ')
    : `${names.join(', ')} y ${unknown} más`;
}

/** Los locales de la persona que gestiona; activos o ya asignados. */
export function assignableStores(
  actor: TeamActor,
  stores: StoreDto[],
  assigned: readonly string[] = [],
): StoreDto[] {
  const reach = new Set(actor.storeIds);
  const kept = new Set(assigned);
  return stores.filter(
    ({ id, active }) =>
      (reach.size === 0 || reach.has(id)) && (active || kept.has(id)),
  );
}

/** Códigos que significan «lo que ves ya cambió». */
const STALE_CODES = new Set([
  'MEMBER_CHANGED',
  'MEMBER_NOT_FOUND',
  'INVITATION_NOT_FOUND',
  'INVITATION_UNAVAILABLE',
]);
export const isStale = (error: unknown): error is ApiError =>
  error instanceof ApiError && STALE_CODES.has(error.code);

/** Qué ventana de la pantalla de equipo está abierta, y sobre quién. */
export type TeamDialog =
  | { kind: 'invite' }
  | { kind: 'edit'; member: MemberDto }
  | { kind: 'status'; member: MemberDto }
  | { kind: 'pin'; member: MemberDto; storeId: string }
  | { kind: 'revoke'; invitation: InvitationDto };
