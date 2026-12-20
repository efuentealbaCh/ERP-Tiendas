/**
 * Registro de auditoría (diseño de la fase 1, sección 10). Quien hace un cambio
 * auditado llama a `record` con la misma transacción: si el cambio se deshace,
 * el registro también, y ningún cambio queda guardado sin él.
 */
import {
  AUDIT_ALLOWED_FIELDS,
  type AuditAction,
  type AuditActorKind,
  type AuditEntity,
} from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import { AuditRepository } from './audit.repository';

/** Estado de una entidad. Se puede pasar entero: lo no permitido se descarta. */
export type AuditSnapshot = Readonly<Record<string, unknown>>;

export interface AuditEntry {
  /** `null` solo en eventos de plataforma sin negocio. */
  readonly businessId: string | null;
  readonly storeId?: string | null;
  readonly actor: {
    readonly kind: AuditActorKind;
    readonly userId: string | null;
    /** Copia del nombre; para el operador, «Plataforma». */
    readonly name: string;
    /** El local del dispositivo cuando un miembro actúa con su PIN (D4). */
    readonly actingStoreId?: string | null;
  };
  readonly authorizedBy?: {
    readonly userId: string;
    readonly name: string;
  } | null;
  readonly action: AuditAction;
  readonly entity: AuditEntity;
  readonly entityId?: string | null;
  /**
   * Con `before` y `after`, solo se guardan los campos que cambiaron. Con uno
   * solo, todos sus campos permitidos.
   */
  readonly before?: AuditSnapshot | null;
  readonly after?: AuditSnapshot | null;
  readonly reason?: string | null;
  readonly requestId?: string | null;
}

/**
 * Un campo permitido con un valor que podría esconder datos no permitidos (un
 * objeto anidado). Es un error de programación y deshace la transacción.
 */
export class InvalidAuditValueError extends Error {
  override readonly name = 'InvalidAuditValueError';
}

type AuditValue = string | number | boolean | null | readonly string[];

/** @throws {InvalidAuditValueError} El mensaje nombra el campo, nunca el valor. */
function auditValue(field: string, value: unknown): AuditValue {
  if (value instanceof Date) return value.toISOString();
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return [...(value as string[])];
  }
  throw new InvalidAuditValueError(`Unsupported value in the field ${field}`);
}

/** Deja solo los campos de `AUDIT_ALLOWED_FIELDS` presentes en `snapshot`. */
function allowedFields(
  entity: AuditEntity,
  snapshot: AuditSnapshot | null | undefined,
): Record<string, AuditValue> {
  const kept: Record<string, AuditValue> = {};
  if (!snapshot) return kept;
  for (const field of AUDIT_ALLOWED_FIELDS[entity]) {
    if (Object.hasOwn(snapshot, field) && snapshot[field] !== undefined) {
      kept[field] = auditValue(field, snapshot[field]);
    }
  }
  return kept;
}

const orNull = (fields: Record<string, AuditValue>) =>
  Object.keys(fields).length > 0 ? fields : null;

/**
 * El miembro que hace un cambio, como queda en el registro. Con un cajero
 * activo, ese cajero y el local del dispositivo (D4).
 */
export function memberActor(member: {
  readonly userId: string;
  readonly actorName: string;
  readonly acting?: boolean;
  readonly session?: { readonly acting: { readonly storeId: string } | null };
}): AuditEntry['actor'] {
  return {
    kind: 'member',
    userId: member.userId,
    name: member.actorName,
    actingStoreId: member.acting
      ? (member.session?.acting?.storeId ?? null)
      : null,
  };
}

/** @param repository Donde se insertan las filas. */
export function makeAuditService(repository: Pick<AuditRepository, 'insert'>) {
  /**
   * Guarda una entrada en la transacción del cambio. No consulta si algo cambió:
   * quien llama decide si hubo un cambio que registrar.
   *
   * @param tx Transacción de `TenantDb.run` del mismo negocio, o de `PlatformDb`.
   * Un campo permitido con un objeto es un defecto (`InvalidAuditValueError`).
   */
  const record = Effect.fn('AuditService.record')(function* (
    tx: Tx,
    entry: AuditEntry,
  ) {
    const before = allowedFields(entry.entity, entry.before);
    const after = allowedFields(entry.entity, entry.after);

    if (entry.before && entry.after) {
      for (const field of Object.keys(before)) {
        if (
          Object.hasOwn(after, field) &&
          JSON.stringify(before[field]) === JSON.stringify(after[field])
        ) {
          delete before[field];
          delete after[field];
        }
      }
    }

    yield* dbEffect(() =>
      repository.insert(tx, {
        businessId: entry.businessId,
        storeId: entry.storeId ?? null,
        actorKind: entry.actor.kind,
        actorUserId: entry.actor.userId,
        actorName: entry.actor.name,
        actingStoreId: entry.actor.actingStoreId ?? null,
        authorizedByUserId: entry.authorizedBy?.userId ?? null,
        authorizedByName: entry.authorizedBy?.name ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: orNull(before),
        after: orNull(after),
        reason: entry.reason ?? null,
        requestId: entry.requestId ?? null,
      }),
    );
  });

  return { record };
}

export class AuditService extends Context.Service<AuditService>()(
  '@app/api/AuditService',
  { make: Effect.sync(() => makeAuditService(new AuditRepository())) },
) {
  static readonly layer = Layer.effect(this, this.make);
}
