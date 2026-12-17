-- BACA-SAJA. Jalankan di Supabase SQL Editor sebelum deploy. Tidak mengubah apa pun.
-- 1. Tabel modul (ada = migration sudah dijalankan)
select t as tabel, to_regclass(t) is not null as ada
from unnest(array['eco.organizations','eco.org_members','eco.org_subscriptions','eco.inventory_products',
  'eco.accounting_accounts','eco.expense_transactions','eco.tax_records','eco.pos_products','eco.pos_registers',
  'eco.pos_shifts','eco.pos_sales','eco.pos_sale_items','public.subscriptions','public.radar_transactions','public.admin_roles']) t;
-- 2. RLS aktif?
select n.nspname, c.relname, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and (n.nspname = 'eco' or c.relname in ('subscriptions','radar_transactions','admin_roles')) order by 1, 2;
-- 3. Kebijakan tabel Radar Nota dan admin
select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies
where tablename in ('subscriptions','radar_transactions','admin_roles') order by tablename, policyname;
-- 4. Fungsi yang dipakai modul
select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as argumen from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where (n.nspname = 'eco' and p.proname ~ '^(is_org_|inventory_|accounting_post|expense_|create_organization|pos_)')
   or p.proname = 'issue_radar_document_number' order by 1, 2;
