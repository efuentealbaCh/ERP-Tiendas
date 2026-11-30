#!/bin/sh
# Prepares a running Garage: cluster layout, the application's access key, the
# private and media buckets, and website (public read) access on the media one.
# Safe to run any number of times.
#
# Usage: pnpm infra:init (Linux, or Git Bash on Windows)
# Values come from the environment or from .env. COMPOSE_PROJECT_NAME is honoured.
set -eu
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."

fail() {
	echo "garage-init: $*" >&2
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

# Garage CLI inside the running container. RUST_LOG hides the connection logs.
garage_cli() {
	docker compose -f compose.yaml exec -T -e RUST_LOG=warn garage /garage "$@" </dev/null
}

key_id=$(env_value S3_ACCESS_KEY_ID)
key_secret=$(env_value S3_SECRET_ACCESS_KEY)
private_bucket=$(env_value S3_BUCKET)
media_bucket=$(env_value S3_MEDIA_BUCKET)
capacity=$(env_value GARAGE_CAPACITY)
capacity=${capacity:-10GB}

for required in "$key_id" "$key_secret" "$private_bucket" "$media_bucket"; do
	[ -n "$required" ] ||
		fail 'S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET and S3_MEDIA_BUCKET are required'
done
[ "$private_bucket" != "$media_bucket" ] || fail 'the private and media buckets must differ'

attempt=1
until garage_cli status >/dev/null 2>&1; do
	[ "$attempt" -lt 30 ] || fail 'Garage does not answer; is it running (pnpm infra:up)?'
	attempt=$((attempt + 1))
	sleep 1
done

# 1. Layout. Version 0 means none was ever applied.
layout=$(garage_cli layout show)
version=$(printf '%s\n' "$layout" | sed -n 's/^Current cluster layout version: *\([0-9][0-9]*\).*/\1/p')
[ -n "$version" ] || fail 'could not read the cluster layout version'

if [ "$version" -eq 0 ]; then
	node_id=$(garage_cli node id -q)
	node_id=${node_id%%@*}
	garage_cli layout assign -z dc1 -c "$capacity" "$node_id" >/dev/null
	garage_cli layout apply --version 1 >/dev/null
	echo "garage-init: layout applied ($capacity)."
else
	echo "garage-init: layout already applied (version $version)."
fi

# 2. Access key. The id and secret are the ones in .env.
if key_info=$(garage_cli key info --show-secret "$key_id" 2>/dev/null); then
	case $key_info in
	*"$key_secret"*) echo 'garage-init: access key already exists.' ;;
	*) fail 'the access key exists with a secret different from S3_SECRET_ACCESS_KEY' ;;
	esac
else
	# The output repeats the secret: discard it.
	garage_cli key import --yes -n erp-app "$key_id" "$key_secret" >/dev/null
	echo 'garage-init: access key imported.'
fi

# 3. Buckets. The apps only read and write objects, so the key does not own them.
for bucket in "$private_bucket" "$media_bucket"; do
	if garage_cli bucket info "$bucket" >/dev/null 2>&1; then
		echo "garage-init: bucket $bucket already exists."
	else
		garage_cli bucket create "$bucket" >/dev/null
		echo "garage-init: bucket $bucket created."
	fi
	garage_cli bucket allow --read --write "$bucket" --key "$key_id" >/dev/null
done

# 4. Public read only on the media bucket; enforced on every run.
garage_cli bucket website --allow "$media_bucket" >/dev/null
garage_cli bucket website --deny "$private_bucket" >/dev/null
echo "garage-init: website access on $media_bucket only. Done."
