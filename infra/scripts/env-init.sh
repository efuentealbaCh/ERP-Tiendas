#!/bin/sh
# Creates .env from .env.example with random secrets. It never overwrites an
# existing .env: the database and Garage volumes keep the first secrets they saw.
#
# Usage: pnpm env:init (Linux, or Git Bash on Windows)
set -eu
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../.."

if [ -e .env ] || [ -L .env ]; then
	echo 'env-init: .env already exists; nothing was changed.' >&2
	exit 1
fi

# Prints $1 random bytes as lowercase hexadecimal (safe inside a URL).
random_hex() {
	head -c "$1" /dev/urandom | od -An -v -tx1 | tr -d ' \n'
}

# SECRET_<NAME> replaces the whole value of <NAME>. They travel to awk through the
# environment so they never show up in a process list.
SECRET_POSTGRES_PASSWORD=$(random_hex 24)
SECRET_ERP_OWNER_PASSWORD=$(random_hex 24)
SECRET_ERP_APP_PASSWORD=$(random_hex 24)
SECRET_ERP_PLATFORM_PASSWORD=$(random_hex 24)
SECRET_VALKEY_PASSWORD=$(random_hex 24)
SECRET_BETTER_AUTH_SECRET=$(random_hex 32)
SECRET_SALE_TOKEN_SECRET=$(random_hex 32)
SECRET_BOOKING_TOKEN_SECRET=$(random_hex 32)
# Garage formats: the RPC secret is 32 bytes; a key id is "GK" plus 12 bytes and
# its secret 32 bytes. `pnpm infra:init` imports both keys into Garage; the
# `MEDIA` one is the api's and only reaches the media bucket.
SECRET_GARAGE_RPC_SECRET=$(random_hex 32)
SECRET_GARAGE_ADMIN_TOKEN=$(random_hex 32)
SECRET_S3_ACCESS_KEY_ID=GK$(random_hex 12)
SECRET_S3_SECRET_ACCESS_KEY=$(random_hex 32)
SECRET_S3_MEDIA_ACCESS_KEY_ID=GK$(random_hex 12)
SECRET_S3_MEDIA_SECRET_ACCESS_KEY=$(random_hex 32)
export SECRET_POSTGRES_PASSWORD SECRET_ERP_OWNER_PASSWORD SECRET_ERP_APP_PASSWORD \
	SECRET_ERP_PLATFORM_PASSWORD SECRET_VALKEY_PASSWORD SECRET_BETTER_AUTH_SECRET \
	SECRET_SALE_TOKEN_SECRET SECRET_BOOKING_TOKEN_SECRET SECRET_GARAGE_RPC_SECRET \
	SECRET_GARAGE_ADMIN_TOKEN SECRET_S3_ACCESS_KEY_ID SECRET_S3_SECRET_ACCESS_KEY \
	SECRET_S3_MEDIA_ACCESS_KEY_ID SECRET_S3_MEDIA_SECRET_ACCESS_KEY

content=$(awk '
	# Replaces the placeholder password of a connection URL, keeping host and database.
	function fill_url(line, secret_name) {
		if (!sub(/:change_me@/, ":" ENVIRON[secret_name] "@", line)) {
			print "env-init: no placeholder password in: " line > "/dev/stderr"
			failed = 1
		}
		return line
	}
	{ sub(/\r$/, "") }
	/^[A-Z0-9_]+=/ {
		name = substr($0, 1, index($0, "=") - 1)
		if (("SECRET_" name) in ENVIRON) {
			print name "=" ENVIRON["SECRET_" name]
			filled[name] = 1
			next
		}
		if (name == "DATABASE_URL") { print fill_url($0, "SECRET_ERP_APP_PASSWORD"); next }
		if (name == "DATABASE_URL_PLATFORM") { print fill_url($0, "SECRET_ERP_PLATFORM_PASSWORD"); next }
		if (name == "DATABASE_URL_MIGRATIONS") { print fill_url($0, "SECRET_ERP_OWNER_PASSWORD"); next }
		if (name == "VALKEY_URL") { print fill_url($0, "SECRET_VALKEY_PASSWORD"); next }
		if (index($0, "change_me")) {
			print "env-init: no secret is generated for " name > "/dev/stderr"
			failed = 1
		}
	}
	{ print }
	END {
		for (key in ENVIRON) {
			if (key ~ /^SECRET_/ && !(substr(key, 8) in filled)) {
				print "env-init: " substr(key, 8) " is missing in .env.example" > "/dev/stderr"
				failed = 1
			}
		}
		exit failed
	}
' .env.example)

# noclobber: fail instead of overwriting if .env appeared in the meantime.
(
	umask 077
	set -C
	printf '%s\n' "$content" >.env
)

echo 'env-init: .env created with random secrets.'
