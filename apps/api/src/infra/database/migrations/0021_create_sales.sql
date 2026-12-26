-- Sales and their lines, brought forward from phase 4 for the dashboard. The api
-- only reads them: phase 4 adds register sessions, payments, discounts and
-- documents, and the write privileges.
CREATE TABLE sales (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid        NOT NULL REFERENCES businesses (id),
  store_id    uuid        NOT NULL,
  customer_id uuid,
  sold_at     timestamptz NOT NULL DEFAULT now(),
  -- A voided sale is counted but never summed.
  status      text        NOT NULL DEFAULT 'completed',
  net         integer     NOT NULL,
  tax         integer     NOT NULL,
  -- VAT included.
  total       integer     NOT NULL,
  currency    text        NOT NULL DEFAULT 'CLP',
  -- Target of the composite foreign key (business_id, sale_id).
  CONSTRAINT sales_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT sales_store_fkey
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id),
  CONSTRAINT sales_customer_fkey
    FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT sales_status_check CHECK (status IN ('completed', 'voided')),
  CONSTRAINT sales_amounts_check CHECK (net >= 0 AND tax >= 0 AND total = net + tax),
  CONSTRAINT sales_currency_check CHECK (currency = 'CLP')
);

CREATE INDEX sales_store_sold_at_idx ON sales (business_id, store_id, sold_at);

-- Snapshots of the item at the time of the sale.
CREATE TABLE sale_lines (
  id          uuid     PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid     NOT NULL REFERENCES businesses (id),
  sale_id     uuid     NOT NULL,
  item_id     uuid     NOT NULL,
  name        text     NOT NULL,
  -- Null for a service.
  unit        text,
  -- In the base unit (units, grams, milliliters).
  quantity    integer  NOT NULL,
  -- VAT included, per sales unit.
  unit_price  integer  NOT NULL,
  tax_rate    smallint NOT NULL,
  -- Net, per sales unit; null when it was unknown.
  cost        integer,
  -- VAT included.
  total       integer  NOT NULL,
  CONSTRAINT sale_lines_sale_fkey
    FOREIGN KEY (business_id, sale_id) REFERENCES sales (business_id, id),
  CONSTRAINT sale_lines_item_fkey
    FOREIGN KEY (business_id, item_id) REFERENCES catalog_items (business_id, id),
  CONSTRAINT sale_lines_unit_check CHECK (unit IN ('unit', 'kg', 'l')),
  CONSTRAINT sale_lines_quantity_check CHECK (quantity > 0),
  CONSTRAINT sale_lines_tax_rate_check CHECK (tax_rate IN (0, 19)),
  CONSTRAINT sale_lines_amounts_check
    CHECK (unit_price >= 0 AND cost >= 0 AND total >= 0)
);

CREATE INDEX sale_lines_sale_idx ON sale_lines (business_id, sale_id);

ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sales TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON sales TO erp_app;

ALTER TABLE sale_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sale_lines TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON sale_lines TO erp_app;
