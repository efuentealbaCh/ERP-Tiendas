-- Modules a business turned on (phase 1 design, section 3.4). No row means off.
-- The platform has no access.
CREATE TABLE business_modules (
  business_id        uuid        NOT NULL REFERENCES businesses (id),
  module             text        NOT NULL,
  enabled            boolean     NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id uuid        REFERENCES users (id),
  CONSTRAINT business_modules_pkey PRIMARY KEY (business_id, module),
  CONSTRAINT business_modules_module_check CHECK (module IN ('inventory', 'pos', 'agenda'))
);

ALTER TABLE business_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_modules FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON business_modules TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE (enabled, updated_at, updated_by_user_id)
  ON business_modules TO erp_app;
