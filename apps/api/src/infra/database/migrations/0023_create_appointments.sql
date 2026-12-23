-- Appointments, brought forward from phase 6 for the dashboard. The api only
-- reads them: phase 6 adds resources, the exclusion constraint against double
-- booking and the write privileges.
CREATE TABLE appointments (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid        NOT NULL REFERENCES businesses (id),
  store_id    uuid        NOT NULL,
  -- The service.
  item_id     uuid        NOT NULL,
  customer_id uuid        NOT NULL,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  status      text        NOT NULL DEFAULT 'booked',
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointments_store_fkey
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id),
  CONSTRAINT appointments_item_fkey
    FOREIGN KEY (business_id, item_id) REFERENCES catalog_items (business_id, id),
  CONSTRAINT appointments_customer_fkey
    FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT appointments_times_check CHECK (ends_at > starts_at),
  CONSTRAINT appointments_status_check CHECK (
    status IN ('booked', 'confirmed', 'checked_in', 'completed', 'cancelled', 'no_show')
  )
);

CREATE INDEX appointments_store_starts_at_idx
  ON appointments (business_id, store_id, starts_at);

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON appointments TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON appointments TO erp_app;
