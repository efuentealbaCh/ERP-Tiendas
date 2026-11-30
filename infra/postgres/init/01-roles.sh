#!/bin/sh
# First-boot database setup (docker-entrypoint-initdb.d): it runs only when the
# data directory is empty, as the PostgreSQL superuser.
#
#   erp_owner     owns the schema and runs the migrations
#   erp_app       api and workers
#   erp_platform  platform module
#
# Neither application role gets anything by default on what erp_owner creates:
# every migration grants what each role needs, column by column when it matters.
# Forgetting a grant then fails loudly in the tests instead of leaving a table
# open (phase 1 design, D2). Migration 0001 applies the same rule to databases
# created by the earlier version of this script.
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

		-- PostgreSQL lets every role execute new functions, which is unsafe for
		-- SECURITY DEFINER ones. This revoke only works without IN SCHEMA. It is
		-- the only entry pg_default_acl must hold: no default grants at all for
		-- erp_app or erp_platform (tables, sequences and functions alike).
		ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner
		  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
	SQL
)
