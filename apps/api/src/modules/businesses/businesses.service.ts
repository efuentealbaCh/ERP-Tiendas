/** El negocio y sus módulos (diseño de la fase 1, secciones 7.6 y 9.3). */
import type {
  BusinessDto,
  BusinessModuleDto,
  ModuleKey,
  UpdateBusinessRequest,
} from '@app/types';
import { normalizeRut } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import {
  AppConfigService,
  LoggerService,
  TenantDbService,
} from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { imageChanges } from '../../infra/storage/image-changes';
import { MediaStorage } from '../../infra/storage/media-storage';
import { mediaImage } from '../../infra/storage/media-urls';
import { AuditService, memberActor } from '../audit/audit.service';
import { BusinessAccessService } from './business-access.service';
import { BusinessModuleRepository } from './business-module.repository';
import { BusinessRepository, type Business } from './business.repository';
import { businessNotFound } from './errors';

/** `undefined` si no se cambia y `null` si se borra. */
function parseRut(value: string | null | undefined) {
  if (value === undefined || value === null) return Effect.succeed(value);
  const rut = normalizeRut(value);
  if (!rut) {
    return Effect.fail(apiError(400, 'INVALID_RUT', 'El RUT no es válido.'));
  }
  return Effect.succeed(rut);
}

export class BusinessesService extends Context.Service<BusinessesService>()(
  '@app/api/BusinessesService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const access = yield* BusinessAccessService;
      const audit = yield* AuditService;
      const { mediaUrl } = yield* AppConfigService;
      const images = imageChanges(yield* MediaStorage, yield* LoggerService);
      const businesses = new BusinessRepository();
      const modules = new BusinessModuleRepository();

      const find = Effect.fnUntraced(function* (
        tx: Tx,
        businessId: string,
      ): Effect.fn.Return<Business, ServiceError> {
        const business = yield* dbEffect(() => businesses.find(tx, businessId));
        if (!business) return yield* businessNotFound();
        return business;
      });

      const describe = Effect.fnUntraced(function* (
        tx: Tx,
        business: Business,
      ): Effect.fn.Return<BusinessDto, ServiceError> {
        const { id, name, rut, status, logoKey, revision } = business;
        const states = yield* dbEffect(() => modules.states(tx, id));
        const logo = mediaImage(mediaUrl, logoKey);
        return { id, name, rut, status, modules: states, logo, revision };
      });

      const get = Effect.fn('BusinessesService.get')(function* ({
        businessId,
      }: BusinessContext): Effect.fn.Return<BusinessDto, ServiceError> {
        return yield* db.runEffect(businessId, (tx) =>
          Effect.flatMap(find(tx, businessId), (business) =>
            describe(tx, business),
          ),
        );
      });

      /** Falla con 400 `INVALID_RUT` o 409 `BUSINESS_CHANGED`. */
      const update = Effect.fn('BusinessesService.update')(function* (
        actor: BusinessContext,
        changes: UpdateBusinessRequest,
        requestId: string,
      ): Effect.fn.Return<BusinessDto, ServiceError> {
        const rut = yield* parseRut(changes.rut);

        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId } = current;
            const business = yield* find(tx, businessId);
            const changed = apiError(
              409,
              'BUSINESS_CHANGED',
              'Otra persona cambió el negocio. Vuelve a cargarlo.',
              { currentRevision: business.revision },
            );
            if (business.revision !== changes.revision) return yield* changed;

            const next = {
              name: changes.name ?? business.name,
              rut: rut === undefined ? business.rut : rut,
            };
            if (next.name === business.name && next.rut === business.rut) {
              return yield* describe(tx, business);
            }
            const updated = yield* dbEffect(() =>
              businesses.update(tx, businessId, {
                ...next,
                revision: business.revision,
              }),
            );
            if (!updated) return yield* changed;
            yield* audit.record(tx, {
              businessId,
              actor: memberActor(current),
              action: 'business.updated',
              entity: 'business',
              entityId: businessId,
              before: { ...business },
              after: { ...updated },
              requestId,
            });
            return yield* describe(tx, updated);
          }),
        );
      });

      /** Guarda `logoKey` y lo audita, dentro de la transacción del cambio. */
      const saveLogo = Effect.fnUntraced(function* (
        tx: Tx,
        current: BusinessContext,
        logoKey: string | null,
        requestId: string,
      ) {
        const { businessId } = current;
        const saved = yield* dbEffect(() =>
          businesses.setLogoKey(tx, businessId, logoKey),
        );
        if (!saved) return yield* businessNotFound();
        const hadLogo = saved.previous !== null;
        const hasLogo = logoKey !== null;
        yield* audit.record(tx, {
          businessId,
          actor: memberActor(current),
          action: 'business.logo_changed',
          entity: 'business',
          entityId: businessId,
          // Al reemplazar no hay `before`: la comparación borraría `hasLogo`.
          before: hadLogo === hasLogo ? null : { hasLogo: hadLogo },
          after: { hasLogo },
          requestId,
        });
        return {
          previous: saved.previous,
          value: yield* describe(tx, saved.business),
        };
      });

      /** Falla con 400 `INVALID_IMAGE` o 503 `SERVICE_UNAVAILABLE`. */
      const setLogo = Effect.fn('BusinessesService.setLogo')(function* (
        actor: BusinessContext,
        image: Buffer,
        requestId: string,
      ): Effect.fn.Return<BusinessDto, ServiceError> {
        return yield* images.replace({
          prefix: `businesses/${actor.businessId}/logo`,
          image,
          commit: (key) =>
            access.write(actor, (tx, current) =>
              saveLogo(tx, current, key, requestId),
            ),
        });
      });

      /** Quita el logo; sin logo no cambia ni registra nada. */
      const removeLogo = Effect.fn('BusinessesService.removeLogo')(function* (
        actor: BusinessContext,
        requestId: string,
      ): Effect.fn.Return<BusinessDto, ServiceError> {
        return yield* images.remove(
          access.write(actor, (tx, current) =>
            Effect.gen(function* () {
              const business = yield* find(tx, current.businessId);
              if (business.logoKey === null) {
                return { previous: null, value: yield* describe(tx, business) };
              }
              return yield* saveLogo(tx, current, null, requestId);
            }),
          ),
        );
      });

      /** Activa o desactiva un módulo; repetirlo no cambia ni registra nada. */
      const setModule = Effect.fn('BusinessesService.setModule')(function* (
        actor: BusinessContext,
        module: ModuleKey,
        enabled: boolean,
        requestId: string,
      ): Effect.fn.Return<BusinessModuleDto, ServiceError> {
        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId, userId } = current;
            const was = yield* dbEffect(() =>
              modules.isEnabled(tx, businessId, module),
            );
            if (was !== enabled) {
              yield* dbEffect(() =>
                modules.save(tx, businessId, module, enabled, userId),
              );
              yield* audit.record(tx, {
                businessId,
                actor: memberActor(current),
                action: enabled ? 'module.enabled' : 'module.disabled',
                entity: 'business_module',
                // No hay id: `after` dice de qué módulo se trata.
                after: { module, enabled },
                requestId,
              });
            }
            return { module, enabled };
          }),
        );
      });

      return { get, update, setLogo, removeLogo, setModule };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
