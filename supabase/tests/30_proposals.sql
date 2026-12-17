-- Memakai data dari 20_module_access.sql. Saat ini paket organisasi = free.
\set ON_ERROR_STOP on
delete from t.result;
\o /dev/null
select set_config('t.org', (select id::text from eco.organizations where name = 'Toko Uji'), false);
select set_config('test.uid', md5('owner')::uuid::text, false); set role authenticated; select t.run('free_owner', 11); reset role;
update eco.org_subscriptions set plan_key = 'professional' where org_id = current_setting('t.org')::uuid;
select set_config('test.uid', md5('org_admin')::uuid::text, false); set role authenticated; select t.run('org_admin', 12); reset role;
select set_config('test.uid', md5('outsider')::uuid::text, false); set role authenticated; select t.run('outsider', 13); reset role;
\o
do $$
begin
  if exists (select 1 from t.result where actor = 'free_owner' and ok and op !~ '^(baca|expense: (ajukan|setujui|bayar))') then
    raise exception 'P2 gagal: paket free masih bisa menambah: %', (select string_agg(op, ', ') from t.result where actor='free_owner' and ok and op !~ '^baca');
  end if;
  raise notice 'ok   - P2: paket free tidak bisa menambah data Accounting/Expense/Tax';
  if (select count(*) from t.result where actor = 'org_admin' and ok and op in ('accounting: akun', 'expense: kategori', 'expense: setujui (RPC)')) <> 3 then
    raise exception 'P1 gagal: %', (select string_agg(op || ' ' || detail, '; ') from t.result where actor = 'org_admin' and not ok);
  end if;
  raise notice 'ok   - P1: org_admin bisa mengelola Accounting dan Expense';
  if exists (select 1 from t.result where actor = 'outsider' and ok) then raise exception 'KEBOCORAN setelah usulan'; end if;
  raise notice 'ok   - orang luar tetap ditolak';
end $$;
