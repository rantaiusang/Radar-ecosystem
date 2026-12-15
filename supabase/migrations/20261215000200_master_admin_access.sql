
-- ============================================================
-- RADAR BUSINESS ECOSYSTEM
-- MASTER ADMIN ACCESS
-- Migration: 20261215000200_master_admin_access.sql
--
-- Tujuan:
-- 1. Mengenali Master Admin melalui public.admin_roles.
-- 2. Memberikan akses lintas organisasi.
-- 3. Mengintegrasikan Master Admin dengan pemeriksaan
--    eco.is_org_member() dan eco.is_org_admin().
-- 4. Mempertahankan batas paket dan langganan pelanggan.
--
-- Tidak mengubah:
-- - Paket organisasi
-- - Status subscription
-- - Data anggota
-- - Data transaksi
-- - Fondasi Radar Inventory
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. MASTER ADMIN CHECK
-- ------------------------------------------------------------

create or replace function eco.is_master_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_roles ar
    where ar.user_id = (select auth.uid())
      and ar.role = 'master_admin'
  );
$$;

revoke all on function eco.is_master_admin() from public;
grant execute on function eco.is_master_admin() to authenticated;


-- ------------------------------------------------------------
-- 2. ORGANIZATION MEMBERSHIP CHECK
--
-- Master Admin dianggap memiliki akses ke organisasi
-- tanpa harus menjadi anggota organisasi tersebut.
-- ------------------------------------------------------------

create or replace function eco.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select eco.is_master_admin()), false)
    or exists (
      select 1
      from eco.org_members om
      where om.org_id = p_org
        and om.user_id = (select auth.uid())
        and om.status = 'active'
    );
$$;

revoke all on function eco.is_org_member(uuid) from public;
grant execute on function eco.is_org_member(uuid) to authenticated;


-- ------------------------------------------------------------
-- 3. ORGANIZATION ADMIN CHECK
--
-- Master Admin dapat melewati pemeriksaan role organisasi.
-- Pengguna biasa tetap harus owner/admin aktif.
-- ------------------------------------------------------------

create or replace function eco.is_org_admin(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select eco.is_master_admin()), false)
    or exists (
      select 1
      from eco.org_members om
      where om.org_id = p_org
        and om.user_id = (select auth.uid())
        and om.status = 'active'
        and om.role_key in ('owner', 'admin')
    );
$$;

revoke all on function eco.is_org_admin(uuid) from public;
grant execute on function eco.is_org_admin(uuid) to authenticated;


-- ------------------------------------------------------------
-- 4. ADMIN ROLE TABLE PROTECTION
--
-- Master Admin tidak mendapatkan hak untuk mengubah
-- daftar admin melalui browser.
-- ------------------------------------------------------------

-- Pastikan tabel admin_roles tetap menggunakan RLS.
alter table public.admin_roles enable row level security;


-- ------------------------------------------------------------
-- 5. VALIDATION
-- ------------------------------------------------------------

do $$
begin
  if to_regclass('public.admin_roles') is null then
    raise exception 'Tabel public.admin_roles tidak ditemukan';
  end if;

  if to_regclass('eco.org_members') is null then
    raise exception 'Tabel eco.org_members tidak ditemukan';
  end if;
end;
$$;

commit;


-- ============================================================
-- VERIFIKASI SETELAH MIGRATION
--
-- Jalankan sebagai query terpisah di SQL Editor:
--
-- select
--   user_id,
--   role,
--   created_at
-- from public.admin_roles
-- where role = 'master_admin';
--
-- Fungsi di bawah ini harus diuji melalui sesi login
-- pengguna Master Admin, bukan SQL Editor sebagai postgres:
--
-- select eco.is_master_admin();
-- ============================================================
