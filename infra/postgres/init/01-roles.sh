#!/bin/sh
# First-boot database setup (docker-entrypoint-initdb.d): it runs only when the
# data directory is empty, as the PostgreSQL superuser.
#
#   erp_owner     owns the schema and runs the migrations
#   erp_app       api and workers: DML on the tables erp_owner creates
#   erp_platform  platform module: no access to any table until a migration
#                 grants it explicitly
#
# The whole setup is one transaction, so it applies completely or not at all; the
# healthcheck in compose.yaml relies on that. Everything runs in a subshell because
# the entrypoint sources this file when it is not executable.
(
	set -eu

	: "${ERP_OWNER_PASSWORD:?is required}"
	: "${ERP_APP_PASSWORD:?is required}"
	: "${ERP_PLATFORM_PASSWORD:?is required}"

	if [ "$ERP_OWNER_PASSWORD" = "$ERP_APP_PASSWORD" ] ||
		[ "$ERP_OWNER_PASSWORD" = "$ERP_PLATFORM_PASSWORD" ] ||
		[ "$ERP_APP_PASSWORD" = "$ERP_PLATFORM_PASSWORD" ]; then
		echo 'ERP_OWNER_PASSWORD, ERP_APP_PASSWORD and ERP_PLATFORM_PASSWORD must differ' >&2
		exit 1
	fi

	# \getenv keeps the passwords out of the process arguments.
	psql --no-psqlrc --set ON_ERROR_STOP=1 --single-transaction \
		--username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-'SQL'
		\getenv owner_password ERP_OWNER_PASSWORD
		\getenv app_password ERP_APP_PASSWORD
		\getenv platform_password ERP_PLATFORM_PASSWORD

		CREATE ROLE erp_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
		  PASSWORD :'owner_password';
		CREATE ROLE erp_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
		  PASSWORD :'app_password';
		CREATE ROLE erp_platform LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
		  PASSWORD :'platform_password';

		-- Only these roles (and superusers) may connect; none may create temporary tables.
		REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
		GRANT CONNECT ON DATABASE :"DBNAME" TO erp_owner, erp_app, erp_platform;
		-- Lets migrations create schemas and trusted extensions.
		GRANT CREATE ON DATABASE :"DBNAME" TO erp_owner;

		ALTER SCHEMA public OWNER TO erp_owner;
		REVOKE ALL ON SCHEMA public FROM PUBLIC;
		GRANT USAGE ON SCHEMA public TO erp_app, erp_platform;

		-- Exclusion constraint on appointments: equality on resource_id plus range overlap.
		CREATE EXTENSION IF NOT EXISTS btree_gist;

		-- What erp_app gets on everything erp_owner creates in public. No TRUNCATE
		-- (it ignores row-level security), REFERENCES or TRIGGER. A migration that
		-- needs less must REVOKE it itself: audit_log keeps only SELECT and INSERT.
		ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
		  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO erp_app;
		ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
		  GRANT USAGE, SELECT ON SEQUENCES TO erp_app;

		-- PostgreSQL lets every role execute new functions, which is unsafe for
		-- SECURITY DEFINER ones. This revoke only works without IN SCHEMA.
		ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner
		  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
		ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
		  GRANT EXECUTE ON FUNCTIONS TO erp_app;

		-- Nothing by default for erp_platform: migrations grant it table by table.
	SQL
)
