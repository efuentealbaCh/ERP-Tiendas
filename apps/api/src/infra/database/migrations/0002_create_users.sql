-- Global accounts (no business_id, no row-level security; phase 1 design,
-- section 3.2). What each role may do is limited by column grants: only the
-- platform may make someone a platform operator or deactivate an account.
CREATE TABLE users (
  id                  uuid        PRIMARY KEY DEFAULT uuidv7(),
  -- Stored already normalized, so the unique constraint ignores case.
  email               text        NOT NULL,
  name                text        NOT NULL,
  -- Null until the account is activated (a new platform operator).
  password_hash       text,
  password_changed_at timestamptz,
  email_verified_at   timestamptz,
  active              boolean     NOT NULL DEFAULT true,
  is_platform_admin   boolean     NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_email_normalized_check CHECK (
    email = lower(btrim(email))
    AND char_length(email) BETWEEN 3 AND 254
    AND position('@' IN email) > 1),
  CONSTRAINT users_name_check CHECK (char_length(name) BETWEEN 1 AND 100)
);

GRANT SELECT,
  INSERT (email, name, password_hash, password_changed_at, email_verified_at),
  UPDATE (name, password_hash, password_changed_at, email_verified_at, updated_at)
  ON users TO erp_app;
GRANT SELECT,
  INSERT (email, name, is_platform_admin),
  UPDATE (is_platform_admin, active, updated_at)
  ON users TO erp_platform;
