#!/bin/sh
# Smoke test of the production stack: `pnpm stack:up && pnpm stack:init && pnpm smoke`.
# It runs every check, prints one line per result and exits 1 if any of them
# failed (2 on wrong usage). It never prints secrets, client addresses or
# response bodies.
#
# Usage: pnpm smoke [base-url] [--read-only | --allow-writes]
#   base-url        default: $SMOKE_BASE_URL, else https://localhost
#   --read-only     only checks that change nothing
#   --allow-writes  also run the S3 and job checks on a stack that is not local
#
# Writes (a test object in each bucket and a ping job, all removed afterwards; no
# users and no email, ever) are on by default only when both the URL and the
# running stack are `localhost`. Any other target is read-only unless
# --allow-writes is given. The access checks run in both modes: they only move
# the request limit counters, as any request does.
#
# The container, database, port, network, bucket and client-address checks need
# Docker and the stack on this machine (SMOKE_DOCKER):
#   auto (default)  required for localhost; otherwise they run if the stack here
#                   serves the host of base-url, and are reported as skipped if not
#   required        fail when they cannot run (use it on the VPS)
#   off             only HTTP checks
#
# Other variables: SMOKE_HTTP_URL, SMOKE_S3_URL, SMOKE_MEDIA_URL (derived from
# base-url), SMOKE_TIMEOUT (seconds per request, 15), SMOKE_JOB_TIMEOUT_MS
# (20000), COMPOSE_PROJECT_NAME. Bucket names, region and S3 key come from the
# environment or .env.
#
# Linux, or Git Bash on Windows.
set -eu
SCRIPT_NAME=smoke
cd "$(dirname "$0")/.."/..
. infra/scripts/lib.sh

usage() {
	echo 'usage: smoke.sh [base-url] [--read-only | --allow-writes]' >&2
	exit 2
}

base_url=${SMOKE_BASE_URL:-https://localhost}
writes=auto
for argument in "$@"; do
	case $argument in
	--read-only)
		[ "$writes" != on ] || usage
		writes=off
		;;
	--allow-writes)
		[ "$writes" != off ] || usage
		writes=on
		;;
	--) ;;
	https://*) base_url=$argument ;;
	*) usage ;;
	esac
done

base_url=${base_url%/}
case $base_url in
https://*) ;;
*) fail 'the base URL must start with https://' ;;
esac
authority=${base_url#https://}
case $authority in
*/* | *@* | *\?* | '') fail 'the base URL must be only https://host[:port]' ;;
esac
host=${authority%%:*}
port=443
[ "$authority" = "$host" ] || port=${authority#*:}

http_url=${SMOKE_HTTP_URL:-http://$host}
s3_url=${SMOKE_S3_URL:-https://s3.$authority}
media_url=${SMOKE_MEDIA_URL:-https://media.$authority}
http_url=${http_url%/}
s3_url=${s3_url%/}
media_url=${media_url%/}

docker_mode=${SMOKE_DOCKER:-auto}
case $docker_mode in
auto | required | off) ;;
*) fail 'SMOKE_DOCKER must be auto, required or off' ;;
esac
request_timeout=${SMOKE_TIMEOUT:-15}
private_bucket=$(env_value S3_BUCKET)
private_bucket=${private_bucket:-erp-private}
media_bucket=$(env_value S3_MEDIA_BUCKET)
media_bucket=${media_bucket:-erp-media}

passed=0
failed=0
skipped=0
pass() {
	passed=$((passed + 1))
	echo "ok    $1"
}
flunk() {
	failed=$((failed + 1))
	echo "FAIL  $1: $2"
}
skip() {
	skipped=$((skipped + 1))
	echo "skip  $1: $2"
}

# curl over IPv4. Only localhost accepts Caddy's own certificate authority; any
# other target must present a valid certificate. *.localhost is pinned to the
# loopback address because not every resolver knows those names.
request() {
	if [ "$host" = localhost ]; then
		curl -4 -sS --max-time "$request_timeout" -k --noproxy '*' \
			--resolve "localhost:$port:127.0.0.1" \
			--resolve "s3.localhost:$port:127.0.0.1" \
			--resolve "media.localhost:$port:127.0.0.1" \
			--resolve 'localhost:80:127.0.0.1' "$@"
	else
		curl -4 -sS --max-time "$request_timeout" "$@"
	fi
}

# Runs a request (curl arguments) and leaves the status in $status, the redirect
# target in $location, the content type in $content_type and the body in $body.
# A network or TLS error gives status 000 and the reason in $curl_error.
fetch() {
	if response=$(request -w '\n%{http_code}|%{redirect_url}|%{content_type}' "$@" 2>&1); then
		curl_error=
	else
		# curl's own message (it can share a line with the -w output); it does
		# not repeat the query string.
		curl_error=$(printf '%s\n' "$response" | grep -o -m 1 'curl: ([0-9]*).*' || echo 'curl failed')
	fi
	last=$(printf '%s\n' "$response" | tail -n 1)
	body=$(printf '%s\n' "$response" | sed '$d')
	status=${last%%|*}
	rest=${last#*|}
	location=${rest%%|*}
	content_type=${rest#*|}
	[ -z "$curl_error" ] || status=000
}

got() {
	if [ -n "$curl_error" ]; then
		printf '%s' "$curl_error"
	else
		printf 'got HTTP %s' "$status"
	fi
}

# expect_status <name> <status> <curl arguments...>
expect_status() {
	name=$1
	expected=$2
	shift 2
	fetch "$@"
	if [ "$status" = "$expected" ]; then
		pass "$name"
	else
		flunk "$name" "expected HTTP $expected, $(got)"
	fi
}

# --- Docker: is the stack of this project here, and does it serve base-url? ------

stack_here=false
stack_reason=
project=
containers=
caddy_domain=
if [ "$docker_mode" = off ]; then
	stack_reason='SMOKE_DOCKER=off'
elif ! docker info >/dev/null 2>&1; then
	stack_reason='Docker is not available'
else
	project=$(project_name)
	if [ -z "$project" ]; then
		stack_reason='Compose cannot read the configuration (is there a .env?)'
	else
		containers=$(docker ps -a -q --filter "label=com.docker.compose.project=$project" \
			--filter 'label=com.docker.compose.oneoff=False')
		caddy_id=$(docker ps -a -q --filter "label=com.docker.compose.project=$project" \
			--filter 'label=com.docker.compose.service=caddy' | head -n 1)
		if [ -z "$caddy_id" ]; then
			stack_reason="project $project has no caddy container here"
		else
			caddy_domain=$(docker inspect "$caddy_id" --format '{{range .Config.Env}}{{println .}}{{end}}' |
				sed -n 's/^DOMAIN=//p' | tr -d '\r')
			if [ "$caddy_domain" = "$host" ]; then
				stack_here=true
			else
				stack_reason="the stack of project $project serves another domain"
			fi
		fi
	fi
fi

# On localhost the stack is on this machine by definition, so a missing or broken
# one is a failure, never a skip.
docker_required=false
if [ "$docker_mode" = required ] || { [ "$docker_mode" = auto ] && [ "$host" = localhost ]; }; then
	docker_required=true
fi

if [ "$writes" = auto ]; then
	if [ "$host" = localhost ] && { [ "$caddy_domain" = localhost ] || [ -z "$caddy_domain" ]; }; then
		writes=on
	else
		writes=off
	fi
fi

mode=read-only
[ "$writes" = off ] || mode='with write checks'
echo "smoke: $base_url ($mode${project:+, Compose project $project})"

# --- Containers -----------------------------------------------------------------

check_containers() {
	table=
	if [ -n "$containers" ]; then
		# One line per container: service status health exit-code network
		# publish-all published-ports.
		# shellcheck disable=SC2086
		table=$(docker inspect $containers --format '{{index .Config.Labels "com.docker.compose.service"}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.State.ExitCode}} {{.HostConfig.NetworkMode}} {{.HostConfig.PublishAllPorts}} {{range $port, $bindings := .HostConfig.PortBindings}}{{if $bindings}}{{$port}},{{end}}{{end}}' | tr -d '\r')
	fi

	required='caddy web api workers postgres valkey garage'
	# The local release gate must catch outgoing email.
	[ "$host" != localhost ] || required="$required mailpit"
	present=$(printf '%s\n' "$table" | awk 'NF { print $1 }')
	# Anything else running in the project must be healthy too.
	for service in $(printf '%s\n' $required $present | awk '!seen[$0]++'); do
		[ "$service" != migrate ] || continue
		lines=$(printf '%s\n' "$table" | awk -v s="$service" '$1 == s { print $2, $3 }')
		if [ -z "$lines" ]; then
			flunk "service $service is healthy" 'there is no container'
		elif printf '%s\n' "$lines" | grep -qvx 'running healthy'; then
			flunk "service $service is healthy" "state: $(printf '%s' "$lines" | tr '\n' ';')"
		else
			pass "service $service is healthy"
		fi
	done

	migrate=$(printf '%s\n' "$table" | awk '$1 == "migrate" { print $2, $4 }')
	if [ "$migrate" = 'exited 0' ]; then
		pass 'migrate finished with exit code 0'
	else
		flunk 'migrate finished with exit code 0' "state and exit code: ${migrate:-no container}"
	fi

	if [ "$host" != localhost ]; then
		if printf '%s\n' "$present" | grep -qx mailpit; then
			flunk 'Mailpit is not deployed' 'compose.local.yaml must never run on the VPS'
		else
			pass 'Mailpit is not deployed'
		fi
	fi

	# Only on localhost, Mailpit may publish its API, and only on 127.0.0.1
	# (`pnpm test:web` reads the emails there). It is checked on its own below.
	local_mailpit=
	[ "$host" != localhost ] || local_mailpit=mailpit
	exposed=$(printf '%s\n' "$table" | awk -v local_mailpit="$local_mailpit" '
		NF && $1 != "caddy" && ($5 == "host" || $6 == "true" || ($7 != "" && $1 != local_mailpit)) {
			printf "%s (%s) ", $1, ($5 == "host" ? "host network" : ($6 == "true" ? "publishes all ports" : $7))
		}')
	caddy_ports=$(printf '%s\n' "$table" | awk '$1 == "caddy" { print $7 }' | tr ',' '\n' |
		sed '/^$/d' | sort | tr '\n' ' ')
	if [ -n "$exposed" ]; then
		flunk 'only caddy publishes ports' "also: $exposed"
	elif [ "$caddy_ports" != '443/tcp 443/udp 80/tcp ' ]; then
		flunk 'only caddy publishes ports' "caddy must publish exactly 80/tcp, 443/tcp and 443/udp; it publishes: ${caddy_ports:-nothing}"
	else
		pass 'only caddy publishes ports (80 and 443)'
	fi

	[ -n "$local_mailpit" ] || return 0
	mailpit_id=$(docker ps -a -q --filter "label=com.docker.compose.project=$project" \
		--filter 'label=com.docker.compose.service=mailpit' | head -n 1)
	[ -n "$mailpit_id" ] || return 0 # Already reported as a missing service.
	bindings=$(docker inspect "$mailpit_id" --format '{{range $port, $list := .HostConfig.PortBindings}}{{range $list}}{{.HostIp}}:{{.HostPort}}->{{$port}} {{end}}{{end}}' |
		tr -d '\r')
	case $bindings in
	'' | '127.0.0.1:8025->8025/tcp ') pass 'Mailpit is only reachable from this machine' ;;
	*) flunk 'Mailpit is only reachable from this machine' "it publishes: $bindings" ;;
	esac
}

check_database() {
	name='database: erp_app and erp_platform have no SUPERUSER or BYPASSRLS, own nothing; tenant tables have RLS'
	if ! report=$(postgres_sh 'exec psql --no-psqlrc -qtAX -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
		<infra/scripts/sql/verify-database.sql 2>&1); then
		flunk "$name" "the query could not run: $(printf '%s' "$report" | head -n 1)"
		return
	fi
	report=$(printf '%s' "$report" | tr -d '\r')
	if [ "$report" = checked ]; then
		pass "$name"
	else
		flunk "$name" "$(printf '%s\n' "$report" | grep -vx checked | tr '\n' ';')"
	fi
}

# service_id <service>: its container in this project, if there is one.
service_id() {
	docker ps -a -q --filter "label=com.docker.compose.project=$project" \
		--filter "label=com.docker.compose.service=$1" | head -n 1
}

# The addresses of a container, one per line.
service_ips() {
	id=$(service_id "$1")
	[ -n "$id" ] || return 0
	docker inspect "$id" --format '{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}' |
		tr -d '\r' | sed '/^$/d'
}

check_networks() {
	backend=${project}_backend
	internal=$(docker network inspect "$backend" --format '{{.Internal}}' 2>/dev/null | tr -d '\r') || internal=
	if [ "$internal" = true ]; then
		pass 'the backend network is internal'
	else
		flunk 'the backend network is internal' "network $backend: internal=${internal:-not found}"
	fi

	# One line per container: service and the names of its networks.
	# shellcheck disable=SC2086
	memberships=$([ -z "$containers" ] ||
		docker inspect $containers --format '{{index .Config.Labels "com.docker.compose.service"}} {{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}' |
		tr -d '\r')

	wrong=$(printf '%s\n' "$memberships" | awk -v egress="${project}_egress" '
		NF {
			joined = 0
			for (i = 2; i <= NF; i++) if ($i == egress) joined = 1
			if (joined != ($1 == "workers")) printf "%s ", $1
		}')
	if [ -z "$wrong" ] && printf '%s\n' "$memberships" | grep -q '^workers '; then
		pass 'only the workers use the egress network'
	else
		flunk 'only the workers use the egress network' "wrong membership: ${wrong:-there is no workers container}"
	fi

	wrong=$(printf '%s\n' "$memberships" | awk -v backend="$backend" '
		($1 == "postgres" || $1 == "valkey" || $1 == "migrate") && (NF != 2 || $2 != backend) { printf "%s ", $1 }')
	if [ -z "$wrong" ]; then
		pass 'postgres, valkey and migrate are only on the backend network'
	else
		flunk 'postgres, valkey and migrate are only on the backend network' "also elsewhere: $wrong"
	fi

	# Behaviour, without depending on the internet: no default route means no way
	# out. The workers are the positive control.
	name='postgres and valkey have no route out; the workers do'
	routes() {
		docker compose -f compose.yaml exec -T "$1" cat /proc/net/route </dev/null 2>/dev/null |
			tr -d '\r'
	}
	wrong=
	for service in postgres valkey workers; do
		table=$(routes "$service") || table=
		if [ -z "$table" ]; then
			wrong="$wrong$service (cannot read its routes) "
			continue
		fi
		has_default=false
		printf '%s\n' "$table" | awk '$2 == "00000000" { found = 1 } END { exit !found }' &&
			has_default=true
		expected=false
		[ "$service" != workers ] || expected=true
		[ "$has_default" = "$expected" ] || wrong="$wrong$service (default route: $has_default) "
	done
	if [ -z "$wrong" ]; then
		pass "$name"
	else
		flunk "$name" "$wrong"
	fi

	# By name and by address: not resolving a name alone would prove little.
	name='the web cannot reach PostgreSQL or Valkey'
	blocked='postgres:5432 valkey:6379'
	for ip in $(service_ips postgres); do blocked="$blocked $ip:5432"; done
	for ip in $(service_ips valkey); do blocked="$blocked $ip:6379"; done
	if output=$(docker compose -f compose.yaml exec -T -e "BLOCKED=$blocked" web \
		bun -e "$(cat infra/scripts/smoke/tcp-isolation.js)" </dev/null 2>&1); then
		pass "$name"
	else
		flunk "$name" "$(printf '%s' "$output" | tail -n 1)"
	fi
}

# The right password over TCP, on loopback and on the network address: the
# rejection must come from pg_hba.conf, not from anything else. The password
# never leaves the container.
check_superuser_access() {
	name='the PostgreSQL superuser is rejected over TCP (Unix socket only)'
	if report=$(postgres_sh 'for address in 127.0.0.1 "$(hostname -i | cut -d " " -f 1)"; do
			if answer=$(PGPASSWORD="$POSTGRES_PASSWORD" PGCONNECT_TIMEOUT=5 psql --no-psqlrc -w -qtAX \
				-h "$address" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT 1" 2>&1); then
				echo "it logged in through $address"
			else
				case $answer in
				*"pg_hba.conf rejects connection"*) ;;
				*) echo "through $address it failed for another reason" ;;
				esac
			fi
		done' </dev/null 2>&1); then
		if [ -z "$report" ]; then
			pass "$name"
		else
			flunk "$name" "$(printf '%s' "$report" | tr -d '\r' | tr '\n' ';')"
		fi
	else
		flunk "$name" 'the check could not run in the postgres container'
	fi
}

# A client sends an X-Forwarded-For of its own (an address reserved for
# documentation). The request limit counters show which address the api counted:
# Caddy must have replaced the header. One request to a route with the default
# limit (300 per minute and address), so repeated runs never reach it. The keys
# hold client addresses: they are never printed.
check_client_address() {
	name='a client X-Forwarded-For does not change the address that is counted'
	spoofed=203.0.113.$(($$ % 253 + 1))
	fetch -H "X-Forwarded-For: $spoofed" "$base_url/api/auth/me"
	if [ "$status" != 401 ]; then
		flunk "$name" "expected HTTP 401, $(got)"
		return
	fi
	if ! keys=$(docker compose -f compose.yaml exec -T valkey sh -c \
		'REDISCLI_AUTH="$VALKEY_PASSWORD" exec valkey-cli --scan --pattern "$1"' \
		sh 'throttle:default:GET /auth/me:ip:*' </dev/null 2>/dev/null); then
		flunk "$name" 'could not read the counters in Valkey'
		return
	fi
	counted=$(printf '%s\n' "$keys" | tr -d '\r' | sed -n 's/^throttle:default:GET \/auth\/me:ip://p')
	if [ -z "$counted" ]; then
		flunk "$name" 'the request left no counter in Valkey, so nothing was proved'
	elif printf '%s\n' "$counted" | grep -qF "$spoofed"; then
		flunk "$name" 'the api counted the address sent by the client'
	else
		# Counting the proxy instead would put every client under one limit.
		for ip in $(service_ips caddy); do
			if printf '%s\n' "$counted" | grep -qxE "(::ffff:)?$(printf '%s' "$ip" | sed 's/\./\\./g')"; then
				flunk "$name" 'the api counted the address of the proxy'
				return
			fi
		done
		pass "$name"
	fi
}

# Website access is what makes a Garage bucket readable without a signature.
check_bucket_access() {
	for pair in "$private_bucket:false" "$media_bucket:true"; do
		bucket=${pair%:*}
		expected=${pair#*:}
		name="bucket $bucket has public website access: $expected"
		if ! info=$(docker compose -f compose.yaml exec -T -e RUST_LOG=warn garage \
			/garage bucket info "$bucket" </dev/null 2>/dev/null); then
			flunk "$name" 'Garage cannot describe the bucket (was `pnpm stack:init` run?)'
			continue
		fi
		actual=$(printf '%s\n' "$info" | sed -n 's/^ *Website access: *\([a-z]*\).*/\1/p' | tr -d '\r')
		if [ "$actual" = "$expected" ]; then
			pass "$name"
		else
			flunk "$name" "found: ${actual:-unreadable output}"
		fi
	done
}

if [ "$stack_here" = true ]; then
	check_containers
	check_database
	check_bucket_access
	check_networks
	check_superuser_access
elif [ "$docker_required" = true ]; then
	flunk 'container, port, network, database and bucket checks' "$stack_reason"
else
	skip 'container, port, network, database and bucket checks' "$stack_reason"
fi

# --- HTTP through Caddy ---------------------------------------------------------

fetch "$http_url/"
expected_location=$base_url/
case $status in
301 | 308)
	if [ "$location" = "$expected_location" ]; then
		pass 'HTTP redirects to HTTPS'
	else
		flunk 'HTTP redirects to HTTPS' "redirects to ${location%%\?*}, expected $expected_location"
	fi
	;;
*) flunk 'HTTP redirects to HTTPS' "expected HTTP 301 or 308, $(got)" ;;
esac

fetch "$base_url/"
if [ "$status" != 200 ]; then
	flunk 'web serves the home page' "expected HTTP 200, $(got)"
else
	case "$content_type|$body" in
	text/html*'<title>ERP-Tiendas'*) pass 'web serves the home page' ;;
	*) flunk 'web serves the home page' 'the answer is not the ERP-Tiendas HTML page' ;;
	esac
fi

expect_status 'web /healthz answers 200' 200 "$base_url/healthz"

fetch "$base_url/api/health"
if [ "$status" != 200 ]; then
	flunk '/api/health answers 200' "$(got)"
elif [ "$body" != '{"status":"ok"}' ]; then
	flunk '/api/health answers 200' 'unexpected body'
else
	pass '/api/health answers 200'
fi

# expect_header <name> <url> <header name> <extended regex the value must match>
expect_header() {
	# No -o /dev/null: with MSYS_NO_PATHCONV the Windows curl cannot open it.
	if ! response=$(request -D - "$2" 2>/dev/null); then
		flunk "$1" 'the request failed'
		return
	fi
	# Only the header block: it ends at the first empty line.
	headers=$(printf '%s\n' "$response" | tr -d '\r' | sed '/^$/q')
	if printf '%s\n' "$headers" | grep -qiE "^$3: *$4\$"; then
		pass "$1"
	else
		flunk "$1" "missing or unexpected $3 header"
	fi
}

expect_header 'sends Strict-Transport-Security' "$base_url/ingresar" Strict-Transport-Security 'max-age=[0-9]+'
expect_header 'sends X-Content-Type-Options' "$base_url/ingresar" X-Content-Type-Options 'nosniff'
expect_header 'sends Referrer-Policy' "$base_url/ingresar" Referrer-Policy 'strict-origin-when-cross-origin'
expect_header 'forbids framing' "$base_url/ingresar" X-Frame-Options 'DENY'
# The catalog reads barcodes with the camera (phase 2, D16): only this origin.
expect_header 'allows the camera only to the app' "$base_url/ingresar" Permissions-Policy \
	'camera=\(self\), microphone=\(\), geolocation=\(\)'

# --- Access (phase 1) -------------------------------------------------------------
# No account, no session and no email: safe on the VPS. Nothing here uses the
# login or the emailed-link routes, whose limits are low.

# expect_api_error <name> <status> <code> <curl arguments...>
expect_api_error() {
	name=$1
	expected=$2
	code=$3
	shift 3
	fetch "$@"
	if [ "$status" != "$expected" ]; then
		flunk "$name" "expected HTTP $expected, $(got)"
		return
	fi
	case $body in
	*"\"code\":\"$code\""*) pass "$name" ;;
	*) flunk "$name" "HTTP $status without the code $code" ;;
	esac
}

# Well-formed ids that belong to nothing.
nobody=00000000-0000-7000-8000-000000000000
expect_api_error 'the session route answers 401 without a session' 401 UNAUTHENTICATED \
	"$base_url/api/auth/me"
expect_api_error 'a business route answers 401 without a session' 401 UNAUTHENTICATED \
	"$base_url/api/businesses/$nobody"
expect_api_error 'a platform route answers 401 without a session' 401 UNAUTHENTICATED \
	"$base_url/api/platform/businesses"

# Signing out without a session changes nothing, so it also serves as the
# positive control: the same request is accepted with the origin of the app.
expect_api_error 'a POST from another origin answers 403' 403 ORIGIN_NOT_ALLOWED \
	-X POST -H 'Origin: https://attacker.example' "$base_url/api/auth/sign-out"
expect_status 'the same POST from the origin of the app answers 200' 200 \
	-X POST -H "Origin: $base_url" "$base_url/api/auth/sign-out"

# Better Auth clears its __Secure- session cookie over HTTPS with Secure,
# HttpOnly, Path=/ and no Domain.
check_access_cookie() {
	name='the session cookie keeps Secure, HttpOnly, Path=/ and no Domain'
	if ! response=$(request -D - -X POST -H "Origin: $base_url" "$base_url/api/auth/sign-out" 2>/dev/null); then
		flunk "$name" 'the request failed'
		return
	fi
	cookie=$(printf '%s\n' "$response" | tr -d '\r' | grep -iE '^set-cookie: *(__Secure-)?better-auth\.session_token=' || :)
	if [ -z "$cookie" ]; then
		flunk "$name" 'signing out does not clear the Better Auth session cookie'
	elif ! printf '%s\n' "$cookie" | grep -qiE '; *Secure(;|$)' ||
		! printf '%s\n' "$cookie" | grep -qiE '; *HttpOnly(;|$)' ||
		! printf '%s\n' "$cookie" | grep -qiE '; *Path=/(;|$)' ||
		printf '%s\n' "$cookie" | grep -qiE '; *Domain='; then
		flunk "$name" 'it needs Secure, HttpOnly and Path=/, and no Domain'
	else
		pass "$name"
	fi
}
check_access_cookie

if [ "$stack_here" = true ]; then
	check_client_address
elif [ "$docker_required" = true ]; then
	flunk 'a client X-Forwarded-For does not change the address that is counted' "$stack_reason"
else
	skip 'a client X-Forwarded-For does not change the address that is counted' "$stack_reason"
fi

# The pages carry a CSP with a nonce of their own on every request: no inline or
# evaluated script gets in without it, and the page's scripts carry it. The only
# other source is 'wasm-unsafe-eval', for the camera barcode reader (WebAssembly).
check_csp() {
	name='the web sends a CSP with a nonce per request'
	previous=
	for attempt in 1 2; do
		if ! response=$(request -D - "$base_url/ingresar" 2>/dev/null); then
			flunk "$name" "request $attempt failed"
			return
		fi
		response=$(printf '%s\n' "$response" | tr -d '\r')
		policy=$(printf '%s\n' "$response" | sed '/^$/q' |
			sed -n 's/^[Cc]ontent-[Ss]ecurity-[Pp]olicy: *//p')
		if [ -z "$policy" ]; then
			flunk "$name" 'there is no Content-Security-Policy header'
			return
		fi
		# One directive per line.
		directives=$(printf '%s\n' "$policy" | tr ';' '\n' | sed 's/^ *//; s/ *$//')
		for directive in "default-src 'self'" "frame-ancestors 'none'" "object-src 'none'" "base-uri 'self'"; do
			if ! printf '%s\n' "$directives" | grep -qxF "$directive"; then
				flunk "$name" "missing: $directive"
				return
			fi
		done
		nonce=$(printf '%s\n' "$directives" |
			sed -n "s/^script-src 'self' 'nonce-\([A-Za-z0-9+\/=_-]\{16,\}\)' 'wasm-unsafe-eval'\$/\1/p")
		if [ -z "$nonce" ]; then
			flunk "$name" "script-src is not exactly 'self', one nonce and 'wasm-unsafe-eval'"
			return
		fi
		if ! printf '%s\n' "$response" | sed '1,/^$/d' | grep -qF "nonce=\"$nonce\""; then
			flunk "$name" 'the scripts of the page do not carry the nonce'
			return
		fi
		if [ "$nonce" = "$previous" ]; then
			flunk "$name" 'two requests got the same nonce'
			return
		fi
		previous=$nonce
	done
	pass "$name"
}
check_csp

# --- Storage ----------------------------------------------------------------------

# A key that cannot exist: the answers must not depend on any real object.
probe="smoke-probe-$$-$(date +%s)"
expect_status 'S3 denies an anonymous request to its root' 403 "$s3_url/"
expect_status 'S3 denies an anonymous listing of the private bucket' 403 "$s3_url/$private_bucket/"
expect_status 'S3 denies an anonymous read of the private bucket' 403 "$s3_url/$private_bucket/$probe"
# 404 comes from Garage's website endpoint; a broken route would give 502.
expect_status 'media answers 404 for a missing object' 404 "$media_url/$probe"
expect_status 'media does not expose the private bucket by path' 404 "$media_url/$private_bucket/$probe"
# A cached error would outlive its cause.
fetch -D - "$media_url/$probe"
if [ "$status" != 404 ]; then
	flunk 'media does not cache a 404' "expected HTTP 404, $(got)"
elif printf '%s\n' "$body" | tr -d '\r' | sed '/^$/q' | grep -qi '^cache-control:.*immutable'; then
	flunk 'media does not cache a 404' 'the 404 is marked immutable'
else
	pass 'media does not cache a 404'
fi

# --- Write checks ---------------------------------------------------------------

cleanup_pending=false
url_private_delete=
url_media_delete=
url_image_delete=

# Presigned URLs carry a signature: curl reads them from standard input, so they
# are neither printed nor visible in a process list.
fetch_signed() {
	signed_url=$1
	shift
	fetch "$@" -K - <<EOF
url = "$signed_url"
EOF
}

cleanup() {
	[ "$cleanup_pending" = true ] || return 0
	cleanup_pending=false
	for url in "$url_private_delete" "$url_media_delete" "$url_image_delete"; do
		[ -n "$url" ] || continue
		fetch_signed "$url" -X DELETE
		case $status in
		204 | 200 | 404) ;;
		*) echo "smoke: WARNING: could not delete a test object under smoke/ ($(got))" >&2 ;;
		esac
	done
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

check_s3() {
	key_id=$(env_value S3_ACCESS_KEY_ID)
	key_secret=$(env_value S3_SECRET_ACCESS_KEY)
	region=$(env_value S3_REGION)
	region=${region:-garage}
	if [ -z "$key_id" ] || [ -z "$key_secret" ]; then
		flunk 'signed S3 upload and download' 'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required'
		return
	fi
	object="smoke/$probe.txt"
	content="erp-tiendas smoke $probe"

	if ! urls=$(printf '%s\n' "$s3_url" "$region" "$key_id" "$key_secret" \
		"PUT $private_bucket/$object" "GET $private_bucket/$object" "DELETE $private_bucket/$object" \
		"PUT $media_bucket/$object" "DELETE $media_bucket/$object" |
		docker compose -f compose.yaml exec -T api bun -e "$(cat infra/scripts/smoke/presign.js)" 2>/dev/null); then
		flunk 'signed S3 upload and download' 'could not sign the URLs in the api container'
		return
	fi
	urls=$(printf '%s' "$urls" | tr -d '\r')
	signed() { printf '%s\n' "$urls" | sed -n "$1p"; }
	url_private_put=$(signed 1)
	url_private_get=$(signed 2)
	url_private_delete=$(signed 3)
	url_media_put=$(signed 4)
	url_media_delete=$(signed 5)
	cleanup_pending=true

	fetch_signed "$url_private_put" -X PUT -H 'Content-Type: text/plain' --data-binary "$content"
	if [ "$status" != 200 ]; then
		flunk 'signed upload to the private bucket' "$(got)"
		return
	fi
	pass 'signed upload to the private bucket'

	fetch_signed "$url_private_get"
	if [ "$status" = 200 ] && [ "$body" = "$content" ]; then
		pass 'signed download returns what was uploaded'
	else
		flunk 'signed download returns what was uploaded' "$(got), or the content differs"
	fi

	# A changed signature must be rejected, or any signed URL would prove nothing.
	last_char=${url_private_get#"${url_private_get%?}"}
	other_char=0
	[ "$last_char" != 0 ] || other_char=1
	fetch_signed "${url_private_get%?}$other_char"
	if [ "$status" = 403 ]; then
		pass 'S3 rejects a tampered signature'
	else
		flunk 'S3 rejects a tampered signature' "expected HTTP 403, $(got)"
	fi

	expect_status 'S3 denies an anonymous read of an existing private object' 403 \
		"$s3_url/$private_bucket/$object"
	expect_status 'media does not serve an existing private object' 404 "$media_url/$object"
	expect_status 'media does not serve it with the bucket in the path either' 404 \
		"$media_url/$private_bucket/$object"

	# Positive control: the same kind of request works for the public bucket, so
	# the two 404 above are not just a broken route.
	fetch_signed "$url_media_put" -X PUT -H 'Content-Type: text/plain' --data-binary "$content"
	if [ "$status" != 200 ]; then
		flunk 'media serves a public object anonymously' "the signed upload failed: $(got)"
	else
		fetch "$media_url/$object"
		if [ "$status" = 200 ] && [ "$body" = "$content" ]; then
			pass 'media serves a public object anonymously'
		else
			flunk 'media serves a public object anonymously' "$(got), or the content differs"
		fi
	fi

	deleted=true
	for url in "$url_private_delete" "$url_media_delete"; do
		fetch_signed "$url" -X DELETE
		case $status in
		204 | 200) ;;
		*) deleted=false ;;
		esac
	done
	fetch_signed "$url_private_get"
	[ "$status" = 404 ] || deleted=false
	fetch "$media_url/$object"
	[ "$status" = 404 ] || deleted=false
	if [ "$deleted" = true ]; then
		cleanup_pending=false
		pass 'test objects were deleted'
	else
		flunk 'test objects were deleted' "check smoke/ in $private_bucket and $media_bucket"
	fi
}

# The api's own key (S3_MEDIA_*), the one that stores photos and logos: it
# writes the media bucket, which serves the image with the headers set in Caddy,
# and it cannot touch the private bucket (phase 2, R6).
check_media_key() {
	key_id=$(env_value S3_MEDIA_ACCESS_KEY_ID)
	key_secret=$(env_value S3_MEDIA_SECRET_ACCESS_KEY)
	region=$(env_value S3_REGION)
	region=${region:-garage}
	name='the api key uploads an image that media serves'
	if [ -z "$key_id" ] || [ -z "$key_secret" ]; then
		flunk "$name" 'S3_MEDIA_ACCESS_KEY_ID and S3_MEDIA_SECRET_ACCESS_KEY are required'
		return
	fi
	image="smoke/$probe.webp"
	if ! urls=$(printf '%s\n' "$s3_url" "$region" "$key_id" "$key_secret" \
		"PUT $media_bucket/$image" "DELETE $media_bucket/$image" \
		"PUT $private_bucket/$image" "GET $private_bucket/$image" |
		docker compose -f compose.yaml exec -T api bun -e "$(cat infra/scripts/smoke/presign.js)" 2>/dev/null); then
		flunk "$name" 'could not sign the URLs in the api container'
		return
	fi
	urls=$(printf '%s' "$urls" | tr -d '\r')
	signed() { printf '%s\n' "$urls" | sed -n "$1p"; }
	url_image_put=$(signed 1)
	url_image_delete=$(signed 2)
	cleanup_pending=true

	# A 1x1 WebP, like the variants the api writes.
	# Relative names: on Git Bash the Windows curl cannot open /tmp paths.
	webp=$(mktemp ./.smoke-image.XXXXXX)
	headers=$(mktemp ./.smoke-headers.XXXXXX)
	printf '%s' 'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==' | base64 -d >"$webp"
	fetch_signed "$url_image_put" -X PUT -H 'Content-Type: image/webp' --data-binary "@$webp"
	if [ "$status" != 200 ]; then
		flunk "$name" "the signed upload failed: $(got)"
	elif ! served=$(request -D "$headers" "$media_url/$image" | cksum) ||
		[ "$served" != "$(cksum <"$webp")" ]; then
		flunk "$name" 'media does not return the bytes that were uploaded'
	else
		pass "$name"
		headers_text=$(tr -d '\r' <"$headers")
		wrong=
		# localhost and media.localhost are not one site: compose.local.yaml opens it.
		resource_policy=same-site
		[ "$host" != localhost ] || resource_policy=cross-origin
		for expected in 'content-type: *image/webp' 'cache-control: *public, max-age=31536000, immutable' \
			"content-security-policy: *default-src 'none'; sandbox" "cross-origin-resource-policy: *$resource_policy" \
			'x-content-type-options: *nosniff'; do
			printf '%s\n' "$headers_text" | grep -qiE "^$expected\$" || wrong="$wrong${expected%%:*} "
		done
		if [ -z "$wrong" ]; then
			pass 'media serves the image with its security and cache headers'
		else
			flunk 'media serves the image with its security and cache headers' "missing or unexpected: $wrong"
		fi
	fi
	rm -f "$webp" "$headers"

	fetch_signed "$(signed 3)" -X PUT -H 'Content-Type: image/webp' --data-binary 'x'
	if [ "$status" = 403 ]; then
		pass 'the api key cannot write the private bucket'
	else
		flunk 'the api key cannot write the private bucket' "expected HTTP 403, $(got)"
	fi
	fetch_signed "$(signed 4)"
	if [ "$status" = 403 ]; then
		pass 'the api key cannot read the private bucket'
	else
		flunk 'the api key cannot read the private bucket' "expected HTTP 403, $(got)"
	fi

	fetch_signed "$url_image_delete" -X DELETE
	case $status in
	204 | 200)
		url_image_delete=
		pass 'the test image was deleted'
		;;
	*) flunk 'the test image was deleted' "check smoke/ in $media_bucket ($(got))" ;;
	esac
}

check_job() {
	if output=$(docker compose -f compose.yaml exec -T \
		-e "SMOKE_JOB_TIMEOUT_MS=${SMOKE_JOB_TIMEOUT_MS:-20000}" \
		workers bun -e "$(cat infra/scripts/smoke/job-round-trip.js)" </dev/null 2>&1); then
		pass 'a job round trip through the workers'
	else
		flunk 'a job round trip through the workers' "$(printf '%s' "$output" | tail -n 2 | tr '\n' ' ')"
	fi
}

if [ "$writes" = off ]; then
	skip 'signed S3 upload and download, and the job round trip' \
		'read-only run (--allow-writes enables them)'
elif [ "$stack_here" != true ]; then
	flunk 'signed S3 upload and download, and the job round trip' \
		"they need the stack of this URL on this machine: $stack_reason"
else
	check_s3
	check_media_key
	check_job
fi

cleanup
echo "smoke: $passed passed, $failed failed, $skipped skipped."
[ "$failed" -eq 0 ] || exit 1
