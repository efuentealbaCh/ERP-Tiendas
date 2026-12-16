-- The change was made with an active cashier, on a device of that store
-- (phase 2 design, section 3.7, D4). Null: made with the account. Nullable
-- without a default, so the table is not rewritten.
ALTER TABLE audit_log ADD COLUMN acting_store_id uuid;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_acting_store_fkey
  FOREIGN KEY (business_id, acting_store_id) REFERENCES stores (business_id, id);
-- Only members use a PIN; the platform cannot fill it.
ALTER TABLE audit_log ADD CONSTRAINT audit_log_acting_store_check
  CHECK (acting_store_id IS NULL OR actor_kind = 'member');
