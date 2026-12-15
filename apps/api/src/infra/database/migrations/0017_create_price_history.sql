-- Price ledger (phase 2 design, section 3.6, D22): each row is the price after
-- a change, written in the same transaction as the change and its audit entry.
-- Insert-only; it feeds the accounting export of phase 7.
CREATE TABLE price_history (
  id            uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id   uuid        NOT NULL REFERENCES businesses (id),
  item_id       uuid        NOT NULL,
  -- Null for the catalog price.
  store_id      uuid,
  kind          text        NOT NULL,
  price         integer,
  tax_rate      smallint,
  -- Net; readers need catalog.cost.view.
  cost          integer,
  currency      text        NOT NULL DEFAULT 'CLP',
  changed_at    timestamptz NOT NULL DEFAULT now(),
  -- No foreign key: history must never block anonymizing an account.
  actor_user_id uuid,
  actor_name    text        NOT NULL,
  CONSTRAINT price_history_item_fkey
    FOREIGN KEY (business_id, item_id) REFERENCES catalog_items (business_id, id),
  CONSTRAINT price_history_store_fkey
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id),
  CONSTRAINT price_history_kind_check
    CHECK (kind IN ('catalog', 'store_set', 'store_removed')),
  CONSTRAINT price_history_price_check CHECK (price BETWEEN 0 AND 999999999),
  CONSTRAINT price_history_tax_rate_check CHECK (tax_rate IN (0, 19)),
  CONSTRAINT price_history_cost_check CHECK (cost BETWEEN 0 AND 999999999),
  CONSTRAINT price_history_currency_check CHECK (currency = 'CLP'),
  CONSTRAINT price_history_kind_fields_check CHECK (
    (kind = 'catalog' AND store_id IS NULL AND tax_rate IS NOT NULL)
    OR (kind = 'store_set' AND store_id IS NOT NULL AND price IS NOT NULL
        AND tax_rate IS NULL AND cost IS NULL)
    OR (kind = 'store_removed' AND store_id IS NOT NULL AND price IS NULL
        AND tax_rate IS NULL AND cost IS NULL)
  )
);

CREATE INDEX price_history_business_changed_idx
  ON price_history (business_id, changed_at, id);
CREATE INDEX price_history_business_item_idx
  ON price_history (business_id, item_id, changed_at);

ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON price_history TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

GRANT SELECT, INSERT ON price_history TO erp_app;
