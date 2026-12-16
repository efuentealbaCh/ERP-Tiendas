-- Barcodes of a product (phase 2 design, section 3.4), already normalized by
-- the api: EAN-8 or EAN-13 (UPC-A and expanded UPC-E). Unique per business.
-- Assignments, so removing one deletes its row; the audit log keeps history.
CREATE TABLE item_barcodes (
  business_id uuid        NOT NULL,
  code        text        NOT NULL,
  item_id     uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT item_barcodes_pkey PRIMARY KEY (business_id, code),
  CONSTRAINT item_barcodes_item_fkey
    FOREIGN KEY (business_id, item_id) REFERENCES catalog_items (business_id, id),
  CONSTRAINT item_barcodes_code_check CHECK (code ~ '^[0-9]{8}([0-9]{5})?$')
);

CREATE INDEX item_barcodes_business_item_idx ON item_barcodes (business_id, item_id);

ALTER TABLE item_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_barcodes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON item_barcodes TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

GRANT SELECT, INSERT, DELETE ON item_barcodes TO erp_app;
