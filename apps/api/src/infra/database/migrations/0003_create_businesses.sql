-- The tenant (phase 1 design, section 3.3). It has no business_id: it is
-- isolated by its own id. The read of a person's businesses before one is chosen
-- (policy member_read) needs memberships and is created in 0005.
CREATE TABLE businesses (
  id                 uuid        PRIMARY KEY DEFAULT uuidv7(),
  name               text        NOT NULL,
  -- Normalized (12345678-9); the api verifies the check digit. Not unique.
  rut                text,
  status             text        NOT NULL DEFAULT 'active',
  status_changed_at  timestamptz,
  -- The platform operator who created it.
  created_by_user_id uuid        REFERENCES users (id),
  revision           int         NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT businesses_name_check CHECK (char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT businesses_rut_check CHECK (rut ~ '^[1-9][0-9]{0,7}-[0-9K]$'),
  CONSTRAINT businesses_status_check CHECK (status IN ('active', 'suspended'))
);

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON businesses TO erp_app
  USING      (id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.business_id', true), '')::uuid);
CREATE POLICY platform_all ON businesses TO erp_platform
  USING (true) WITH CHECK (true);

-- erp_app cannot create a business or change its status. Nobody deletes one.
GRANT SELECT, UPDATE (name, rut, revision, updated_at) ON businesses TO erp_app;
GRANT SELECT,
  INSERT (name, rut, created_by_user_id),
  UPDATE (status, status_changed_at, revision, updated_at)
  ON businesses TO erp_platform;
