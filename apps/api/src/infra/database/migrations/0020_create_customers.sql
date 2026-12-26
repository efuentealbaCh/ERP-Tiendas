-- Customers and their credit account (fiado), brought forward from phase 4 for
-- the dashboard. The api only reads them: phase 4 adds the remaining columns
-- (RUT, email, method, author) and the write privileges.
CREATE TABLE customers (
  id           uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id  uuid        NOT NULL REFERENCES businesses (id),
  name         text        NOT NULL,
  phone        text,
  -- Null: credit not enabled.
  credit_limit integer,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  -- Target of the composite foreign keys (business_id, customer_id).
  CONSTRAINT customers_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT customers_name_check CHECK (char_length(name) BETWEEN 1 AND 100),
  CONSTRAINT customers_phone_check CHECK (phone ~ '^\+56[0-9]{9}$'),
  CONSTRAINT customers_credit_limit_check CHECK (credit_limit BETWEEN 0 AND 999999999)
);

-- Insert-only ledger: the balance is always computed, never stored.
CREATE TABLE customer_account_movements (
  id          uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id uuid        NOT NULL REFERENCES businesses (id),
  customer_id uuid        NOT NULL,
  kind        text        NOT NULL,
  amount      integer     NOT NULL,
  currency    text        NOT NULL DEFAULT 'CLP',
  at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_account_movements_customer_fkey
    FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  CONSTRAINT customer_account_movements_kind_check CHECK (kind IN ('charge', 'payment')),
  CONSTRAINT customer_account_movements_amount_check CHECK (amount BETWEEN 1 AND 999999999),
  CONSTRAINT customer_account_movements_currency_check CHECK (currency = 'CLP')
);

CREATE INDEX customer_account_movements_customer_idx
  ON customer_account_movements (business_id, customer_id);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customers TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON customers TO erp_app;

ALTER TABLE customer_account_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_account_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customer_account_movements TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
GRANT SELECT ON customer_account_movements TO erp_app;
