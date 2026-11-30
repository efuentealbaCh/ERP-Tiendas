-- Invitations, the only way an account is born (phase 1 design, section 3.4,
-- decision D1-B). The link is <businessId>.<secret> and the api looks the hash
-- up inside that business: no SECURITY DEFINER function and no extra role.
CREATE TABLE invitations (
  id                 uuid        PRIMARY KEY DEFAULT uuidv7(),
  business_id        uuid        NOT NULL REFERENCES businesses (id),
  email              text        NOT NULL,
  roles              text[]      NOT NULL,
  -- Empty means every store.
  store_ids          uuid[]      NOT NULL DEFAULT '{}',
  -- SHA-256 of the secret; the secret is never stored.
  token_hash         bytea       NOT NULL,
  expires_at         timestamptz NOT NULL,
  sent_count         int         NOT NULL DEFAULT 1,
  last_sent_at       timestamptz NOT NULL,
  invited_by_user_id uuid        NOT NULL REFERENCES users (id),
  -- Copy, so history survives later changes.
  invited_by_name    text        NOT NULL,
  accepted_at        timestamptz,
  accepted_user_id   uuid        REFERENCES users (id),
  revoked_at         timestamptz,
  revoked_by_user_id uuid        REFERENCES users (id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invitations_token_hash_key UNIQUE (token_hash),
  CONSTRAINT invitations_business_id_id_key UNIQUE (business_id, id),
  CONSTRAINT invitations_email_normalized_check CHECK (
    email = lower(btrim(email))
    AND char_length(email) BETWEEN 3 AND 254
    AND position('@' IN email) > 1),
  CONSTRAINT invitations_roles_check CHECK (
    cardinality(roles) BETWEEN 1 AND 6
    AND roles <@ ARRAY['owner', 'manager', 'cashier', 'stock', 'reception', 'professional']),
  CONSTRAINT invitations_store_ids_check CHECK (array_position(store_ids, NULL) IS NULL),
  CONSTRAINT invitations_token_hash_check CHECK (octet_length(token_hash) = 32),
  CONSTRAINT invitations_accepted_check CHECK (
    num_nonnulls(accepted_at, accepted_user_id) IN (0, 2)),
  CONSTRAINT invitations_accepted_or_revoked_check CHECK (
    accepted_at IS NULL OR revoked_at IS NULL)
);

-- One open invitation per email and business. Expired ones stay open: they are
-- resent.
CREATE UNIQUE INDEX invitations_open_email_key ON invitations (business_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX invitations_business_id_created_at_idx
  ON invitations (business_id, created_at DESC);

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invitations TO erp_app
  USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
  WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
-- The operator only sees and creates owner invitations.
CREATE POLICY platform_owner_invitations ON invitations TO erp_platform
  USING      ('owner' = ANY (roles))
  WITH CHECK ('owner' = ANY (roles));

GRANT SELECT, INSERT,
  UPDATE (token_hash, expires_at, sent_count, last_sent_at, accepted_at,
          accepted_user_id, revoked_at, revoked_by_user_id, updated_at)
  ON invitations TO erp_app;
GRANT SELECT, INSERT,
  UPDATE (token_hash, expires_at, sent_count, last_sent_at, updated_at)
  ON invitations TO erp_platform;
