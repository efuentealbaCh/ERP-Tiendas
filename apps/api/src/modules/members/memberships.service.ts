import { Context, Effect, Layer } from 'effect';
import { apiError, type ApiError } from '../../http/api-error';
import { TenantDbService } from '../../infra/context';
import { dbEffect, type DatabaseError } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import {
  MembershipRepository,
  type MembershipGrant,
} from './membership.repository';

export class MembershipsService extends Context.Service<MembershipsService>()(
  '@app/api/MembershipsService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const repository = new MembershipRepository();

      /** La membresía activa de una persona, en la transacción del negocio. */
      const findByUser = (tx: Tx, businessId: string, userId: string) =>
        dbEffect(() => repository.findActiveByUser(tx, businessId, userId));

      /** La membresía activa con ese id, en la transacción del negocio. */
      const findById = (tx: Tx, businessId: string, membershipId: string) =>
        dbEffect(() => repository.findActiveById(tx, businessId, membershipId));

      /** La membresía con ese id, activa o no, en la transacción del negocio. */
      const findRecord = (tx: Tx, businessId: string, membershipId: string) =>
        dbEffect(() => repository.findRecord(tx, businessId, membershipId));

      /** Si con ese correo ya hay alguien activo en el negocio. */
      const isActiveMember = (tx: Tx, businessId: string, email: string) =>
        dbEffect(() => repository.hasActiveEmail(tx, businessId, email));

      /**
       * Suma a la persona con los roles y locales de su invitación. Una
       * membresía desactivada se reactiva con ellos. Falla con 409
       * `ALREADY_MEMBER` si ya es miembro activo.
       */
      const join = Effect.fn('MembershipsService.join')(function* (
        tx: Tx,
        businessId: string,
        userId: string,
        { roles, storeIds }: MembershipGrant,
      ): Effect.fn.Return<
        MembershipGrant & { readonly membershipId: string },
        ApiError | DatabaseError
      > {
        const current = yield* dbEffect(() =>
          repository.findAnyByUser(tx, businessId, userId),
        );
        if (current?.active) {
          return yield* apiError(
            409,
            'ALREADY_MEMBER',
            'Ya eres parte de este negocio.',
          );
        }
        const grant = { roles, storeIds };
        if (current) {
          const { membershipId } = current;
          yield* dbEffect(() =>
            repository.reactivate(tx, businessId, membershipId, grant),
          );
          return { membershipId, ...grant };
        }
        const membershipId = yield* dbEffect(() =>
          repository.insert(tx, businessId, userId, grant),
        );
        return { membershipId, ...grant };
      });

      /** Los negocios de la persona, para que elija uno. */
      const listOwn = (userId: string) =>
        db.runAsUserEffect(userId, (tx) =>
          dbEffect(() => repository.listOwn(tx, userId)),
        );

      return {
        findByUser,
        findById,
        findRecord,
        isActiveMember,
        join,
        listOwn,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
