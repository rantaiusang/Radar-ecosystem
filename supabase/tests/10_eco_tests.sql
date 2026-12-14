\set ON_ERROR_STOP on
\set VERBOSITY terse
-- Helper tes
create schema t;
grant usage on schema t to anon, authenticated;
create function t.as_user(u uuid) returns void language sql as $$ select set_config('test.uid', coalesce(u::text, ''), false); $$;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if c is not true then raise exception 'ASSERT FAILED: %', msg; end if;
  raise notice 'ok   - %', msg;
end $$;
create function t.fails(q text, expect text, msg text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if sqlerrm like '%' || expect || '%' then raise notice 'ok   - % [%]', msg, sqlerrm; return;
    else raise exception 'ASSERT FAILED: % -- error tak sesuai: %', msg, sqlerrm; end if;
  end;
  raise exception 'ASSERT FAILED: % -- seharusnya error "%" tapi berhasil', msg, expect;
end $$;
create function t.rows(q text) returns int language plpgsql as $$
declare n int; begin execute 'select count(*) from (' || q || ') x' into n; return n; end $$;
create function t.affected(q text) returns int language plpgsql as $$
declare n int; begin execute q; get diagnostics n = row_count; return n; end $$;
grant execute on all functions in schema t to anon, authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@t'), ('00000000-0000-0000-0000-00000000000b', 'b@t'),
  ('00000000-0000-0000-0000-00000000000c', 'c@t'), ('00000000-0000-0000-0000-00000000000d', 'd@t'),
  ('00000000-0000-0000-0000-00000000000e', 'e@t');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-00000000000d'''
\set E '''00000000-0000-0000-0000-00000000000e'''

\echo '== 1. Pembuatan organisasi'
select t.as_user(:A::uuid);
set role authenticated;
select set_config('t.org1', eco.create_organization('Warung Sari Rasa', 'umkm')::text, false) \gset
select t.as_user(:B::uuid);
select set_config('t.org2', eco.create_organization('CV Maju Distribusi', 'business')::text, false) \gset
select t.fails($$select eco.create_organization('x','umkm')$$, 'invalid_name', 'nama terlalu pendek ditolak');
select t.fails($$select eco.create_organization('Valid Nama','galaksi')$$, 'invalid_segment', 'segmen tidak dikenal ditolak');
select t.as_user(null);
select t.fails($$select eco.create_organization('Tanpa Login','umkm')$$, 'not_authenticated', 'tanpa login ditolak');
reset role;
select t.ok((select plan_key from eco.org_subscriptions where org_id = current_setting('t.org1')::uuid) = 'free', 'organisasi baru otomatis paket free');
select t.ok((select role_key from eco.org_members where org_id = current_setting('t.org1')::uuid) = 'owner', 'pembuat menjadi owner');

\echo '== 2. Isolasi tenant'
select t.as_user(:A::uuid);
set role authenticated;
select t.ok(t.rows('select 1 from eco.organizations') = 1, 'A hanya melihat 1 organisasi');
select t.ok(t.rows($$select 1 from eco.org_members where org_id = current_setting('t.org2')::uuid$$) = 0, 'A tidak melihat anggota org B');
select t.ok(t.rows($$select 1 from eco.org_subscriptions where org_id = current_setting('t.org2')::uuid$$) = 0, 'A tidak melihat langganan org B');
select t.ok(t.rows('select 1 from eco.audit_log') >= 1 and t.rows($$select 1 from eco.audit_log where org_id = current_setting('t.org2')::uuid$$) = 0, 'A tidak melihat audit log org B');
select t.fails($$select eco.org_entitlements(current_setting('t.org2')::uuid)$$, 'forbidden', 'A tidak boleh membaca entitlement org B');
select t.ok(t.affected($$update eco.organizations set name = 'Diretas' where id = current_setting('t.org2')::uuid$$) = 0, 'A tidak bisa mengubah org B');
select t.fails($$insert into eco.branches (org_id, name) values (current_setting('t.org2')::uuid, 'x')$$, 'row-level security', 'A tidak bisa membuat cabang di org B');
select t.fails($$select eco.add_member(current_setting('t.org2')::uuid, '00000000-0000-0000-0000-00000000000c', 'sales')$$, 'forbidden', 'A tidak bisa menambah anggota org B');

\echo '== 3. Client tidak bisa menulis langganan / anggota / audit langsung'
select t.fails($$update eco.org_subscriptions set plan_key = 'enterprise'$$, 'permission denied', 'client tidak bisa mengubah langganan');
select t.fails($$insert into eco.org_subscriptions (org_id, plan_key) values (gen_random_uuid(), 'enterprise')$$, 'permission denied', 'client tidak bisa membuat langganan');
select t.fails($$insert into eco.org_members (org_id, user_id, role_key) values (current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000c', 'owner')$$, 'permission denied', 'client tidak bisa insert anggota langsung');
select t.fails($$insert into eco.audit_log (action) values ('palsu')$$, 'permission denied', 'client tidak bisa menulis audit log');
select t.fails($$insert into eco.org_addons (org_id, kind, product_key) values (current_setting('t.org1')::uuid, 'product', 'erp')$$, 'permission denied', 'client tidak bisa membuat add-on');
select t.fails($$select * from eco.platform_admins$$, 'permission denied', 'client tidak bisa membaca platform_admins');
select t.fails($$select eco._limit(current_setting('t.org1')::uuid, 'users')$$, 'permission denied', 'fungsi internal tidak bisa dipanggil client');
reset role;

\echo '== 4. Batas pengguna mengikuti paket'
select t.as_user(:A::uuid);
set role authenticated;
select t.fails($$select eco.add_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000c', 'sales')$$, 'user_limit_reached', 'paket free (1 user) menolak anggota kedua');
reset role;
update eco.org_subscriptions set plan_key = 'starter', status = 'active', current_period_end = now() + interval '20 days' where org_id = current_setting('t.org1')::uuid;
set role authenticated;
select eco.add_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000c', 'sales');
select eco.add_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000d', 'employee');
select t.ok(t.rows($$select 1 from eco.org_members where org_id = current_setting('t.org1')::uuid$$) = 3, 'starter menampung 3 anggota');
select t.fails($$select eco.add_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000e', 'employee')$$, 'user_limit_reached', 'starter menolak anggota ke-4');
select t.fails($$select eco.add_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-0000000000ff', 'employee')$$, 'user_not_found', 'user fiktif ditolak');
reset role;
insert into eco.org_addons (org_id, kind, qty) values (current_setting('t.org1')::uuid, 'extra_users', 1);
set role authenticated;
select eco.add_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000e', 'employee');
select t.ok(true, 'add-on extra_users menaikkan batas');
reset role;
delete from eco.org_members where org_id = current_setting('t.org1')::uuid and user_id = '00000000-0000-0000-0000-00000000000e';

\echo '== 5. Role dan permission'
select t.as_user(:C::uuid); -- sales
set role authenticated;
select t.ok(t.rows('select 1 from eco.organizations') = 1, 'sales dapat melihat organisasinya');
select t.ok(eco.has_permission(current_setting('t.org1')::uuid, 'nota.write'), 'sales boleh nota.write');
select t.ok(not eco.has_permission(current_setting('t.org1')::uuid, 'members.manage'), 'sales tidak boleh members.manage');
select t.fails($$select eco.add_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000e', 'employee')$$, 'forbidden', 'sales tidak bisa menambah anggota');
select t.fails($$select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000d', 'owner')$$, 'forbidden', 'sales tidak bisa mengubah role');
select t.ok(t.rows('select 1 from eco.audit_log') = 0, 'sales tidak melihat audit log');
select t.ok(t.affected($$update eco.organizations set name = 'Diretas'$$) = 0, 'sales tidak bisa mengubah profil organisasi');
select t.fails($$insert into eco.branches (org_id, name) values (current_setting('t.org1')::uuid, 'x')$$, 'row-level security', 'sales tidak bisa membuat cabang');
reset role;

\echo '== 6. Hierarki owner / admin'
select t.as_user(:A::uuid);
set role authenticated;
select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000d', 'org_admin');
select t.ok((select role_key from eco.org_members where user_id = '00000000-0000-0000-0000-00000000000d' and org_id = current_setting('t.org1')::uuid) = 'org_admin', 'owner dapat menjadikan D org_admin');
select t.as_user(:D::uuid); -- org_admin
select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000c', 'cashier');
select t.ok(true, 'org_admin dapat mengubah role sales -> cashier');
select t.fails($$select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000c', 'owner')$$, 'only_owner', 'org_admin tidak bisa mengangkat owner');
select t.fails($$select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000a', 'employee')$$, 'only_owner', 'org_admin tidak bisa menurunkan owner');
select t.fails($$select eco.remove_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000a')$$, 'only_owner', 'org_admin tidak bisa mengeluarkan owner');
select t.fails($$select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000c', 'peretas')$$, 'invalid_role', 'role tidak dikenal ditolak');
select t.ok(not eco.has_permission(current_setting('t.org1')::uuid, 'billing.manage'), 'org_admin tidak punya billing.manage');
select t.as_user(:A::uuid);
select t.fails($$select eco.remove_member(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000a')$$, 'last_owner', 'owner terakhir tidak bisa keluar');
select t.fails($$select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000a', 'employee')$$, 'last_owner', 'owner terakhir tidak bisa diturunkan');
select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000d', 'owner');
select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000a', 'employee');
select t.ok(true, 'dengan owner kedua, owner pertama boleh diturunkan');
select t.as_user(:D::uuid);
select eco.set_member_role(current_setting('t.org1')::uuid, '00000000-0000-0000-0000-00000000000a', 'owner');
reset role;

\echo '== 7. Batas cabang'
select t.as_user(:A::uuid);
set role authenticated;
insert into eco.branches (org_id, name) values (current_setting('t.org1')::uuid, 'Kantor Utama');
select t.fails($$insert into eco.branches (org_id, name) values (current_setting('t.org1')::uuid, 'Cabang 2')$$, 'branch_limit_reached', 'starter (1 cabang) menolak cabang kedua');
reset role;
update eco.org_subscriptions set plan_key = 'professional' where org_id = current_setting('t.org1')::uuid;
set role authenticated;
insert into eco.branches (org_id, name) values (current_setting('t.org1')::uuid, 'Cabang 2');
select t.fails($$insert into eco.branches (org_id, name) values (current_setting('t.org1')::uuid, 'Cabang 3')$$, 'branch_limit_reached', 'professional (2 cabang) menolak cabang ketiga');
reset role;

\echo '== 8. Plan efektif: kedaluwarsa, masa tenggang, add-on'
update eco.org_subscriptions set plan_key = 'professional', status = 'active', current_period_end = now() + interval '3 days' where org_id = current_setting('t.org1')::uuid;
select t.ok(eco.effective_plan(current_setting('t.org1')::uuid) = 'professional', 'active + belum habis = plan langganan');
update eco.org_subscriptions set current_period_end = now() - interval '1 hour' where org_id = current_setting('t.org1')::uuid;
select t.ok(eco.effective_plan(current_setting('t.org1')::uuid) = 'free', 'active tapi periode lewat = free');
update eco.org_subscriptions set status = 'past_due', current_period_end = now() - interval '3 days' where org_id = current_setting('t.org1')::uuid;
select t.ok(eco.effective_plan(current_setting('t.org1')::uuid) = 'professional', 'past_due dalam 7 hari tenggang = masih plan');
update eco.org_subscriptions set current_period_end = now() - interval '8 days' where org_id = current_setting('t.org1')::uuid;
select t.ok(eco.effective_plan(current_setting('t.org1')::uuid) = 'free', 'past_due lewat tenggang = free');
update eco.org_subscriptions set status = 'canceled', current_period_end = now() + interval '5 days' where org_id = current_setting('t.org1')::uuid;
select t.ok(eco.effective_plan(current_setting('t.org1')::uuid) = 'free', 'canceled = free');
update eco.org_subscriptions set status = 'trialing', plan_key = 'business', current_period_end = now() + interval '5 days' where org_id = current_setting('t.org1')::uuid;
select t.ok(eco.effective_plan(current_setting('t.org1')::uuid) = 'business', 'trialing = plan trial');
update eco.org_subscriptions set status = 'active', plan_key = 'starter' where org_id = current_setting('t.org1')::uuid;
insert into eco.org_addons (org_id, kind, product_key) values (current_setting('t.org1')::uuid, 'product', 'crm');
insert into eco.org_addons (org_id, kind, product_key, ends_at) values (current_setting('t.org1')::uuid, 'product', 'hr', now() - interval '1 day');
select t.as_user(:A::uuid);
set role authenticated;
select t.ok(eco.org_has_product(current_setting('t.org1')::uuid, 'crm'), 'add-on produk aktif memberi akses crm');
select t.ok(not eco.org_has_product(current_setting('t.org1')::uuid, 'hr'), 'add-on kedaluwarsa tidak memberi akses hr');
select t.ok(eco.org_has_product(current_setting('t.org1')::uuid, 'nota') and not eco.org_has_product(current_setting('t.org1')::uuid, 'erp'), 'starter: nota ya, erp tidak');
select t.ok((eco.org_entitlements(current_setting('t.org1')::uuid) #>> '{limits,users}')::int = 4, 'entitlement memuat batas user (3 + add-on 1)');
reset role;

\echo '== 9. Audit log'
select t.as_user(:A::uuid);
set role authenticated;
select t.ok(t.rows($$select 1 from eco.audit_log where action = 'member.add'$$) >= 2, 'owner membaca audit log (member.add tercatat)');
select t.ok(t.rows($$select 1 from eco.audit_log where action = 'member.role'$$) >= 2, 'perubahan role tercatat');
reset role;

\echo '== 10. anon dan superadmin platform'
set role anon;
select t.fails($$select * from eco.organizations$$, 'permission denied', 'anon ditolak');
reset role;
insert into eco.platform_admins (user_id) values ('00000000-0000-0000-0000-00000000000e');
select t.as_user(:E::uuid);
set role authenticated;
select t.ok(t.rows('select 1 from eco.organizations') = 2, 'superadmin platform dapat membaca semua organisasi');
select t.ok(t.affected($$update eco.organizations set name = 'Diretas'$$) = 0, 'superadmin platform tidak otomatis boleh menulis data tenant');
reset role;

\echo '== 11. Hapus organisasi tidak terhambat guard owner'
delete from eco.organizations where id = current_setting('t.org1')::uuid;
select t.ok(not exists (select 1 from eco.org_members where org_id = current_setting('t.org1')::uuid), 'cascade bersih');

\echo '== 12. Seed idempotent'
\i supabase/migrations/20261214000200_eco_seed.sql
select t.ok((select count(*) from eco.roles) = 10 and (select count(*) from eco.products) = 10 and (select count(*) from eco.plans) = 5, 'seed dua kali tidak menggandakan data');
\echo '== SEMUA TES SQL LULUS'
