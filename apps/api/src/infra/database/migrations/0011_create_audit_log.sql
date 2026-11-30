-- Audit log (phase 1 design, section 3.4): who did what, when, and who
-- authorized it. Insert-only, for the applications by their privileges and for
-- everyone else, table owner included, by triggers.
CREATE TABLE audit_log (
  id                     uuid        PRIMARY KEY DEFAULT uuidv7(),
  -- Null only for platform events that belong to no business.
  business_id            uuid        REFERENCES businesses (id),
  -- Null when the change belongs to no store.
  store_id               uuid,
  at                     timestamptz NOT NULL DEFAULT now(),
  actor_kind             text        NOT NULL,
  -- No foreign key: history must never block anonymizing an account.
  actor_user_id          uuid,
  -- Names are copies, so history survives later changes.
  actor_name             text        NOT NULL,
  authorized_by_user_id  uuid,
  authorized_by_name     text,
  action                 text        NOT NULL,
  entity                 text        NOT NULL,
  entity_id              uuid,
  -- Only the allow-listed fields of each entity; the api filters them.
  before                 jsonb,
  after                  jsonb,
  reason                 text,
  request_id             text,
  CONSTRAINT audit_log_store_fkey
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id),
  -- A partly null composite foreign key is not checked.
  CONSTRAINT audit_log_store_needs_business_check
    CHECK (store_id IS NULL OR business_id IS NOT NULL),
  CONSTRAINT audit_log_actor_kind_check
    CHECK (actor_kind IN ('member', 'platform', 'system')),
  CONSTRAINT audit_log_authorized_by_check
    CHECK (num_nonnulls(authorized_by_user_id, authorized_by_name) IN (0, 2)),
  CONSTRAINT audit_log_action_check CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  CONSTRAINT audit_log_reason_check CHECK (char_length(reason) <= 500),
  CONSTRAINT audit_log_request_id_check CHECK (char_length(request_id) <= 64)
);

CREATE INDEX audit_log_business_at_idx ON audit_log (business_id, at DESC, id DESC);
CREATE INDEX audit_log_store_at_idx ON audit_log (business_id, store_id, at DESC, id DESC)
  WHERE store_id IS NOT NULL;
CREATE INDEX audit_log_entity_idx ON audit_log (business_id, entity, entity_id, at DESC);

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON audit_log FOR SELECT TO erp_app
  USING (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
CREATE POLICY tenant_insert ON audit_log FOR INSERT TO erp_app
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
-- The platform cannot forge entries attributed to a member of a business.
CREATE POLICY platform_insert ON audit_log FOR INSERT TO erp_platform
  WITH CHECK (actor_kind IN ('platform', 'system'));

-- The platform cannot read, so its inserts must not use RETURNING.
GRANT SELECT, INSERT ON audit_log TO erp_app;
GRANT INSERT ON audit_log TO erp_platform;

CREATE FUNCTION audit_log_reject_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only: % is not allowed', TG_OP;
END
$$;

-- A row trigger never sees TRUNCATE, so it needs its own statement trigger.
CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_reject_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_reject_change();
