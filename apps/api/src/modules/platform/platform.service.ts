/**
 * Lo que hace el operador (diseño de la fase 1, secciones 7.1 y 9.2): dar de alta
 * negocios, suspenderlos, reactivarlos e invitar a un dueño. Va con
 * `PlatformDb`: no lee datos de un negocio, solo su ficha y quién es su dueño.
 * Cada cambio se audita en su transacción como «Plataforma».
 */
import {
  PAGE_LIMIT_DEFAULT,
  type BusinessStatus,
  type CreateBusinessRequest,
  type CreateBusinessResponse,
  type InviteOwnerResponse,
  type Page,
  type PlatformBusinessDto,
  type PlatformBusinessQuery,
} from '@app/types';
import { normalizeRut } from '@app/utils';
import { apiError } from '../../http/api-error';
import type { PlatformDb, Tx } from '../../infra/database/tenant-db';
import { decodeAuditCursor, encodeAuditCursor } from '../audit/audit-cursor';
import type { AuditEntry, AuditService } from '../audit/audit.service';
import type { BusinessRepository } from '../businesses/business.repository';
import { businessNotFound } from '../businesses/errors';
import type { InvitationRepository } from '../members/invitation.repository';
import type { InvitationIssuer } from '../members/invitation-issuer';
import type { MembershipsService } from '../members/memberships.service';
import type {
  PlatformBusiness,
  PlatformBusinessRepository,
} from './platform-business.repository';

/** Así ve el negocio a quien lo administra desde la plataforma. */
export const PLATFORM_NAME = 'Plataforma';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** @throws {ApiError} 404 `BUSINESS_NOT_FOUND` si no tiene forma de id. */
function parseBusinessId(value: string): string {
  const id = value.toLowerCase();
  if (!UUID.test(id)) throw businessNotFound();
  return id;
}

export function platformActor(operatorId: string | null): AuditEntry['actor'] {
  return { kind: 'platform', userId: operatorId, name: PLATFORM_NAME };
}

function positionOf(cursor: string | undefined) {
  if (cursor === undefined) return null;
  const position = decodeAuditCursor(cursor);
  if (!position) {
    throw apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
      fields: [{ path: 'cursor', message: 'No es un cursor válido.' }],
    });
  }
  return position;
}

const STATUS_CHANGES = {
  suspend: { from: 'active', to: 'suspended', action: 'business.suspended' },
  reactivate: {
    from: 'suspended',
    to: 'active',
    action: 'business.reactivated',
  },
} as const satisfies Record<
  string,
  { from: BusinessStatus; to: BusinessStatus; action: string }
>;

export interface PlatformDependencies {
  readonly db: PlatformDb;
  readonly businesses: PlatformBusinessRepository;
  readonly businessRows: Pick<BusinessRepository, 'lock'>;
  readonly invitations: InvitationRepository;
  readonly issuer: InvitationIssuer;
  readonly memberships: Pick<MembershipsService, 'activeOwners'>;
  readonly audit: Pick<AuditService, 'record'>;
}

export class PlatformService {
  constructor(private readonly deps: PlatformDependencies) {}

  /** @throws {ApiError} 400 `VALIDATION_FAILED` si el cursor no es válido. */
  async list(query: PlatformBusinessQuery): Promise<Page<PlatformBusinessDto>> {
    const { cursor, limit = PAGE_LIMIT_DEFAULT, status, q } = query;
    const after = positionOf(cursor);
    return this.deps.db.run(async (tx) => {
      const rows = await this.deps.businesses.list(tx, {
        status,
        q,
        after,
        // Una de más dice si hay otra página.
        limit: limit + 1,
      });
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: await this.describe(tx, page),
        nextCursor:
          rows.length > limit && last
            ? encodeAuditCursor({ at: last.cursorAt, id: last.id })
            : null,
      };
    });
  }

  /** @throws {ApiError} 404 `BUSINESS_NOT_FOUND`. */
  async get(businessId: string): Promise<PlatformBusinessDto> {
    const id = parseBusinessId(businessId);
    return this.deps.db.run((tx) => this.requireDto(tx, id));
  }

  /**
   * Crea el negocio, sin locales ni módulos, y la invitación de su dueño. El
   * correo se encola después del `COMMIT`.
   *
   * @param operatorId Quien lo crea: queda como autor de la invitación.
   * @throws {ApiError} 400 `INVALID_RUT`.
   */
  async createBusiness(
    operatorId: string,
    { name, rut, ownerEmail }: CreateBusinessRequest,
    requestId: string | null,
  ): Promise<CreateBusinessResponse> {
    const { db, businesses, issuer, audit } = this.deps;
    const normalized = rut ? normalizeRut(rut) : null;
    if (rut && !normalized) {
      throw apiError(400, 'INVALID_RUT', 'El RUT no es válido.');
    }
    const actor = platformActor(operatorId);

    const created = await db.run(async (tx) => {
      const business = await businesses.insert(tx, {
        name,
        rut: normalized,
        createdByUserId: operatorId,
      });
      await audit.record(tx, {
        businessId: business.id,
        actor,
        action: 'business.created',
        entity: 'business',
        entityId: business.id,
        after: { ...business },
        requestId,
      });
      const issued = await issuer.create(
        tx,
        { businessId: business.id, actor, requestId },
        {
          email: ownerEmail,
          roles: ['owner'],
          storeIds: [],
          invitedByUserId: operatorId,
          invitedByName: PLATFORM_NAME,
        },
      );
      return { issued, business: await this.requireDto(tx, business.id) };
    });
    const delivery = await issuer.deliver(
      created.issued,
      created.business,
      PLATFORM_NAME,
    );
    return { business: created.business, delivery };
  }

  /**
   * Suspender deja el negocio en solo lectura y exige un motivo.
   *
   * @throws {ApiError} 400 `REASON_REQUIRED`, 404 `BUSINESS_NOT_FOUND` o 409
   * `INVALID_TRANSITION`.
   */
  async changeStatus(
    operatorId: string,
    businessId: string,
    change: keyof typeof STATUS_CHANGES,
    reason: string | undefined,
    requestId: string,
  ): Promise<PlatformBusinessDto> {
    if (change === 'suspend' && !reason) {
      throw apiError(400, 'REASON_REQUIRED', 'Indica el motivo.');
    }
    const id = parseBusinessId(businessId);
    const { db, businesses, audit } = this.deps;
    const { from, to, action } = STATUS_CHANGES[change];

    return db.run(async (tx) => {
      if (!(await businesses.changeStatus(tx, id, from, to))) {
        if (!(await businesses.find(tx, id))) throw businessNotFound();
        throw apiError(
          409,
          'INVALID_TRANSITION',
          change === 'suspend'
            ? 'El negocio ya está suspendido.'
            : 'El negocio ya está activo.',
        );
      }
      await audit.record(tx, {
        businessId: id,
        actor: platformActor(operatorId),
        action,
        entity: 'business',
        entityId: id,
        before: { status: from },
        after: { status: to },
        reason: reason || null,
        requestId,
      });
      return this.requireDto(tx, id);
    });
  }

  /**
   * Invita a un dueño. Si ya hay una invitación de dueño abierta para ese correo,
   * la reenvía con un token nuevo.
   *
   * @throws {ApiError} 404 `BUSINESS_NOT_FOUND` o 409 `ALREADY_MEMBER` (ya es
   * dueño activo) o `INVITATION_PENDING` sin su id: hay una invitación abierta de
   * otro rol, que la plataforma no puede ver.
   */
  async inviteOwner(
    operatorId: string,
    businessId: string,
    email: string,
    requestId: string,
  ): Promise<InviteOwnerResponse> {
    const id = parseBusinessId(businessId);
    const { db, businesses, businessRows, invitations, issuer, memberships } =
      this.deps;
    const actor = platformActor(operatorId);

    const sent = await db.run(async (tx) => {
      // La misma fila que bloquean las escrituras del negocio.
      await businessRows.lock(tx, id);
      const business = await businesses.find(tx, id);
      if (!business) throw businessNotFound();
      const owners = await memberships.activeOwners(tx, [id]);
      if (owners.some((owner) => owner.email === email)) {
        throw apiError(
          409,
          'ALREADY_MEMBER',
          'Esa persona ya es dueña del negocio.',
        );
      }
      const issue = { businessId: id, actor, requestId };
      const open = await invitations.findOpenByEmail(tx, id, email);
      const issued = open
        ? await issuer.resend(tx, issue, open)
        : await issuer.create(tx, issue, {
            email,
            roles: ['owner'],
            storeIds: [],
            invitedByUserId: operatorId,
            invitedByName: PLATFORM_NAME,
          });
      return { issued, business };
    });
    const delivery = await issuer.deliver(
      sent.issued,
      sent.business,
      PLATFORM_NAME,
    );
    const { invitation } = sent.issued;
    return {
      invitationId: invitation.id,
      expiresAt: invitation.expiresAt.toISOString(),
      delivery,
    };
  }

  private async requireDto(
    tx: Tx,
    businessId: string,
  ): Promise<PlatformBusinessDto> {
    const business = await this.deps.businesses.find(tx, businessId);
    if (!business) throw businessNotFound();
    const [dto] = await this.describe(tx, [business]);
    return dto!;
  }

  /** Agrega a cada negocio la situación de su dueño, con dos consultas. */
  private async describe(
    tx: Tx,
    rows: readonly PlatformBusiness[],
  ): Promise<PlatformBusinessDto[]> {
    const ids = rows.map(({ id }) => id);
    const owners = await this.deps.memberships.activeOwners(tx, ids);
    const open = await this.deps.invitations.listOpenOwnerInvitations(tx, ids);

    return rows.map(({ id, name, rut, status, createdAt }) => {
      const active = owners.find((owner) => owner.businessId === id);
      const invitation = open.find((item) => item.businessId === id);
      let owner: PlatformBusinessDto['owner'] = {
        state: 'none',
        email: null,
        name: null,
      };
      if (active) {
        owner = { state: 'active', email: active.email, name: active.name };
      } else if (invitation) {
        owner = {
          state: invitation.expired ? 'invitation_expired' : 'invited',
          email: invitation.email,
          name: null,
        };
      }
      return {
        id,
        name,
        rut,
        status,
        createdAt: createdAt.toISOString(),
        owner,
      };
    });
  }
}
