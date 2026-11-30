-- New objects of erp_owner are born closed: no default privileges for the
-- application roles (phase 1 design, D2 and section 2.3). Each later migration
-- grants what each role needs.
--
-- infra/postgres/init/01-roles.sh already does this on a new volume, where these
-- revokes change nothing. Databases created by the phase 0 version of that
-- script gave erp_app SELECT, INSERT, UPDATE and DELETE on new tables, USAGE and
-- SELECT on new sequences and EXECUTE on new functions; this leaves them like a
-- new one, without recreating the volume. erp_owner may change its own default
-- privileges even though the superuser set them.
--
-- Only future objects are affected: no table existed before this migration.
-- The global `REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` of 01-roles.sh stays.
ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM erp_app, erp_platform;
ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM erp_app, erp_platform;
ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM erp_app, erp_platform;
