-- Sessions (phase 1 design, section 3.2). Global tables: one row per sign-in
-- (the token family) and every refresh token it ever had, so reusing any old one
-- is detected.
CREATE TABLE sessions (
  -- Travels as `sid` in the access token.
  id                   uuid        PRIMARY KEY DEFAULT uuidv7(),
  user_id              uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at           timestamptz NOT NULL DEFAULT now(),
  last_used_at         timestamptz NOT NULL DEFAULT now(),
  idle_expires_at      timestamptz NOT NULL,
  absolute_expires_at  timestamptz NOT NULL,
  revoked_at           timestamptz,
  revoked_reason       text,
  -- Active cashier of a shared device (decision D5). Foreign key checks skip
  -- row-level security, so the api must verify inside the business that the
  -- store and the membership may be used before saving them.
  acting_business_id   uuid,
  acting_store_id      uuid,
  acting_membership_id uuid,
  acting_since         timestamptz,
  CONSTRAINT sessions_revoked_reason_check CHECK (
    revoked_reason IN ('logout', 'reuse', 'password_changed', 'password_reset',
                       'user_deactivated')),
  -- A partly null composite foreign key is not checked: all or nothing.
  CONSTRAINT sessions_acting_check CHECK (
    num_nonnulls(acting_business_id, acting_store_id, acting_membership_id,
                 acting_since) IN (0, 4)),
  CONSTRAINT sessions_acting_store_fkey
    FOREIGN KEY (acting_business_id, acting_store_id)
    REFERENCES stores (business_id, id),
  CONSTRAINT sessions_acting_membership_fkey
    FOREIGN KEY (acting_business_id, acting_membership_id)
    REFERENCES memberships (business_id, id)
);

CREATE INDEX sessions_user_id_open_idx ON sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE session_tokens (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  session_id uuid        NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  -- SHA-256 of the refresh token.
  token_hash bytea       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Set when it is rotated: presenting it again is reuse.
  used_at    timestamptz,
  CONSTRAINT session_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT session_tokens_token_hash_check CHECK (octet_length(token_hash) = 32)
);

CREATE INDEX session_tokens_session_id_idx ON session_tokens (session_id);

-- DELETE: the cleanup job removes expired sessions.
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions TO erp_app;
GRANT SELECT, INSERT, UPDATE (used_at), DELETE ON session_tokens TO erp_app;
