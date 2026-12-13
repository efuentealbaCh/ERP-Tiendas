-- Better Auth takes over sign-in and sessions. It reads and writes `users`,
-- `sessions`, `accounts` and `verifications` through the `erp_app` pool, so the
-- column grants below are what it may touch: never `is_platform_admin` or
-- `active` (only the platform changes them).

-- `email_verified_at` stays as the moment; Better Auth wants the flag.
ALTER TABLE users
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN image          text;
UPDATE users SET email_verified = true WHERE email_verified_at IS NOT NULL;

-- Credentials move to `accounts`. A password was always set together with
-- `password_changed_at`, which now tells the platform (it cannot read
-- `accounts`) whether the account was ever activated.
UPDATE users SET password_changed_at = coalesce(password_changed_at, created_at)
  WHERE password_hash IS NOT NULL;

-- Better Auth's own columns. `id` and the timestamps are named by every INSERT
-- it builds, even when they carry their default.
GRANT INSERT (id, email_verified, image, created_at, updated_at),
  UPDATE (email_verified, image)
  ON users TO erp_app;

-- Credentials and linked providers: one `credential` row per account whose
-- `account_id` is the user id, as Better Auth does.
CREATE TABLE accounts (
  id                       uuid        PRIMARY KEY DEFAULT uuidv7(),
  user_id                  uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  account_id               text        NOT NULL,
  provider_id              text        NOT NULL,
  access_token             text,
  refresh_token            text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  id_token                 text,
  -- argon2id hash, only for `provider_id = 'credential'`.
  password                 text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounts_provider_account_key UNIQUE (provider_id, account_id)
);

CREATE INDEX accounts_user_id_idx ON accounts (user_id);

INSERT INTO accounts (user_id, account_id, provider_id, password)
  SELECT id, id::text, 'credential', password_hash
  FROM users WHERE password_hash IS NOT NULL;

ALTER TABLE users DROP COLUMN password_hash;

-- Single-use values of Better Auth's own flows (email verification, reset).
CREATE TABLE verifications (
  id         uuid        PRIMARY KEY DEFAULT uuidv7(),
  identifier text        NOT NULL,
  value      text        NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX verifications_identifier_idx ON verifications (identifier);

-- Neither table is for the platform: its allow-list does not include them.
GRANT SELECT, INSERT, UPDATE, DELETE ON accounts, verifications TO erp_app;

-- Sessions are now Better Auth's: an opaque `token` (signed in the cookie), a
-- sliding `expires_at` and no refresh tokens. The ones of the old scheme have no
-- token and could never be presented again, so everyone signs in once more.
-- The cashier columns, their foreign keys and `revoked_*` are ours and stay.
DELETE FROM sessions;
DROP TABLE session_tokens;

ALTER TABLE sessions
  ADD COLUMN token      text        NOT NULL,
  ADD COLUMN expires_at timestamptz NOT NULL,
  ADD COLUMN ip_address text,
  ADD COLUMN user_agent text,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT sessions_token_key UNIQUE (token),
  ALTER COLUMN idle_expires_at DROP NOT NULL,
  ALTER COLUMN absolute_expires_at DROP NOT NULL;
