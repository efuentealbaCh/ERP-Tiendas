#!/bin/sh
# Restores a backup made by backup.sh.
#
# Usage: pnpm restore <file> [--keep]
#        pnpm restore <file> --overwrite-live=<project>/<database>
#
# By default it only VERIFIES: it restores into a throwaway PostgreSQL (its own
# Compose project, volume and network, no published ports), whose roles come from
# infra/postgres/init as on a new server; checks roles, ownership, database
# privileges and row-level security; prints the row count of every table; and
# removes everything it created. --keep leaves it running to look inside. The
# live database is not touched.
#
# --overwrite-live replaces the database of the running stack. The value must name
# the Compose project and the database, so it cannot happen by habit. It first
# runs the verification above, and it refuses while the api, workers or migrate
# containers run (stop `pnpm dev` too: its connections are cut). The current
# database is not deleted: it is renamed to <database>_before_restore_<time> and
# comes back by itself if anything fails.
#
# On a new server: start only postgres (an empty volume creates the roles with
# the passwords of .env), then use --overwrite-live. Garage objects and the
# Valkey queues are not part of a backup.
#
# Linux, or Git Bash on Windows. COMPOSE_PROJECT_NAME is honoured.
set -eu
SCRIPT_NAME=restore
# A relative path is relative to where the command was typed (pnpm sets INIT_CWD).
caller_dir=${INIT_CWD:-$PWD}
cd "$(dirname "$0")/.."/..
. infra/scripts/lib.sh

usage() {
	echo 'usage: restore.sh <file> [--keep]' >&2
	echo '       restore.sh <file> --overwrite-live=<project>/<database>' >&2
	exit 2
}

file=
keep=false
live=false
confirmation=
for argument in "$@"; do
	case $argument in
	--keep) keep=true ;;
	--overwrite-live=*)
		live=true
		confirmation=${argument#*=}
		;;
	--) ;;
	-*) usage ;;
	*)
		[ -z "$file" ] || usage
		file=$argument
		;;
	esac
done
[ -n "$file" ] || usage
[ "$live" = false ] || [ "$keep" = false ] || usage
case $file in
/* | [A-Za-z]:*) ;;
*) file=$caller_dir/$file ;;
esac
[ -f "$file" ] || fail "no such file: $file"
[ "$(head -c 5 "$file")" = PGDMP ] || fail 'not a pg_dump custom-format archive'

if [ -f "$file.sha256" ]; then
	expected=$(cut -d ' ' -f 1 <"$file.sha256")
	actual=$(sha256sum <"$file")
	[ "${actual%% *}" = "$expected" ] || fail 'the checksum does not match: the file is damaged or was changed'
	echo 'restore: checksum ok.'
else
	echo "restore: WARNING: there is no $file.sha256, so the checksum was not verified." >&2
fi

project=$(project_name)
[ -n "$project" ] || fail 'Compose cannot read the configuration (is there a .env and is Docker running?)'

# --- Cleanup: only ever what this run created ------------------------------------

isolated=
isolated_created=false
# none -> blocked (no new connections) -> renamed (the new database is being built)
live_state=none
database=
previous=

# Runs psql in the live postgres, on the maintenance database. SQL on stdin;
# :"db" and :"previous" are the quoted database names.
live_admin() {
	postgres_sh "exec psql --no-psqlrc -qtAX -v ON_ERROR_STOP=1 -v db=$database -v previous=$previous -U \"\$POSTGRES_USER\" -d postgres"
}

rollback_live() {
	if [ "$live_state" = renamed ]; then
		echo 'restore: rolling back to the previous database...' >&2
		# Only reached after the rename, so a database with this name is the one
		# this run was creating.
		if live_admin <<'SQL'; then
DROP DATABASE IF EXISTS :"db" WITH (FORCE);
ALTER DATABASE :"previous" RENAME TO :"db";
ALTER DATABASE :"db" WITH ALLOW_CONNECTIONS true;
SQL
			echo 'restore: the previous database is back, unchanged.' >&2
		else
			echo "restore: ROLLBACK FAILED. The previous data is in the database $previous; do not delete it." >&2
		fi
	elif [ "$live_state" = blocked ]; then
		# A signal during the rename is handled only after it finished, so the
		# database may already have the other name. This fails, changing nothing,
		# when it was never renamed.
		echo 'ALTER DATABASE :"previous" RENAME TO :"db";' | live_admin >/dev/null 2>&1
		live_admin <<'SQL' || echo "restore: run: ALTER DATABASE $database WITH ALLOW_CONNECTIONS true" >&2
ALTER DATABASE :"db" WITH ALLOW_CONNECTIONS true;
SQL
	fi
	live_state=none
}

remove_isolated() {
	[ "$isolated_created" = true ] || return 0
	isolated_created=false
	if docker compose -p "$isolated" -f compose.yaml down --volumes >/dev/null 2>&1; then
		echo "restore: removed the isolated project $isolated."
	else
		echo "restore: WARNING: remove it by hand: docker compose -p $isolated -f compose.yaml down --volumes" >&2
	fi
}

cleanup() {
	set +e
	rollback_live
	remove_isolated
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

isolated_sh() {
	docker compose -p "$isolated" -f compose.yaml exec -T postgres sh -c "$1"
}

# verify <runner> : runs the shared invariants on the restored database.
verify() {
	report=$("$1" "exec psql --no-psqlrc -qtAX -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d $database" \
		<infra/scripts/sql/verify-database.sql) || return 1
	report=$(printf '%s' "$report" | tr -d '\r')
	if [ "$report" != checked ]; then
		printf '%s\n' "$report" | grep -vx checked | sed 's/^/restore: PROBLEM: /' >&2
		return 1
	fi
	echo 'restore: roles, ownership, database privileges and row-level security are correct.'
}

summarize() {
	echo 'restore: rows per table:'
	"$1" "exec psql --no-psqlrc -qtAX -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d $database" <<'SQL' | sed 's/^/  /'
SELECT format('%s.%s: %s', n.nspname, c.relname,
  (xpath('/row/n/text()', query_to_xml(
    format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1])
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r' AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
ORDER BY 1;
SELECT format('tables: %s, policies: %s',
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'),
  (SELECT count(*) FROM pg_policy));
SQL
}

# --- 1. Restore into an isolated PostgreSQL -------------------------------------

isolated=$project-restore-$(date -u +%Y%m%d%H%M%S)-$$
for kind in 'ps -a' 'volume ls' 'network ls'; do
	# shellcheck disable=SC2086
	existing=$(docker $kind -q --filter "label=com.docker.compose.project=$isolated") ||
		fail 'Docker is not available'
	[ -z "$existing" ] || fail "the project $isolated already has resources"
done

echo "restore: starting an isolated PostgreSQL (project $isolated)..."
isolated_created=true
docker compose -p "$isolated" -f compose.yaml up -d --wait postgres >/dev/null 2>&1 ||
	fail 'the isolated PostgreSQL did not become healthy'

database=$(isolated_sh 'exec pg_restore --list' <"$file" |
	sed -n 's/^; *dbname: *//p' | tr -d '\r')
case $database in
'' | postgres | template* | *[!A-Za-z0-9_-]*) fail 'cannot restore: unsupported database name in the archive' ;;
esac

# pg_restore --create builds the database from the archive, so its privileges come
# from the backup and not from the first-boot script. The empty one must go first.
echo "DROP DATABASE IF EXISTS \"$database\";" |
	isolated_sh 'exec psql --no-psqlrc -qX -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres' >/dev/null
isolated_sh 'exec pg_restore --exit-on-error --create -U "$POSTGRES_USER" -d postgres' <"$file" ||
	fail 'pg_restore failed in the isolated database'
echo "restore: $database restored in isolation."
verify isolated_sh || fail 'the restored database did not pass verification'
summarize isolated_sh

if [ "$live" = false ]; then
	if [ "$keep" = true ]; then
		isolated_created=false
		echo "restore: left running. Open it with:"
		echo "  docker compose -p $isolated -f compose.yaml exec postgres sh -c 'psql -U \"\$POSTGRES_USER\" -d $database'"
		echo "restore: remove it with: docker compose -p $isolated -f compose.yaml down --volumes"
	else
		remove_isolated
		echo 'restore: verification succeeded. The live database was not touched.'
	fi
	exit 0
fi
remove_isolated

# --- 2. Replace the live database -----------------------------------------------

[ "$confirmation" = "$project/$database" ] ||
	fail "to replace the live database pass exactly --overwrite-live=$project/$database (nothing was changed)"
live_database=$(postgres_sh 'printf %s "$POSTGRES_DB"' </dev/null) ||
	fail "the postgres service of project $project is not running"
[ "$live_database" = "$database" ] ||
	fail "the backup is of $database but the stack uses $live_database"
for service in api workers migrate; do
	running=$(docker ps -q --filter "label=com.docker.compose.project=$project" \
		--filter "label=com.docker.compose.service=$service") || fail 'Docker is not available'
	[ -z "$running" ] ||
		fail "stop the applications first: docker compose -f compose.yaml -f compose.prod.yaml stop api workers (nothing was changed)"
done

previous=${database}_before_restore_$(date -u +%Y%m%d%H%M%S)
previous=$(printf '%s' "$previous" | tr '[:upper:]-' '[:lower:]_')
[ "${#previous}" -le 63 ] || fail 'the database name is too long to keep a copy'

exists=$(echo "SELECT count(*) FROM pg_database WHERE datname = :'db';" | live_admin | tr -d '\r')
if [ "$exists" = 1 ]; then
	echo "restore: keeping the current database as $previous..."
	live_state=blocked
	live_admin >/dev/null <<'SQL'
ALTER DATABASE :"db" WITH ALLOW_CONNECTIONS false;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity
WHERE datname = :'db' AND pid <> pg_backend_pid();
SQL
	echo 'ALTER DATABASE :"db" RENAME TO :"previous";' | live_admin
	live_state=renamed
else
	previous=
	fail "the live database $database does not exist; create the volume with its first boot before restoring"
fi

postgres_sh 'exec pg_restore --exit-on-error --create -U "$POSTGRES_USER" -d postgres' <"$file" ||
	fail 'pg_restore failed on the live database'
verify postgres_sh || fail 'the restored database did not pass verification'
live_state=none

echo "restore: DONE. $database of project $project now holds the backup."
echo "restore: the previous data is in $previous (closed to connections). When you no longer need it:"
echo "  docker compose -f compose.yaml exec postgres sh -c 'psql -U \"\$POSTGRES_USER\" -d postgres -c \"DROP DATABASE $previous\"'"
echo 'restore: start the applications again (`up -d --wait`); the migrate step applies newer migrations.'
