-- PIN of a member in a store (phase 1 design, section 3.4, decision D6-A): it
-- stays locked while locked_at is set. Resetting it deletes the row. The
-- platform has no access.
CREATE TABLE member_pins (
  business_id     uuid        NOT NULL,
  store_id        uuid        NOT NULL,
  membership_id   uuid        NOT NULL,
  -- argon2id.
  pin_hash        text        NOT NULL,
  failed_attempts smallint    NOT NULL DEFAULT 0,
  locked_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_pins_pkey PRIMARY KEY (business_id, store_id, membership_id),
  -- Composite: the store and the member must belong to the same business.
  CONSTRAINT member_pins_store_fkey FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id),
  CONSTRAINT member_pins_membership_fkey FOREIGN KEY (business_id, membership_id)
    REFERENCES memberships (business_id, id),
  CONSTRAINT member_pins_failed_attempts_check CHECK (failed_attempts BETWEEN 0 AND 5)
);

CREATE INDEX member_pins_business_id_membership_id_idx
  ON member_pins (business_id, membership_id);

ALTER TABLE member_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_pins FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON member_pins TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON member_pins TO erp_app;
