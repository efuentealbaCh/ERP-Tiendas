-- Products and services (phase 2 design, section 3.3). Only deactivated, never
-- deleted. The kind never changes, so the api has no privilege to update it.
CREATE TABLE catalog_items (
  id                    uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id           uuid        NOT NULL REFERENCES businesses (id),
  kind                  text        NOT NULL,
  category_id           uuid,
  name                  text        NOT NULL,
  -- nameKey(name), computed by the api.
  name_key              text        NOT NULL,
  -- Alphabetical order with ñ after n (D10); the api only reads it.
  sort_key              text COLLATE "C" GENERATED ALWAYS AS (replace(name_key, 'ñ', E'n\x7F')) STORED,
  -- VAT included; null only for a service priced on request.
  price                 integer,
  tax_rate              smallint    NOT NULL DEFAULT 19,
  currency              text        NOT NULL DEFAULT 'CLP',
  active                boolean     NOT NULL DEFAULT true,
  sku                   text,
  unit                  text,
  -- In the base unit (units, grams, milliliters).
  min_stock             integer,
  -- Net, per sales unit.
  cost                  integer,
  tracks_expiry         boolean,
  duration_minutes      smallint,
  buffer_before_minutes smallint,
  buffer_after_minutes  smallint,
  requires_deposit      boolean,
  -- Unused until open decision 4 is settled (T4.0).
  restricted_sale       boolean     NOT NULL DEFAULT false,
  photo_key             text,
  revision              int         NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  -- Target of the composite foreign keys (business_id, item_id).
  CONSTRAINT catalog_items_business_id_id_key UNIQUE (business_id, id),
  -- Items without a category form one group (D7).
  CONSTRAINT catalog_items_name_key
    UNIQUE NULLS NOT DISTINCT (business_id, kind, category_id, name_key),
  CONSTRAINT catalog_items_business_id_sku_key UNIQUE (business_id, sku),
  CONSTRAINT catalog_items_category_fkey
    FOREIGN KEY (business_id, category_id) REFERENCES categories (business_id, id),
  CONSTRAINT catalog_items_kind_check CHECK (kind IN ('product', 'service')),
  CONSTRAINT catalog_items_name_check CHECK (char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT catalog_items_name_key_check CHECK (name_key <> ''),
  CONSTRAINT catalog_items_price_check CHECK (price BETWEEN 0 AND 999999999),
  CONSTRAINT catalog_items_tax_rate_check CHECK (tax_rate IN (0, 19)),
  CONSTRAINT catalog_items_currency_check CHECK (currency = 'CLP'),
  CONSTRAINT catalog_items_sku_check CHECK (sku ~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'),
  CONSTRAINT catalog_items_unit_check CHECK (unit IN ('unit', 'kg', 'l')),
  CONSTRAINT catalog_items_min_stock_check CHECK (min_stock >= 0),
  CONSTRAINT catalog_items_cost_check CHECK (cost BETWEEN 0 AND 999999999),
  CONSTRAINT catalog_items_duration_check CHECK (duration_minutes BETWEEN 1 AND 1440),
  CONSTRAINT catalog_items_buffers_check CHECK (
    buffer_before_minutes BETWEEN 0 AND 240 AND buffer_after_minutes BETWEEN 0 AND 240
  ),
  -- The key cannot point to another business's objects.
  CONSTRAINT catalog_items_photo_key_check CHECK (
    starts_with(photo_key, 'businesses/' || business_id::text || '/catalog/')
    AND photo_key ~ '^businesses/[0-9a-f-]{36}/catalog/[A-Za-z0-9_-]{22}$'
  ),
  -- Each kind with its columns and the other kind's columns null.
  CONSTRAINT catalog_items_kind_fields_check CHECK (
    (kind = 'product'
       AND price IS NOT NULL AND unit IS NOT NULL AND min_stock IS NOT NULL
       AND tracks_expiry IS NOT NULL
       AND duration_minutes IS NULL AND buffer_before_minutes IS NULL
       AND buffer_after_minutes IS NULL AND requires_deposit IS NULL)
    OR
    (kind = 'service'
       AND duration_minutes IS NOT NULL AND buffer_before_minutes IS NOT NULL
       AND buffer_after_minutes IS NOT NULL AND requires_deposit IS NOT NULL
       AND sku IS NULL AND unit IS NULL AND min_stock IS NULL AND cost IS NULL
       AND tracks_expiry IS NULL AND restricted_sale = false)
  )
);

CREATE INDEX catalog_items_business_sort_idx
  ON catalog_items (business_id, sort_key, id);
CREATE INDEX catalog_items_business_kind_sort_idx
  ON catalog_items (business_id, kind, sort_key, id);
CREATE INDEX catalog_items_business_category_sort_idx
  ON catalog_items (business_id, category_id, sort_key, id);

ALTER TABLE catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON catalog_items TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

-- No kind (D15), currency, business_id or restricted_sale (D2: granted when
-- T4.0 uses it; inserts leave it false).
GRANT SELECT,
  INSERT (business_id, kind, category_id, name, name_key, price, tax_rate,
          sku, unit, min_stock, cost, tracks_expiry, duration_minutes,
          buffer_before_minutes, buffer_after_minutes, requires_deposit,
          photo_key),
  UPDATE (category_id, name, name_key, price, tax_rate, active, sku, unit,
          min_stock, cost, tracks_expiry, duration_minutes,
          buffer_before_minutes, buffer_after_minutes, requires_deposit,
          photo_key, revision, updated_at)
  ON catalog_items TO erp_app;
