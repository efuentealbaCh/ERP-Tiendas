import type {
  AuditAction,
  AuditActorKind,
  AuditEntity,
  BusinessStatus,
  ItemKind,
  ModuleKey,
  OneTimeTokenPurpose,
  ProductUnit,
  Role,
  TaxRate,
} from '@app/types';
import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});
const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`uuidv7()`);
const time = (name: string) => timestamp(name, { withTimezone: true });
const created = () => time('created_at').notNull().defaultNow();
const updated = () => time('updated_at').notNull().defaultNow();

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordChangedAt: time('password_changed_at'),
  emailVerifiedAt: time('email_verified_at'),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  active: boolean('active').notNull().default(true),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  createdAt: created(),
  updatedAt: updated(),
});
export const businesses = pgTable('businesses', {
  id: id(),
  name: text('name').notNull(),
  rut: text('rut'),
  status: text('status').$type<BusinessStatus>().notNull().default('active'),
  statusChangedAt: time('status_changed_at'),
  createdByUserId: uuid('created_by_user_id').references(() => users.id),
  logoKey: text('logo_key'),
  revision: integer('revision').notNull().default(1),
  createdAt: created(),
  updatedAt: updated(),
});
export const stores = pgTable('stores', {
  id: id(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  address: text('address'),
  timezone: text('timezone').notNull().default('America/Santiago'),
  active: boolean('active').notNull().default(true),
  revision: integer('revision').notNull().default(1),
  createdAt: created(),
  updatedAt: updated(),
});
export const memberships = pgTable('memberships', {
  id: id(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  roles: text('roles').array().$type<Role[]>().notNull(),
  storeIds: uuid('store_ids')
    .array()
    .notNull()
    .default(sql`'{}'`),
  active: boolean('active').notNull().default(true),
  deactivatedAt: time('deactivated_at'),
  revision: integer('revision').notNull().default(1),
  createdAt: created(),
  updatedAt: updated(),
});
export const invitations = pgTable('invitations', {
  id: id(),
  businessId: uuid('business_id')
    .notNull()
    .references(() => businesses.id),
  email: text('email').notNull(),
  roles: text('roles').array().$type<Role[]>().notNull(),
  storeIds: uuid('store_ids')
    .array()
    .notNull()
    .default(sql`'{}'`),
  tokenHash: bytea('token_hash').notNull(),
  expiresAt: time('expires_at').notNull(),
  sentCount: integer('sent_count').notNull().default(1),
  lastSentAt: time('last_sent_at').notNull(),
  invitedByUserId: uuid('invited_by_user_id')
    .notNull()
    .references(() => users.id),
  invitedByName: text('invited_by_name').notNull(),
  acceptedAt: time('accepted_at'),
  acceptedUserId: uuid('accepted_user_id').references(() => users.id),
  revokedAt: time('revoked_at'),
  revokedByUserId: uuid('revoked_by_user_id').references(() => users.id),
  createdAt: created(),
  updatedAt: updated(),
});
export const memberPins = pgTable(
  'member_pins',
  {
    businessId: uuid('business_id').notNull(),
    storeId: uuid('store_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    pinHash: text('pin_hash').notNull(),
    failedAttempts: smallint('failed_attempts').notNull().default(0),
    lockedAt: time('locked_at'),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.storeId, t.membershipId] })],
);
export const businessModules = pgTable(
  'business_modules',
  {
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id),
    module: text('module').$type<ModuleKey>().notNull(),
    enabled: boolean('enabled').notNull(),
    createdAt: created(),
    updatedAt: updated(),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.module] })],
);
export const sessions = pgTable('sessions', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: time('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: created(),
  updatedAt: updated(),
  lastUsedAt: time('last_used_at').notNull().defaultNow(),
  idleExpiresAt: time('idle_expires_at'),
  absoluteExpiresAt: time('absolute_expires_at'),
  revokedAt: time('revoked_at'),
  revokedReason: text('revoked_reason'),
  actingBusinessId: uuid('acting_business_id'),
  actingStoreId: uuid('acting_store_id'),
  actingMembershipId: uuid('acting_membership_id'),
  actingSince: time('acting_since'),
});
export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text('scope'),
    idToken: text('id_token'),
    password: text('password'),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [unique().on(t.providerId, t.accountId), index().on(t.userId)],
);
export const verifications = pgTable('verifications', {
  id: id(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: time('expires_at').notNull(),
  createdAt: created(),
  updatedAt: updated(),
});
export const oneTimeTokens = pgTable('one_time_tokens', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose').$type<OneTimeTokenPurpose>().notNull(),
  tokenHash: bytea('token_hash').notNull(),
  expiresAt: time('expires_at').notNull(),
  usedAt: time('used_at'),
  createdAt: created(),
});
export const auditLog = pgTable('audit_log', {
  id: id(),
  businessId: uuid('business_id').references(() => businesses.id),
  storeId: uuid('store_id'),
  actingStoreId: uuid('acting_store_id'),
  at: time('at').notNull().defaultNow(),
  actorKind: text('actor_kind').$type<AuditActorKind>().notNull(),
  actorUserId: uuid('actor_user_id'),
  actorName: text('actor_name').notNull(),
  authorizedByUserId: uuid('authorized_by_user_id'),
  authorizedByName: text('authorized_by_name'),
  action: text('action').$type<AuditAction>().notNull(),
  entity: text('entity').$type<AuditEntity>().notNull(),
  entityId: uuid('entity_id'),
  before: jsonb('before').$type<Record<string, unknown>>(),
  after: jsonb('after').$type<Record<string, unknown>>(),
  reason: text('reason'),
  requestId: text('request_id'),
});

/**
 * Generated by PostgreSQL from `name_key` (D10): read for order and cursors,
 * never written. Never null, because `name_key` is not.
 */
const sortKey = () =>
  text('sort_key')
    .notNull()
    .generatedAlwaysAs(sql`replace(name_key, 'ñ', E'n\x7F')`);
const businessId = () =>
  uuid('business_id')
    .notNull()
    .references(() => businesses.id);

export const categories = pgTable('categories', {
  id: id(),
  businessId: businessId(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  sortKey: sortKey(),
  active: boolean('active').notNull().default(true),
  revision: integer('revision').notNull().default(1),
  createdAt: created(),
  updatedAt: updated(),
});
export const catalogItems = pgTable('catalog_items', {
  id: id(),
  businessId: businessId(),
  kind: text('kind').$type<ItemKind>().notNull(),
  categoryId: uuid('category_id'),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  sortKey: sortKey(),
  price: integer('price'),
  taxRate: smallint('tax_rate').$type<TaxRate>().notNull().default(19),
  currency: text('currency').$type<'CLP'>().notNull().default('CLP'),
  active: boolean('active').notNull().default(true),
  sku: text('sku'),
  unit: text('unit').$type<ProductUnit>(),
  minStock: integer('min_stock'),
  cost: integer('cost'),
  tracksExpiry: boolean('tracks_expiry'),
  durationMinutes: smallint('duration_minutes'),
  bufferBeforeMinutes: smallint('buffer_before_minutes'),
  bufferAfterMinutes: smallint('buffer_after_minutes'),
  requiresDeposit: boolean('requires_deposit'),
  restrictedSale: boolean('restricted_sale').notNull().default(false),
  photoKey: text('photo_key'),
  revision: integer('revision').notNull().default(1),
  createdAt: created(),
  updatedAt: updated(),
});
export const itemBarcodes = pgTable(
  'item_barcodes',
  {
    businessId: uuid('business_id').notNull(),
    code: text('code').notNull(),
    itemId: uuid('item_id').notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.code] })],
);
export const storePrices = pgTable(
  'store_prices',
  {
    businessId: uuid('business_id').notNull(),
    storeId: uuid('store_id').notNull(),
    itemId: uuid('item_id').notNull(),
    price: integer('price').notNull(),
    currency: text('currency').$type<'CLP'>().notNull().default('CLP'),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.storeId, t.itemId] })],
);
export const priceHistory = pgTable('price_history', {
  id: id(),
  businessId: businessId(),
  itemId: uuid('item_id').notNull(),
  storeId: uuid('store_id'),
  kind: text('kind')
    .$type<'catalog' | 'store_set' | 'store_removed'>()
    .notNull(),
  price: integer('price'),
  taxRate: smallint('tax_rate').$type<TaxRate>(),
  cost: integer('cost'),
  currency: text('currency').$type<'CLP'>().notNull().default('CLP'),
  changedAt: time('changed_at').notNull().defaultNow(),
  actorUserId: uuid('actor_user_id'),
  actorName: text('actor_name').notNull(),
});
