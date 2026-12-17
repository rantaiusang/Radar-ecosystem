#!/usr/bin/env bash
# Terapkan SEMUA migration pada PostgreSQL lokal lalu uji akses modul per peran. Bukan Supabase asli.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
DATA=$(mktemp -d /tmp/radar-pgm.XXXXXX); PORT=54330
chown postgres "$DATA" 2>/dev/null || true
run_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
trap 'run_pg "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"' EXIT
run_pg "$PGBIN/initdb" -D "$DATA" -A trust >/dev/null
run_pg "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=''" -l "$DATA/log" -w start >/dev/null
PSQL() { run_pg psql -h /tmp -p $PORT -X -q -v ON_ERROR_STOP=1 "$@"; }
PSQL -d postgres -c "create database m" >/dev/null
cd "$ROOT"
PSQL -d m -f supabase/tests/00_stub_supabase.sql
# Tiruan public.admin_roles (tabel asli ada di project Supabase, tidak ada di repo).
PSQL -d m -c "create table public.admin_roles (user_id uuid, role text); grant select on public.admin_roles to authenticated;"
EXPECTED_FAIL=20261216000400_pos_sale_tax_details.sql   # butuh eco.pos_sales, yang tidak ada di repo
for f in supabase/migrations/*.sql; do
  if PSQL -d m -f "$f" >"$DATA/mig" 2>&1; then echo "migration ok    $(basename "$f")"
  elif [ "$(basename "$f")" = "$EXPECTED_FAIL" ]; then echo "migration GAGAL $(basename "$f") (diketahui: $(grep -m1 ERROR "$DATA/mig" | sed 's/.*ERROR: *//'))"
  else cat "$DATA/mig"; exit 1; fi
done
PSQL -d m -f supabase/cek_produksi_baca_saja.sql >/dev/null && echo "ok   - SQL cek produksi dapat dijalankan"
PSQL -d m -f supabase/tests/20_module_access.sql 2>&1 | sed -E 's/^psql:[^ ]+ (NOTICE|ERROR):  /\1 /'
[ "$(PSQL -d m -At -c "select count(*) from eco.products where status='beta'")" = 5 ] && echo "katalog produk: 5 beta (sesuai kode)"
PSQL -d m -f supabase/rollback/20261217000100_eco_products_status_down.sql >/dev/null
[ "$(PSQL -d m -At -c "select count(*) from eco.products where status='beta'")" = 0 ] && echo "rollback katalog produk bersih"

# ---- Usulan SQL (belum untuk produksi): terapkan di database uji baru, lalu rollback
PSQL -d postgres -c "create database p template m" >/dev/null
for f in $(ls supabase/proposals/*.sql | grep -v "_down.sql$"); do PSQL -d p -f "$f" >/dev/null; done
PSQL -d p -f supabase/tests/30_proposals.sql 2>&1 | sed -E 's/^psql:[^ ]+ (NOTICE|ERROR):  /\1 /'
for f in supabase/proposals/*_down.sql; do PSQL -d p -f "$f" >/dev/null; done
[ "$(PSQL -d p -At -c "select count(*) from pg_trigger where tgname like '%_plan_guard'")" = 0 ] && echo "rollback usulan SQL bersih"
