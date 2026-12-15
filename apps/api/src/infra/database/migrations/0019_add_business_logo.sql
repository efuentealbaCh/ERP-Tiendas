-- Business logo (phase 2 design, section 3.8, D21). Changing it does not bump
-- the business revision, so the settings form never conflicts with an upload.
ALTER TABLE businesses ADD COLUMN logo_key text;
-- The key cannot point to another business's objects.
ALTER TABLE businesses ADD CONSTRAINT businesses_logo_key_check CHECK (
  starts_with(logo_key, 'businesses/' || id::text || '/logo/')
  AND logo_key ~ '^businesses/[0-9a-f-]{36}/logo/[A-Za-z0-9_-]{22}$'
);

GRANT UPDATE (logo_key) ON businesses TO erp_app;
