/** El negocio y sus módulos (diseño de la fase 1, secciones 7.6 y 9.3). */
import type {
  BusinessDto,
  BusinessModuleDto,
  ModuleKey,
  UpdateBusinessRequest,
} from '@app/types';
import { normalizeRut } from '@app/utils';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import { memberActor, type AuditService } from '../audit/audit.service';
import type { BusinessAccessService } from './business-access.service';
import type { BusinessModuleRepository } from './business-module.repository';
import type { Business, BusinessRepository } from './business.repository';
import { businessNotFound } from './errors';

/** @returns `undefined` si no se cambia y `null` si se borra. */
function rutOrThrow(value: string | null | undefined) {
  if (value === undefined || value === null) return value;
  const rut = normalizeRut(value);
  if (!rut) {
    throw apiError(400, 'INVALID_RUT', 'El RUT no es válido.');
  }
  return rut;
}

export interface BusinessesDependencies {
  readonly db: TenantDb;
  readonly access: Pick<BusinessAccessService, 'write'>;
  readonly businesses: BusinessRepository;
  readonly modules: BusinessModuleRepository;
  readonly audit: Pick<AuditService, 'record'>;
}

export class BusinessesService {
  constructor(private readonly deps: BusinessesDependencies) {}

  async get({ businessId }: BusinessContext): Promise<BusinessDto> {
    return this.deps.db.run(businessId, async (tx) =>
      this.describe(tx, await this.require(tx, businessId)),
    );
  }

  /** @throws {ApiError} 400 `INVALID_RUT` o 409 `BUSINESS_CHANGED`. */
  async update(
    actor: BusinessContext,
    changes: UpdateBusinessRequest,
    requestId: string,
  ): Promise<BusinessDto> {
    const { access, businesses, audit } = this.deps;
    const rut = rutOrThrow(changes.rut);

    return access.write(actor, async (tx, current) => {
      const { businessId } = current;
      const business = await this.require(tx, businessId);
      const changed = () =>
        apiError(
          409,
          'BUSINESS_CHANGED',
          'Otra persona cambió el negocio. Vuelve a cargarlo.',
          { currentRevision: business.revision },
        );
      if (business.revision !== changes.revision) throw changed();

      const next = {
        name: changes.name ?? business.name,
        rut: rut === undefined ? business.rut : rut,
      };
      if (next.name === business.name && next.rut === business.rut) {
        return this.describe(tx, business);
      }
      const updated = await businesses.update(tx, businessId, {
        ...next,
        revision: business.revision,
      });
      if (!updated) throw changed();
      await audit.record(tx, {
        businessId,
        actor: memberActor(current),
        action: 'business.updated',
        entity: 'business',
        entityId: businessId,
        before: { ...business },
        after: { ...updated },
        requestId,
      });
      return this.describe(tx, updated);
    });
  }

  /** Activa o desactiva un módulo; repetirlo no cambia ni registra nada. */
  async setModule(
    actor: BusinessContext,
    module: ModuleKey,
    enabled: boolean,
    requestId: string,
  ): Promise<BusinessModuleDto> {
    const { access, modules, audit } = this.deps;

    return access.write(actor, async (tx, current) => {
      const { businessId, userId } = current;
      if ((await modules.isEnabled(tx, businessId, module)) !== enabled) {
        await modules.save(tx, businessId, module, enabled, userId);
        await audit.record(tx, {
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
    });
  }

  private async require(tx: Tx, businessId: string): Promise<Business> {
    const business = await this.deps.businesses.find(tx, businessId);
    if (!business) throw businessNotFound();
    return business;
  }

  private async describe(tx: Tx, business: Business): Promise<BusinessDto> {
    const { id, name, rut, status, revision } = business;
    return {
      id,
      name,
      rut,
      status,
      modules: await this.deps.modules.states(tx, id),
      revision,
    };
  }
}
