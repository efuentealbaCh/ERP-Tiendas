-- Stores of a business (phase 1 design, section 3.4). They are never deleted:
-- memberships and invitations keep their ids in arrays, which cannot have a
-- foreign key. The platform has no access.
CREATE TABLE stores (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid        NOT NULL REFERENCES businesses (id),
  name        text        NOT NULL,
  -- nameKey(name), computed by the api. Inactive stores keep their name.
  name_key    text        NOT NULL,
  address     text,
  timezone    text        NOT NULL DEFAULT 'America/Santiago',
  active      boolean     NOT NULL DEFAULT true,
  revision    int         NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  -- Target of the composite foreign keys (business_id, store_id).
  CONSTRAINT stores_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT stores_business_id_name_key_key UNIQUE (business_id, name_key),
  CONSTRAINT stores_name_check CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT stores_name_key_check CHECK (name_key <> ''),
  CONSTRAINT stores_address_check CHECK (char_length(address) <= 200),
  CONSTRAINT stores_timezone_check CHECK (char_length(timezone) <= 64)
);

ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE stores FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stores TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

GRANT SELECT, INSERT,
  UPDATE (name, name_key, address, timezone, active, revision, updated_at)
  ON stores TO erp_app;
