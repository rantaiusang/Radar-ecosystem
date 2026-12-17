-- Akses modul per peran (PostgreSQL lokal, BUKAN Supabase asli). Operasi meniru payload adapter-supabase.js.
\set ON_ERROR_STOP on
\set VERBOSITY terse
create schema t;
grant usage on schema t to anon, authenticated;

insert into auth.users (id, email)
select md5(x)::uuid, x || '@t' from unnest(array['owner','org_admin','finance_manager','accountant','employee','outsider','master']) x;
insert into public.admin_roles (user_id, role) values (md5('master')::uuid, 'master_admin');

select set_config('test.uid', md5('owner'), false);
select set_config('test.uid', md5('owner')::uuid::text, false);
set role authenticated;
select set_config('t.org', eco.create_organization('Toko Uji', 'business')::text, false) \gset
reset role;
update eco.org_subscriptions set plan_key = 'professional' where org_id = current_setting('t.org')::uuid;
insert into eco.org_members (org_id, user_id, role_key, status)
select current_setting('t.org')::uuid, md5(x)::uuid, x, 'active' from unnest(array['org_admin','finance_manager','accountant','employee']) x;

create table t.result (actor text, op text, ok boolean, detail text);
grant insert, select on t.result to anon, authenticated;

create function t.try(actor text, op text, q text) returns void language plpgsql as $$
declare n bigint;
begin
  execute q; get diagnostics n = row_count;
  insert into t.result values (actor, op, n > 0, case when n > 0 then '' else '0 baris' end);
exception when others then
  insert into t.result values (actor, op, false, left(sqlerrm, 90));
end $$;

create function t.run(actor text, n int) returns void language plpgsql as $$
declare o uuid := current_setting('t.org')::uuid;
  id_ text := actor || n; cat uuid := md5('c'||actor)::uuid; wh uuid := md5('w'||actor)::uuid; pr uuid := md5('p'||actor)::uuid;
  ac uuid := md5('a'||actor)::uuid; pe uuid := md5('pe'||actor)::uuid; jr uuid := md5('j'||actor)::uuid; ec uuid := md5('ec'||actor)::uuid;
begin
  perform t.try(actor,'inventory: kategori', format('insert into eco.inventory_categories(id,org_id,name) values (%L,%L,%L)', cat, o, 'K '||id_));
  perform t.try(actor,'inventory: gudang', format('insert into eco.inventory_warehouses(id,org_id,name,code) values (%L,%L,%L,%L)', wh, o, 'G', 'G'||n));
  perform t.try(actor,'inventory: barang', format('insert into eco.inventory_products(id,org_id,sku,name,unit,min_stock,unit_cost) values (%L,%L,%L,%L,%L,0,100)', pr, o, 'S'||id_, 'B', 'pcs'));
  perform t.try(actor,'inventory: stok masuk (RPC)', format('select eco.inventory_record_movement(p_org=>%L,p_product=>%L,p_warehouse=>%L,p_type=>%L,p_quantity=>5,p_unit_cost=>100,p_reference=>null,p_notes=>null)', o, pr, wh, 'in'));
  perform t.try(actor,'tax: catat', format('insert into eco.tax_records(org_id,record_number,tax_type,direction,transaction_date,description,tax_base,rate,tax_amount,status,created_by) values (%L,%L,%L,%L,current_date,%L,1000,11,110,%L,%L)', o, 'T'||id_, 'ppn_keluaran','payable','u','draft', auth.uid()));
  perform t.try(actor,'accounting: akun', format('insert into eco.accounting_accounts(id,org_id,code,name,account_type,normal_balance) values (%L,%L,%L,%L,%L,%L)', ac, o, id_, 'Kas', 'asset', 'debit'));
  perform t.try(actor,'accounting: periode', format('insert into eco.accounting_periods(id,org_id,name,start_date,end_date) values (%L,%L,%L,date %L + %s, date %L + %s)', pe, o, 'P'||id_, '2026-01-01', n*40, '2026-01-30', n*40));
  perform t.try(actor,'accounting: jurnal', format('insert into eco.accounting_journals(id,org_id,period_id,journal_number,journal_date,description,created_by) values (%L,%L,%L,%L,date %L + %s,%L,%L)', jr, o, pe, 'J'||id_, '2026-01-02', n*40, 'u', auth.uid()));
  perform t.try(actor,'accounting: baris debit', format('insert into eco.accounting_journal_lines(org_id,journal_id,account_id,debit,credit,line_order) values (%L,%L,%L,100,0,1)', o, jr, ac));
  perform t.try(actor,'accounting: baris kredit', format('insert into eco.accounting_journal_lines(org_id,journal_id,account_id,debit,credit,line_order) values (%L,%L,%L,0,100,2)', o, jr, ac));
  perform t.try(actor,'accounting: posting (RPC)', format('select eco.accounting_post_journal(p_org_id=>%L,p_journal_id=>%L)', o, jr));
  perform t.try(actor,'expense: kategori', format('insert into eco.expense_categories(id,org_id,name,created_by) values (%L,%L,%L,%L)', ec, o, 'E '||id_, auth.uid()));
  -- kategori bersama (dibuat owner) agar peran tanpa hak kategori tetap diuji membuat pengeluaran
  perform t.try(actor,'expense: vendor', format('insert into eco.expense_vendors(org_id,name,created_by) values (%L,%L,%L)', o, 'V '||id_, auth.uid()));
  perform t.try(actor,'expense: buat (RPC)', format('select set_config(%L, eco.expense_create_transaction(p_org_id=>%L,p_title=>%L,p_category_id=>%L,p_amount=>5000000,p_transaction_date=>current_date,p_vendor_id=>null,p_description=>null,p_payment_method=>%L)::text, false)', 't.tx', o, 'x', md5('ecowner')::uuid, 'cash'));
  perform t.try(actor,'expense: update langsung (harus ditolak)', format('update eco.expense_transactions set reference_number=%L where id=nullif(current_setting(%L,true),%L)::uuid', 'R', 't.tx', ''));
  perform t.try(actor,'expense: ajukan (RPC)', format('select eco.expense_submit_transaction(p_org_id=>%L,p_transaction_id=>nullif(current_setting(%L,true),%L)::uuid)', o, 't.tx', ''));
  perform t.try(actor,'expense: setujui (RPC)', format('select eco.expense_approve_transaction(p_org_id=>%L,p_transaction_id=>nullif(current_setting(%L,true),%L)::uuid,p_note=>null)', o, 't.tx', ''));
  perform t.try(actor,'expense: bayar (RPC)', format('select eco.expense_mark_paid(p_org_id=>%L,p_transaction_id=>nullif(current_setting(%L,true),%L)::uuid,p_reference_number=>null)', o, 't.tx', ''));
  perform t.try(actor,'expense: anggaran', format('insert into eco.expense_budgets(org_id,category_id,period_start,period_end,amount,created_by) values (%L,%L,date %L + %s,date %L + %s,100,%L) on conflict (org_id,category_id,period_start,period_end) do update set amount=excluded.amount', o, md5('ecowner')::uuid, '2026-01-01', n*40, '2026-01-28', n*40, auth.uid()));
  perform t.try(actor,'expense: rutin', format('insert into eco.expense_recurring(org_id,title,amount,category_id,frequency,start_date,next_date,created_by) values (%L,%L,100,%L,%L,current_date,current_date,%L)', o, 'r', md5('ecowner')::uuid, 'monthly', auth.uid()));
  perform t.try(actor,'expense: pengaturan', format('insert into eco.expense_settings(org_id,approval_required,approval_limit) values (%L,true,1000000) on conflict (org_id) do update set approval_limit=excluded.approval_limit', o));
  foreach id_ in array array['inventory_products','tax_records','accounting_accounts','accounting_journals','expense_transactions'] loop
    perform t.try(actor,'baca: '||id_, format('select * from eco.%I where org_id=%L', id_, o));
  end loop;
end $$;
grant execute on all functions in schema t to anon, authenticated;

\o /dev/null
\set i 0
select set_config('test.uid', md5('owner')::uuid::text, false); set role authenticated; select t.run('owner', 1); reset role;
select set_config('test.uid', md5('org_admin')::uuid::text, false); set role authenticated; select t.run('org_admin', 2); reset role;
select set_config('test.uid', md5('finance_manager')::uuid::text, false); set role authenticated; select t.run('finance_manager', 3); reset role;
select set_config('test.uid', md5('accountant')::uuid::text, false); set role authenticated; select t.run('accountant', 4); reset role;
select set_config('test.uid', md5('employee')::uuid::text, false); set role authenticated; select t.run('employee', 5); reset role;
select set_config('test.uid', md5('master')::uuid::text, false); set role authenticated; select t.run('master', 6); reset role;
select set_config('test.uid', md5('outsider')::uuid::text, false); set role authenticated; select t.run('outsider', 7); reset role;
select set_config('test.uid', '', false); set role anon; select t.run('anon', 8); reset role;
-- Paket Free: apakah server membatasi modul berbayar?
update eco.org_subscriptions set plan_key = 'free' where org_id = current_setting('t.org')::uuid;
select set_config('test.uid', md5('owner')::uuid::text, false); set role authenticated; select t.run('owner_free', 9); reset role;
\o

\echo '== Owner pada paket Free (Y = server tetap mengizinkan)'
select op, case when ok then 'Y' else '-' end as free_plan from t.result where actor='owner_free' and op !~ '^baca' order by op;

\echo '== MATRIKS (Y = berhasil, - = ditolak/0 baris)'
select op,
  max(case when actor='owner' then case when ok then 'Y' else '-' end end) owner,
  max(case when actor='org_admin' then case when ok then 'Y' else '-' end end) org_admin,
  max(case when actor='finance_manager' then case when ok then 'Y' else '-' end end) finance,
  max(case when actor='accountant' then case when ok then 'Y' else '-' end end) accountant,
  max(case when actor='employee' then case when ok then 'Y' else '-' end end) employee,
  max(case when actor='master' then case when ok then 'Y' else '-' end end) master,
  max(case when actor='outsider' then case when ok then 'Y' else '-' end end) outsider,
  max(case when actor='anon' then case when ok then 'Y' else '-' end end) anon
from t.result group by op order by op;
\echo '== Alasan penolakan untuk owner/master (seharusnya berhak)'
select actor, op, detail from t.result where actor in ('owner','master') and not ok and op !~ 'harus ditolak';

do $$
begin
  if exists (select 1 from t.result where actor in ('outsider','anon') and ok) then
    raise exception 'KEBOCORAN: orang luar/anon berhasil: %', (select string_agg(actor||' '||op, '; ') from t.result where actor in ('outsider','anon') and ok);
  end if;
  if exists (select 1 from t.result where actor='employee' and ok and op ~ '(setujui|bayar|pengaturan|tax: catat|accounting: (akun|periode|jurnal|posting))') then
    raise exception 'ESKALASI: karyawan biasa berhasil melakukan aksi admin';
  end if;
  if exists (select 1 from t.result where actor='owner' and not ok and op !~ 'harus ditolak') then
    raise notice 'PERHATIAN: ada operasi owner yang ditolak';
  end if;
  raise notice 'ISOLASI OK: outsider dan anon ditolak pada semua operasi';
end $$;
