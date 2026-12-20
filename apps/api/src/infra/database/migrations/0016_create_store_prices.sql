-- Price overrides per store (phase 2 design, section 3.5). Without a row the
-- catalog price applies; removing an override deletes its row.
CREATE TABLE store_prices (
  business_id uuid        NOT NULL,
  store_id    uuid        NOT NULL,
  item_id     uuid        NOT NULL,
  -- VAT included.
  price       integer     NOT NULL,
  currency    text        NOT NULL DEFAULT 'CLP',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_prices_pkey PRIMARY KEY (business_id, store_id, item_id),
  CONSTRAINT store_prices_store_fkey
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id),
  CONSTRAINT store_prices_item_fkey
    FOREIGN KEY (business_id, item_id) REFERENCES catalog_items (business_id, id),
  CONSTRAINT store_prices_price_check CHECK (price BETWEEN 0 AND 999999999),
  CONSTRAINT store_prices_currency_check CHECK (currency = 'CLP')
);

CREATE INDEX store_prices_business_item_idx ON store_prices (business_id, item_id);

ALTER TABLE store_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_prices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON store_prices TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

GRANT SELECT, INSERT (business_id, store_id, item_id, price),
  UPDATE (price, updated_at), DELETE
  ON store_prices TO erp_app;
