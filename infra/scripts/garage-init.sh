#!/bin/sh
# Prepares a running Garage: cluster layout, the two access keys, the private and
# media buckets, and website (public read) access on the media one.
# `S3_ACCESS_KEY_ID` reaches both buckets; `S3_MEDIA_ACCESS_KEY_ID`, the one the
# api gets, only the media bucket. Safe to run any number of times.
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
media_key_id=$(env_value S3_MEDIA_ACCESS_KEY_ID)
media_key_secret=$(env_value S3_MEDIA_SECRET_ACCESS_KEY)
private_bucket=$(env_value S3_BUCKET)
media_bucket=$(env_value S3_MEDIA_BUCKET)
capacity=$(env_value GARAGE_CAPACITY)
capacity=${capacity:-10GB}

for required in "$key_id" "$key_secret" "$private_bucket" "$media_bucket"; do
	[ -n "$required" ] ||
		fail 'S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET and S3_MEDIA_BUCKET are required'
done
for required in "$media_key_id" "$media_key_secret"; do
	[ -n "$required" ] ||
		fail 'S3_MEDIA_ACCESS_KEY_ID and S3_MEDIA_SECRET_ACCESS_KEY are required (see .env.example)'
done
[ "$private_bucket" != "$media_bucket" ] || fail 'the private and media buckets must differ'
[ "$media_key_id" != "$key_id" ] ||
	fail 'S3_MEDIA_ACCESS_KEY_ID must differ from S3_ACCESS_KEY_ID'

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

# 2. Access keys. The ids and secrets are the ones in .env.
# Imports key $2 (secret $3) with name $1, or checks that it already has that
# secret; $4 is the variable that holds it, for the error.
ensure_key() {
	if key_info=$(garage_cli key info --show-secret "$2" 2>/dev/null); then
		case $key_info in
		*"$3"*) echo "garage-init: access key $1 already exists." ;;
		*) fail "the access key $1 exists with a secret different from $4" ;;
		esac
	else
		# The output repeats the secret: discard it.
		garage_cli key import --yes -n "$1" "$2" "$3" >/dev/null
		echo "garage-init: access key $1 imported."
	fi
}

ensure_key erp-app "$key_id" "$key_secret" S3_SECRET_ACCESS_KEY
ensure_key erp-api-media "$media_key_id" "$media_key_secret" S3_MEDIA_SECRET_ACCESS_KEY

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

# The api's key: objects of the media bucket and nothing else; enforced on every
# run, in case someone granted it more by hand.
garage_cli bucket allow --read --write "$media_bucket" --key "$media_key_id" >/dev/null
garage_cli bucket deny --read --write --owner "$private_bucket" --key "$media_key_id" >/dev/null

# 4. Public read only on the media bucket; enforced on every run.
garage_cli bucket website --allow "$media_bucket" >/dev/null
garage_cli bucket website --deny "$private_bucket" >/dev/null
echo "garage-init: website access on $media_bucket only. Done."
