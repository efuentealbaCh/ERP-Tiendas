-- Search and alphabetical order for the customers list, like the catalog (D10).
-- Names may repeat: the phone tells people apart.
ALTER TABLE customers ADD COLUMN name_key text;
-- Until phase 4 only development data exists; dev:seed writes the real key.
-- Forced RLS would hide every row from the owner, without an error.
ALTER TABLE customers NO FORCE ROW LEVEL SECURITY;
UPDATE customers SET name_key = lower(name);
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
ALTER TABLE customers
  -- nameKey(name), computed by the api.
  ALTER COLUMN name_key SET NOT NULL,
  ADD CONSTRAINT customers_name_key_check CHECK (name_key <> ''),
  ADD COLUMN sort_key text COLLATE "C"
    GENERATED ALWAYS AS (replace(name_key, 'ñ', E'n\x7F')) STORED;

CREATE INDEX customers_business_sort_idx ON customers (business_id, sort_key, id);
