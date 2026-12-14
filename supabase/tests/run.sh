#!/usr/bin/env bash
# Tes migration pada PostgreSQL lokal sementara (bukan Supabase produksi, tidak butuh jaringan).
#   1. stub auth + tabel "lama" fiktif -> snapshot checksum
#   2. terapkan migration + seed
#   3. jalankan 10_eco_tests.sql
#   4. jalankan rollback -> pastikan schema eco hilang & tabel lama identik dengan snapshot
# Jalankan dari root proyek:  bash supabase/tests/run.sh   (perlu root atau user postgres)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
DATA=$(mktemp -d /tmp/radar-pg.XXXXXX); PORT=54329
chmod 755 "$ROOT"; chown postgres "$DATA" 2>/dev/null || true
run_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
cleanup() { run_pg "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT
run_pg "$PGBIN/initdb" -D "$DATA" -A trust >/dev/null
run_pg "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=''" -l "$DATA/log" -w start >/dev/null
PSQL() { run_pg psql -h /tmp -p $PORT -X -q -v ON_ERROR_STOP=1 "$@"; }
PSQL -d postgres -c "create database radar_test" >/dev/null
cd "$ROOT"
SNAP="select (select count(*) from public.transactions) || '/' || (select coalesce(sum(amount),0) from public.transactions) || '/' || (select md5(string_agg(doc_no, ',' order by id)) from public.transactions) || '/' || (select count(*) from public.subscriptions)"
PSQL -d radar_test -f supabase/tests/00_stub_supabase.sql
BEFORE=$(PSQL -d radar_test -At -c "$SNAP")
echo "[1] stub terpasang. snapshot tabel lama: $BEFORE"
PSQL -d radar_test -f supabase/migrations/20261214000100_eco_foundation.sql
PSQL -d radar_test -f supabase/migrations/20261214000200_eco_seed.sql
echo "[2] migration + seed berhasil"
if PSQL -d radar_test -f supabase/tests/10_eco_tests.sql >"$DATA/out" 2>&1; then RC=0; else RC=$?; fi
sed -E 's/^psql:[^ ]+ (NOTICE|ERROR):  /\1 /' "$DATA/out" | grep -E "^(NOTICE|ERROR|==)" | sed -E 's/^NOTICE //'
[ "$RC" = 0 ] || { echo "TES SQL GAGAL (exit $RC)"; exit 1; }
echo "[3] semua tes SQL lulus"
PSQL -d radar_test -f supabase/rollback/20261214000100_eco_foundation_down.sql >/dev/null
AFTER=$(PSQL -d radar_test -At -c "$SNAP")
EXISTS=$(PSQL -d radar_test -At -c "select count(*) from pg_namespace where nspname='eco'")
echo "[4] rollback: schema eco tersisa=$EXISTS; snapshot sesudah: $AFTER"
[ "$EXISTS" = 0 ] && [ "$BEFORE" = "$AFTER" ] && echo "ROLLBACK BERSIH: tabel lama identik" || { echo "ROLLBACK GAGAL"; exit 1; }
