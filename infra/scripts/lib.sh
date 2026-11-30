# Helpers shared by smoke.sh, backup.sh and restore.sh. It is sourced, never run:
# the caller sets `set -eu`, changes to the repository root and defines
# SCRIPT_NAME first.
#
# Git Bash on Windows would rewrite absolute paths passed to containers.
export MSYS_NO_PATHCONV=1

fail() {
	echo "$SCRIPT_NAME: $*" >&2
	exit 1
}

# Prints variable $1 from the environment or, failing that, from .env (without
# sourcing it, so nothing in the file is ever executed).
env_value() {
	eval "value=\${$1:-}"
	if [ -z "$value" ] && [ -f .env ]; then
		value=$(sed -n "s/^$1=//p" .env | tail -n 1 | tr -d '\r')
		value=${value#\"}
		value=${value%\"}
	fi
	printf '%s' "$value"
}

# Prints the Compose project name as Compose itself resolves it
# (COMPOSE_PROJECT_NAME from the environment or .env, else `name:` in
# compose.yaml). The rest of the resolved configuration holds secrets and is
# thrown away.
project_name() {
	docker compose -f compose.yaml config 2>/dev/null |
		sed -n 's/^name: *//p' | head -n 1 | tr -d '\r"'
}

# Runs `sh -c "$1"` inside the running postgres container of the current project.
# $1 may use the container's POSTGRES_USER and POSTGRES_DB. Standard input is
# passed through.
postgres_sh() {
	docker compose -f compose.yaml exec -T postgres sh -c "$1"
}
