-- Catalog categories (phase 2 design, section 3.2). Only deactivated, never
-- deleted: items keep pointing to them.
CREATE TABLE categories (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid        NOT NULL REFERENCES businesses (id),
  name        text        NOT NULL,
  -- nameKey(name), computed by the api.
  name_key    text        NOT NULL,
  -- Alphabetical order with ñ after n (D10); the api only reads it.
  sort_key    text COLLATE "C" GENERATED ALWAYS AS (replace(name_key, 'ñ', E'n\x7F')) STORED,
  active      boolean     NOT NULL DEFAULT true,
  revision    int         NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  -- Target of the composite foreign keys (business_id, category_id).
  CONSTRAINT categories_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT categories_business_id_name_key_key UNIQUE (business_id, name_key),
  CONSTRAINT categories_name_check CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT categories_name_key_check CHECK (name_key <> '')
);

CREATE INDEX categories_business_sort_idx ON categories (business_id, sort_key, id);

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON categories TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

GRANT SELECT, INSERT,
  UPDATE (name, name_key, active, revision, updated_at)
  ON categories TO erp_app;
