-- ============================================================
-- RADAR SIGN: AKSES UJI MASTER ADMIN + PENEGAKAN ENTITLEMENT
-- Migration: 20261219000100_sign_master_admin_test_access.sql
--
-- BELUM DIJALANKAN PADA PRODUKSI. Tinjau dulu, uji di staging.
-- Menargetkan SKEMA PRODUKSI (eco.plans.features JSONB, tanpa eco.plan_products,
-- tanpa eco.roles), bukan migration foundation di repo.
--
-- Aturan akses Sign (eco.sign_can_access_org):
--   1. sesi terautentikasi;
--   2. anggota AKTIF yang sebenarnya di org tersebut (eco.org_members.status='active');
--   3. produk 'sign' berstatus live atau beta di eco.products;
--   4. entitlement valid dari paket efektif atau add-on produk 'sign';
--      ATAU pengguna adalah Master Admin (public.is_master_admin()) yang LOLOS (2) di org itu.
--   Platform Super Admin TIDAK mendapat pengecualian apa pun.
--
-- Cara penegakan (tanpa membaca atau menulis ulang objek produksi yang tidak ada di repo):
--   - policy RLS RESTRICTIVE pada tabel Sign: dikombinasikan dengan AND terhadap policy lama,
--     sehingga policy permisif lama (mis. via eco.is_org_member) tidak dapat membukanya lagi;
--   - policy RESTRICTIVE pada storage.objects khusus bucket 'radar-sign';
--   - trigger BEFORE INSERT/UPDATE pada tabel tulis Sign, agar RPC SECURITY DEFINER
--     (yang melewati RLS) tetap tunduk pada aturan yang sama.
--
-- TIDAK mengubah: eco.is_org_member, eco.is_org_admin, public.is_master_admin,
-- eco.is_platform_super_admin, paket, langganan, add-on, data, trigger immutable,
-- sign_commit_finalization (tetap hanya service_role), bucket radar-sign.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 0. PRASYARAT (gagal keras bila struktur produksi berbeda dari yang diaudit)
-- ------------------------------------------------------------
do $$
declare
  v_missing text := '';
  r record;
begin
  if to_regprocedure('public.is_master_admin()') is null then
    v_missing := v_missing || E'\n- fungsi public.is_master_admin()';
  end if;

  for r in
    select * from (values
      ('eco', 'org_members',        'org_id',             'uuid'),
      ('eco', 'org_members',        'user_id',            'uuid'),
      ('eco', 'org_members',        'status',             'text'),
      ('eco', 'products',           'key',                'text'),
      ('eco', 'products',           'status',             'text'),
      ('eco', 'plans',              'key',                'text'),
      ('eco', 'plans',              'features',           'jsonb'),
      ('eco', 'org_subscriptions',  'org_id',             'uuid'),
      ('eco', 'org_subscriptions',  'plan_key',           'text'),
      ('eco', 'org_subscriptions',  'status',             'text'),
      ('eco', 'org_subscriptions',  'current_period_end', 'timestamp with time zone'),
      ('eco', 'org_addons',         'org_id',             'uuid'),
      ('eco', 'org_addons',         'kind',               'text'),
      ('eco', 'org_addons',         'product_key',        'text'),
      ('eco', 'org_addons',         'ends_at',            'timestamp with time zone'),
      ('eco', 'sign_documents',     'org_id',             'uuid'),
      ('eco', 'sign_recipients',    'org_id',             'uuid'),
      ('eco', 'sign_events',        'org_id',             'uuid'),
      ('eco', 'sign_document_proofs', 'org_id',           'uuid')
    ) as x(sch, tbl, col, typ)
  loop
    if not exists (
      select 1 from information_schema.columns c
      where c.table_schema = r.sch and c.table_name = r.tbl
        and c.column_name = r.col and c.data_type = r.typ
    ) then
      v_missing := v_missing || format(E'\n- kolom %s.%s.%s (%s)', r.sch, r.tbl, r.col, r.typ);
    end if;
  end loop;

  if to_regclass('eco.sign_signatures') is not null and not exists (
    select 1 from information_schema.columns
    where table_schema = 'eco' and table_name = 'sign_signatures'
      and column_name = 'org_id' and data_type = 'uuid'
  ) then
    v_missing := v_missing || E'\n- kolom eco.sign_signatures.org_id (uuid)';
  end if;

  if v_missing <> '' then
    raise exception 'Prasyarat produksi tidak terpenuhi. Migration dibatalkan:%', v_missing
      using errcode = '55000';
  end if;
end;
$$;


-- ------------------------------------------------------------
-- 1. ENTITLEMENT SIGN (paket efektif atau add-on)
--    Aturan mengikuti packages/entitlements/index.js:
--    - active/trialing: berlaku bila current_period_end kosong atau di masa depan;
--    - past_due: masa tenggang 7 hari setelah current_period_end;
--    - status lain (canceled, expired, ...): tidak memberi hak paket;
--    - add-on: kind='product' dan product_key='sign', ends_at kosong atau di masa depan.
--    Hanya nilai modules.sign = true (objek) atau elemen 'sign' (larik) yang dianggap hak.
--    Fungsi internal: tidak di-grant ke client.
-- ------------------------------------------------------------
create or replace function eco.sign_org_entitled(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1 from eco.org_addons a
      where a.org_id = p_org
        and a.kind = 'product'
        and a.product_key = 'sign'
        and (a.ends_at is null or a.ends_at > now())
    )
    or exists (
      select 1
      from eco.org_subscriptions s
      join eco.plans pl on pl.key = s.plan_key
      where s.org_id = p_org
        and (
          (s.status in ('active', 'trialing')
            and (s.current_period_end is null or s.current_period_end > now()))
          or
          (s.status = 'past_due'
            and s.current_period_end is not null
            and s.current_period_end + interval '7 days' > now())
        )
        and case jsonb_typeof(pl.features -> 'modules')
              when 'object' then (pl.features -> 'modules' ->> 'sign') = 'true'
              when 'array'  then (pl.features -> 'modules') ? 'sign'
              else false
            end
    );
$$;

revoke all on function eco.sign_org_entitled(uuid) from public, anon, authenticated;


-- ------------------------------------------------------------
-- 2. HELPER AKSES SIGN
-- ------------------------------------------------------------
create or replace function eco.sign_can_access_org(p_org_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_org_id is null then
    return false;
  end if;

  -- Keanggotaan aktif yang sebenarnya. Tidak memakai eco.is_org_member (ada bypass admin).
  if not exists (
    select 1 from eco.org_members m
    where m.org_id = p_org_id and m.user_id = v_uid and m.status = 'active'
  ) then
    return false;
  end if;

  -- Produk harus tersedia.
  if not exists (
    select 1 from eco.products p
    where p.key = 'sign' and p.status in ('live', 'beta')
  ) then
    return false;
  end if;

  -- Pengguna biasa: wajib entitlement. Master Admin: hanya di org tempat ia anggota aktif (lolos di atas).
  if eco.sign_org_entitled(p_org_id) then
    return true;
  end if;

  return coalesce(public.is_master_admin(), false);
end;
$$;

revoke all on function eco.sign_can_access_org(uuid) from public, anon;
grant execute on function eco.sign_can_access_org(uuid) to authenticated;


-- ------------------------------------------------------------
-- 3. TRIGGER TULIS (menjangkau RPC SECURITY DEFINER yang melewati RLS)
--    - Proses server tanpa sesi pengguna (service_role, SQL Editor) tidak dibatasi,
--      sehingga sign_commit_finalization dan Edge Function tetap berjalan.
--    - anon/authenticated tanpa uid ditolak.
-- ------------------------------------------------------------
create or replace function eco.sign_enforce_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    if coalesce(auth.role(), '') in ('anon', 'authenticated') then
      raise exception 'sign_access_denied' using errcode = '42501';
    end if;
    return new;
  end if;

  if not eco.sign_can_access_org(new.org_id) then
    raise exception 'sign_access_denied' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function eco.sign_enforce_access() from public, anon, authenticated;


-- ------------------------------------------------------------
-- 4. POLICY RESTRICTIVE + TRIGGER PADA TABEL SIGN
--    Policy permisif lama tidak dihapus: restrictive di-AND dengan semuanya.
-- ------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['sign_documents', 'sign_recipients', 'sign_signatures',
                           'sign_events', 'sign_document_proofs']
  loop
    if to_regclass('eco.' || t) is null then
      continue;   -- sign_signatures: dilewati bila tidak ada di produksi
    end if;

    execute format('alter table eco.%I enable row level security', t);
    execute format('drop policy if exists sign_org_access_guard on eco.%I', t);
    execute format(
      'create policy sign_org_access_guard on eco.%I as restrictive for all to authenticated, anon '
      'using (eco.sign_can_access_org(org_id)) with check (eco.sign_can_access_org(org_id))', t);
  end loop;

  -- Trigger hanya pada tabel yang ditulis lewat RPC pengguna.
  foreach t in array array['sign_documents', 'sign_recipients', 'sign_signatures']
  loop
    if to_regclass('eco.' || t) is null then
      continue;
    end if;
    execute format('drop trigger if exists sign_access_guard on eco.%I', t);
    execute format(
      'create trigger sign_access_guard before insert or update on eco.%I '
      'for each row execute function eco.sign_enforce_access()', t);
  end loop;
end;
$$;


-- ------------------------------------------------------------
-- 5. STORAGE: bucket radar-sign (path: {org_id}/{document_id}/...)
--    Restrictive: berlaku untuk SELECT, INSERT, UPDATE, DELETE di bucket ini saja.
--    Policy permisif lama (baca, unggah, hapus oleh pengunggah) tetap berlaku di sisi AND.
-- ------------------------------------------------------------
do $storage$
begin
  if to_regclass('storage.objects') is null then
    raise exception 'storage.objects tidak ditemukan' using errcode = '55000';
  end if;

  execute 'drop policy if exists radar_sign_org_access_guard on storage.objects';
  execute $p$
    create policy radar_sign_org_access_guard on storage.objects
      as restrictive for all to authenticated, anon
      using (
        bucket_id <> 'radar-sign'
        or case
             when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
               then eco.sign_can_access_org(((storage.foldername(name))[1])::uuid)
             else false
           end
      )
      with check (
        bucket_id <> 'radar-sign'
        or case
             when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
               then eco.sign_can_access_org(((storage.foldername(name))[1])::uuid)
             else false
           end
      )
  $p$;
end
$storage$;

commit;
