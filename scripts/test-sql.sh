#!/usr/bin/env bash
# Runs every SQL test in supabase/tests/ against a fresh database with every
# migration applied. Fails on the first test that fails.
#
#   npm run test:sql                 throwaway Postgres in a temp folder
#   npm run test:sql -- 0059         only test files whose name contains 0059
#   TEST_DB_URL=postgresql://... npm run test:sql
#                                    an empty database you provide instead
#
# The throwaway database is plain Postgres (initdb from the Postgres on PATH or
# in /usr/lib/postgresql), with supabase/tests/support/supabase-shim.sql
# standing in for the parts of Supabase the migrations use. No Docker needed,
# so it runs in CI and in cloud sessions. Never touches the live project.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
ONLY="${1:-}"

find_bin() {
  if command -v pg_ctl >/dev/null 2>&1; then dirname "$(command -v pg_ctl)"; return; fi
  if command -v pg_config >/dev/null 2>&1 && [ -x "$(pg_config --bindir)/pg_ctl" ]; then pg_config --bindir; return; fi
  ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1
}

TMP=""
cleanup() {
  if [ -n "$TMP" ]; then
    as_pg "$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true
    rm -rf "$TMP"
  fi
}
trap cleanup EXIT

if [ -n "${TEST_DB_URL:-}" ]; then
  DB_URL="$TEST_DB_URL"
else
  PGBIN="$(find_bin)"
  [ -x "$PGBIN/initdb" ] || { echo "test-sql: no Postgres found (need initdb and pg_ctl)" >&2; exit 2; }
  # initdb refuses to run as root; use the postgres user when we are root.
  if [ "$(id -u)" = "0" ]; then
    as_pg() { runuser -u postgres -- "$@"; }
  else
    as_pg() { "$@"; }
  fi
  TMP="$(mktemp -d)"
  chmod 755 "$TMP"
  [ "$(id -u)" = "0" ] && chown postgres "$TMP"
  PORT="${TEST_DB_PORT:-55432}"
  as_pg "$PGBIN/initdb" -D "$TMP/data" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
  as_pg "$PGBIN/pg_ctl" -D "$TMP/data" -l "$TMP/log" -w \
    -o "-p $PORT -k $TMP -c listen_addresses='' -c wal_level=logical -c fsync=off -c synchronous_commit=off -c full_page_writes=off" \
    start >/dev/null
  DB_URL="postgresql://postgres@/postgres?host=$TMP&port=$PORT"
fi

psql_() { psql "$DB_URL" -X -v ON_ERROR_STOP=1 -q "$@"; }

psql_ -f supabase/tests/support/supabase-shim.sql >/dev/null

for f in supabase/migrations/*.sql; do
  name="$(basename "$f")"
  # 0028 drops a trigger on course_creators, a table only the live project
  # ever had (same as scripts/local-db.sh).
  if [ "$name" = "0028_only_staff_make_courses.sql" ]; then
    psql_ -c "create table if not exists public.course_creators (id int)"
  fi
  if ! out="$(psql_ -f "$f" 2>&1)"; then
    echo "$out" >&2
    echo "test-sql: migration $name failed" >&2
    exit 1
  fi
done
echo "test-sql: $(ls supabase/migrations/*.sql | wc -l | tr -d ' ') migrations applied"

pass=0
for f in supabase/tests/*.sql; do
  name="$(basename "$f")"
  if [ -n "$ONLY" ] && [[ "$name" != *"$ONLY"* ]]; then continue; fi
  if out="$(psql_ -f "$f" 2>&1)"; then
    echo "  pass  $name ($(grep -c 'NOTICE:  ok' <<<"$out" || true) checks)"
    pass=$((pass + 1))
  else
    echo "$out" | grep -E "FAIL|ERROR" | head -20 >&2
    echo "  FAIL  $name" >&2
    exit 1
  fi
done
echo "test-sql: $pass test files passed"
