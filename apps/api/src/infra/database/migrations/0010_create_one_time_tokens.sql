-- Single-use links: password reset and activation of a platform operator (phase
-- 1 design, section 3.2). Global table.
CREATE TABLE one_time_tokens (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose    text        NOT NULL,
  -- SHA-256 of the token.
  token_hash bytea       NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT one_time_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT one_time_tokens_purpose_check CHECK (
    purpose IN ('password_reset', 'account_setup')),
  CONSTRAINT one_time_tokens_token_hash_check CHECK (octet_length(token_hash) = 32)
);

CREATE INDEX one_time_tokens_user_id_purpose_unused_idx
  ON one_time_tokens (user_id, purpose) WHERE used_at IS NULL;

GRANT SELECT, INSERT, UPDATE (used_at), DELETE ON one_time_tokens TO erp_app;
GRANT SELECT, INSERT, UPDATE (used_at) ON one_time_tokens TO erp_platform;
