/**
 * Qué parte del equipo alcanza quien lo gestiona (diseño de la fase 1,
 * secciones 7.4 y 7.5). Sin locales asignados, alcanza todo.
 */
import type { Role } from '@app/types';
import { assignableRoles } from '@app/utils';
import { Effect } from 'effect';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import { storeNotFound } from '../businesses/errors';
import type { StoreRepository } from '../stores/store.repository';
import type { MemberRecord } from './membership.repository';

type Scope = Pick<BusinessContext, 'roles' | 'storeIds'>;

export function memberNotFound() {
  return apiError(404, 'MEMBER_NOT_FOUND', 'No encontramos a esa persona.');
}

export function forbiddenRole() {
  return apiError(
    403,
    'FORBIDDEN_ROLE',
    'Tu rol no permite hacer esta acción.',
  );
}

/** Ve a quienes llegan a alguno de sus locales, y siempre a los dueños. */
export function canSee(actor: Scope, member: MemberRecord): boolean {
  return (
    actor.storeIds.length === 0 ||
    member.storeIds.length === 0 ||
    member.roles.includes('owner') ||
    member.storeIds.some((id) => actor.storeIds.includes(id))
  );
}

/** Si esos locales (vacío: todos) no salen de los de quien gestiona. */
export function staysWithin(
  actor: Scope,
  storeIds: readonly string[],
): boolean {
  if (actor.storeIds.length === 0) return true;
  return (
    storeIds.length > 0 && storeIds.every((id) => actor.storeIds.includes(id))
  );
}

/** Falla con 403 `FORBIDDEN_ROLE` si alguno no lo puede asignar. */
export function assertAssignable(actor: Scope, roles: readonly Role[]) {
  const assignable = assignableRoles(actor.roles);
  return roles.every((role) => assignable.includes(role))
    ? Effect.void
    : Effect.fail(forbiddenRole());
}

/**
 * Un arreglo no admite clave foránea: aquí se comprueba que cada local sea del
 * negocio y de los de quien gestiona. Falla con 403 `FORBIDDEN_ROLE` o 404
 * `STORE_NOT_FOUND`.
 */
export const assertStores = Effect.fnUntraced(function* (
  stores: StoreRepository,
  tx: Tx,
  actor: BusinessContext,
  storeIds: readonly string[],
) {
  // Sin locales significa todos: más de lo que tiene quien está limitado.
  if (actor.storeIds.length > 0 && storeIds.length === 0) {
    return yield* forbiddenRole();
  }
  if (storeIds.length === 0) return;
  const all = yield* dbEffect(() => stores.list(tx, actor.businessId));
  const own = new Set(all.map(({ id }) => id));
  if (!storeIds.every((id) => own.has(id) && staysWithin(actor, [id]))) {
    return yield* storeNotFound();
  }
});
