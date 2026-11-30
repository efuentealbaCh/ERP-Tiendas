-- Who belongs to each business, with which roles and in which stores (phase 1
-- design, section 3.4). Also creates the read of a person's businesses before
-- one is chosen, which depends on this table.
CREATE TABLE memberships (
  id             uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id    uuid        NOT NULL REFERENCES businesses (id),
  user_id        uuid        NOT NULL REFERENCES users (id),
  -- The api stores them sorted and without repetitions.
  roles          text[]      NOT NULL,
  -- Empty means every store. The api checks that each one is of the business.
  store_ids      uuid[]      NOT NULL DEFAULT '{}',
  active         boolean     NOT NULL DEFAULT true,
  deactivated_at timestamptz,
  revision       int         NOT NULL DEFAULT 1,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT memberships_business_id_user_id_key UNIQUE (business_id, user_id),
  -- Target of the composite foreign keys (business_id, membership_id).
  CONSTRAINT memberships_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT memberships_roles_check CHECK (
    cardinality(roles) BETWEEN 1 AND 6
    AND roles <@ ARRAY['owner', 'manager', 'cashier', 'stock', 'reception', 'professional']),
  CONSTRAINT memberships_store_ids_check CHECK (array_position(store_ids, NULL) IS NULL)
);

-- The businesses of a person, also used by the policy member_read.
CREATE INDEX memberships_user_id_active_idx ON memberships (user_id) WHERE active;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON memberships TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
-- Reading by person only works without a business, so the two never add up.
CREATE POLICY own_memberships ON memberships FOR SELECT TO erp_app
  USING (nullif(current_setting('app.business_id', true), '')::uuid IS NULL
         AND user_id = nullif(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY platform_owners ON memberships FOR SELECT TO erp_platform
  USING ('owner' = ANY (roles));

CREATE POLICY member_read ON businesses FOR SELECT TO erp_app
  USING (nullif(current_setting('app.business_id', true), '')::uuid IS NULL
         AND id IN (SELECT m.business_id FROM memberships m
                    WHERE m.user_id = nullif(current_setting('app.user_id', true), '')::uuid
                      AND m.active));

GRANT SELECT, INSERT,
  UPDATE (roles, store_ids, active, deactivated_at, revision, updated_at)
  ON memberships TO erp_app;
GRANT SELECT ON memberships TO erp_platform;
