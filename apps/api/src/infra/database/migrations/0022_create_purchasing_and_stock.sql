-- Suppliers, stock receipts and stock, brought forward from phases 3 and 5 for
-- the dashboard. The api only reads them: those phases add stock movements and
-- the write privileges.
CREATE TABLE suppliers (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid        NOT NULL REFERENCES businesses (id),
  name        text        NOT NULL,
  -- nameKey(name), computed by the api.
  name_key    text        NOT NULL,
  rut         text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  -- Target of the composite foreign key (business_id, supplier_id).
  CONSTRAINT suppliers_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT suppliers_business_id_name_key_key UNIQUE (business_id, name_key),
  CONSTRAINT suppliers_name_check CHECK (char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT suppliers_name_key_check CHECK (name_key <> ''),
  CONSTRAINT suppliers_rut_check CHECK (rut ~ '^[1-9][0-9]{0,7}-[0-9K]$')
);

CREATE TABLE stock_receipts (
  id              uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id     uuid        NOT NULL REFERENCES businesses (id),
  store_id        uuid        NOT NULL,
  supplier_id     uuid        NOT NULL,
  -- Number of the supplier's invoice or delivery note.
  document_number text,
  -- Null: draft, not a purchase yet.
  confirmed_at    timestamptz,
  net             integer     NOT NULL,
  tax             integer     NOT NULL,
  -- VAT included: what the supplier charged, comparable with sales.total.
  total           integer     NOT NULL,
  currency        text        NOT NULL DEFAULT 'CLP',
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- Target of the composite foreign key (business_id, receipt_id).
  CONSTRAINT stock_receipts_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT stock_receipts_store_fkey
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id),
  CONSTRAINT stock_receipts_supplier_fkey
    FOREIGN KEY (business_id, supplier_id) REFERENCES suppliers (business_id, id),
  CONSTRAINT stock_receipts_amounts_check
    CHECK (net >= 0 AND tax >= 0 AND total = net + tax),
  CONSTRAINT stock_receipts_currency_check CHECK (currency = 'CLP')
);

CREATE INDEX stock_receipts_store_confirmed_at_idx
  ON stock_receipts (business_id, store_id, confirmed_at);

CREATE TABLE stock_receipt_lines (
  id          uuid    PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid    NOT NULL REFERENCES businesses (id),
  receipt_id  uuid    NOT NULL,
  item_id     uuid    NOT NULL,
  -- In the base unit (units, grams, milliliters).
  quantity    integer NOT NULL,
  -- Net, per sales unit.
  unit_cost   integer NOT NULL,
  -- Per line: two receipts of the same product may expire on different days.
  expires_on  date,
  CONSTRAINT stock_receipt_lines_receipt_fkey
    FOREIGN KEY (business_id, receipt_id) REFERENCES stock_receipts (business_id, id),
  CONSTRAINT stock_receipt_lines_item_fkey
    FOREIGN KEY (business_id, item_id) REFERENCES catalog_items (business_id, id),
  CONSTRAINT stock_receipt_lines_quantity_check CHECK (quantity > 0),
  CONSTRAINT stock_receipt_lines_unit_cost_check CHECK (unit_cost >= 0)
);

CREATE INDEX stock_receipt_lines_receipt_idx
  ON stock_receipt_lines (business_id, receipt_id);

-- Quantity may be negative: a sale is never blocked by a wrong count.
CREATE TABLE stock_levels (
  business_id uuid        NOT NULL REFERENCES businesses (id),
  store_id    uuid        NOT NULL,
  item_id     uuid        NOT NULL,
  -- In the base unit (units, grams, milliliters).
  quantity    integer     NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, store_id, item_id),
  CONSTRAINT stock_levels_store_fkey
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id),
  CONSTRAINT stock_levels_item_fkey
    FOREIGN KEY (business_id, item_id) REFERENCES catalog_items (business_id, id)
);

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON suppliers TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON suppliers TO erp_app;

ALTER TABLE stock_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_receipts TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON stock_receipts TO erp_app;

ALTER TABLE stock_receipt_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_receipt_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_receipt_lines TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON stock_receipt_lines TO erp_app;

ALTER TABLE stock_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_levels FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_levels TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON stock_levels TO erp_app;
