#!/bin/sh
# Dumps the database of the running stack with `pg_dump -Fc`, from inside the
# postgres container, then applies the retention: the newest backup of each of the
# last 7 days that have one, plus the newest of each of the 4 ISO weeks before
# those days. Retention only runs after a successful backup and only touches
# files of this Compose project and database.
#
# The file gets its final name only after pg_dump succeeded and pg_restore read
# the whole archive, so a failed or interrupted run never leaves something that
# looks like a backup. A `.sha256` file goes next to it.
#
# It does NOT include: the roles and their passwords (the first boot of
# PostgreSQL creates them from .env, so keep .env safe too), the Garage objects
# (product photos, logos, PDFs) or the Valkey queues.
#
# Usage: pnpm backup (Linux, or Git Bash on Windows)
# Variables: BACKUP_DIR (default ./backups), COMPOSE_PROJECT_NAME.
# The files hold every business's data: keep a copy off the VPS, encrypted.
# Cron example (daily at 03:15):
#   15 3 * * * cd /srv/erp-tiendas && sh infra/scripts/backup.sh >>/var/log/erp-backup.log 2>&1
set -eu
SCRIPT_NAME=backup
# Everything created here is readable by the owner only (Windows ignores it).
umask 077
cd "$(dirname "$0")/.."/..
. infra/scripts/lib.sh

[ "$#" -eq 0 ] || fail 'usage: backup.sh (no arguments)'

KEEP_DAILY=7
KEEP_WEEKLY=4

project=$(project_name)
[ -n "$project" ] || fail 'Compose cannot read the configuration (is there a .env and is Docker running?)'
database=$(postgres_sh 'printf %s "$POSTGRES_DB"' </dev/null) ||
	fail "the postgres service of project $project is not running"
case $database in
'' | *[!A-Za-z0-9_-]*) fail 'unsupported database name' ;;
esac

backup_dir=${BACKUP_DIR:-backups}
if [ "$backup_dir" = backups ]; then
	mkdir -p "$backup_dir"
	chmod 700 "$backup_dir"
else
	# A directory chosen by the operator keeps its permissions; a new one is private.
	mkdir -p "$backup_dir"
fi

prefix=$project.$database.
name=$prefix$(date -u +%Y%m%dT%H%M%SZ).dump
target=$backup_dir/$name
partial=$backup_dir/.$name.partial
[ ! -e "$target" ] || fail "$target already exists"

finished=false
remove_partial() {
	[ "$finished" = true ] || rm -f "$partial" "$partial.sha256" "$target.sha256"
}
# noclobber: a second run in the same second fails instead of mixing two dumps.
# The trap comes after, so that run cannot delete the other one's files.
(set -C && : >"$partial") 2>/dev/null || fail "cannot create $partial (is another backup running?)"
trap remove_partial EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

postgres_sh 'exec pg_dump --format=custom -U "$POSTGRES_USER" -d "$POSTGRES_DB"' </dev/null >"$partial" ||
	fail 'pg_dump failed; no backup was created'

[ "$(head -c 5 "$partial")" = PGDMP ] ||
	fail 'the output is not a PostgreSQL archive; no backup was created'
# Reads every block of the archive, which also catches a truncated copy.
postgres_sh 'exec pg_restore --file=/dev/null' <"$partial" ||
	fail 'the archive cannot be read completely; no backup was created'

checksum=$(sha256sum <"$partial") || fail 'could not compute the checksum'
printf '%s  %s\n' "${checksum%% *}" "$name" >"$partial.sha256"
chmod 600 "$partial" "$partial.sha256"
mv "$partial.sha256" "$target.sha256"
mv "$partial" "$target"
finished=true
echo "backup: $target ($(wc -c <"$target" | tr -d ' ') bytes)"

# --- Retention ------------------------------------------------------------------

days=' '
day_count=0
weeks=' '
week_count=0
daily_weeks=' '
removed=0
stamp='[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z'
# Newest first: the timestamp in the name sorts chronologically. The daily ones
# come first in that order, so daily_weeks is complete before any weekly choice.
for file in $(cd "$backup_dir" && ls -1 | grep "^$prefix" | sort -r); do
	rest=${file#"$prefix"}
	# Only exact backup names are ever deleted.
	# shellcheck disable=SC2254
	case $rest in
	$stamp.dump) ;;
	*) continue ;;
	esac
	day=$(printf '%.8s' "$rest")
	week=$(date -u -d "$day" +%G%V) || fail "retention: cannot read the date of $file"
	keep=false
	case $days in
	*" $day "*) ;;
	*)
		if [ "$day_count" -lt "$KEEP_DAILY" ]; then
			days="$days$day "
			day_count=$((day_count + 1))
			daily_weeks="$daily_weeks$week "
			keep=true
		elif [ "$week_count" -lt "$KEEP_WEEKLY" ]; then
			case "$daily_weeks$weeks" in
			*" $week "*) ;;
			*)
				weeks="$weeks$week "
				week_count=$((week_count + 1))
				keep=true
				;;
			esac
		fi
		;;
	esac
	if [ "$keep" = false ]; then
		rm -f "$backup_dir/$file" "$backup_dir/$file.sha256"
		removed=$((removed + 1))
	fi
done
echo "backup: retention kept $day_count daily and $week_count weekly, removed $removed."
echo 'backup: Garage objects (photos, logos, PDFs) are NOT included.'
