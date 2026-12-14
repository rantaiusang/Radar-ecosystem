-- ============================================================================
-- RADAR Business Ecosystem — Foundation (Tahap 1)
-- Migration 0001: skema, fungsi, trigger, RLS.
--
-- ADITIF SEPENUHNYA:
--   * Semua objek berada di schema baru "eco". Tidak ada tabel, kolom, function,
--     trigger, atau policy di schema "public" yang dibuat, diubah, atau dihapus.
--   * Tidak menyentuh auth.users, public.handle_new_user, issue_radar_document_number,
--     rls_auto_enable, set_updated_at, tabel transaksi, maupun tabel langganan Radar Nota.
--   * Rollback: supabase/rollback/20261214000100_eco_foundation_down.sql (drop schema eco).
--
-- Prasyarat: Supabase (schema auth, fungsi auth.uid(), role authenticated).
-- Setelah dijalankan, schema "eco" perlu di-expose di Settings > API > Exposed schemas
-- agar bisa dipanggil lewat supabase-js (.schema('eco').rpc(...)).
-- ============================================================================
begin;

create schema if not exists eco;

-- ---------------------------------------------------------------- utilitas --
-- Sengaja tidak memakai public.set_updated_at agar migration ini tidak bergantung pada fungsi lama.
create or replace function eco.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ----------------------------------------------------------------- katalog --
create table eco.products (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  name        text not null,
  tagline     text,
  status      text not null default 'planned' check (status in ('planned', 'beta', 'live')),
  sort_order  int  not null default 0
);

create table eco.plans (
  key               text primary key check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  name              text not null,
  sort_order        int  not null default 0,
  max_users         int check (max_users is null or max_users > 0),
  max_branches      int check (max_branches is null or max_branches > 0),
  max_tx_per_month  int check (max_tx_per_month is null or max_tx_per_month > 0),
  storage_mb        int check (storage_mb is null or storage_mb > 0),
  features          text[] not null default '{}'
);
comment on column eco.plans.max_users is 'NULL = tanpa batas';

create table eco.plan_products (
  plan_key    text not null references eco.plans(key) on delete cascade,
  product_key text not null references eco.products(key) on delete cascade,
  primary key (plan_key, product_key)
);

create table eco.permissions (
  key         text primary key,
  description text not null
);

create table eco.roles (
  key         text primary key,
  name        text not null,
  description text
);

create table eco.role_permissions (
  role_key       text not null references eco.roles(key) on delete cascade,
  permission_key text not null references eco.permissions(key) on delete cascade,
  primary key (role_key, permission_key)
);

-- Superadmin RADAR (pengelola platform) — terpisah dari role organisasi pelanggan.
-- Tidak ada policy: hanya terbaca lewat eco.is_platform_admin() / service role.
create table eco.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------------- organisasi --
create table eco.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 2 and 120),
  slug       text not null unique,
  segment    text not null default 'umkm' check (segment in ('umkm', 'business', 'corporate')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_touch before update on eco.organizations
  for each row execute function eco.touch_updated_at();

create table eco.org_members (
  org_id     uuid not null references eco.organizations(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role_key   text not null references eco.roles(key),
  status     text not null default 'active' check (status in ('active', 'invited', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index org_members_user_idx on eco.org_members (user_id);
create trigger org_members_touch before update on eco.org_members
  for each row execute function eco.touch_updated_at();

create table eco.branches (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references eco.organizations(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
create index branches_org_idx on eco.branches (org_id);

create table eco.departments (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references eco.organizations(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
create index departments_org_idx on eco.departments (org_id);

-- --------------------------------------------------------------- langganan --
-- Satu langganan per organisasi. Ditulis HANYA oleh server (service role / Edge Function
-- setelah verifikasi pembayaran). Browser tidak pernah boleh mengubah tabel ini.
create table eco.org_subscriptions (
  org_id             uuid primary key references eco.organizations(id) on delete cascade,
  plan_key           text not null references eco.plans(key),
  status             text not null default 'active' check (status in ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  billing_cycle      text not null default 'monthly' check (billing_cycle in ('monthly', 'yearly')),
  current_period_end timestamptz,
  -- 'legacy_nota_premium' disiapkan untuk jembatan ke sistem Premium Radar Nota (BELUM dibuat).
  source             text not null default 'native' check (source in ('native', 'legacy_nota_premium', 'manual')),
  external_ref       text,
  updated_at         timestamptz not null default now()
);
create trigger org_subscriptions_touch before update on eco.org_subscriptions
  for each row execute function eco.touch_updated_at();

create table eco.org_addons (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references eco.organizations(id) on delete cascade,
  kind        text not null check (kind in ('product', 'extra_users', 'extra_branches')),
  product_key text references eco.products(key),
  qty         int not null default 1 check (qty > 0),
  ends_at     timestamptz,
  created_at  timestamptz not null default now(),
  check ((kind = 'product') = (product_key is not null))
);
create index org_addons_org_idx on eco.org_addons (org_id);

create table eco.audit_log (
  id         bigint generated always as identity primary key,
  org_id     uuid references eco.organizations(id) on delete cascade,
  actor_id   uuid,
  action     text not null,
  entity     text,
  entity_id  text,
  meta       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_org_idx on eco.audit_log (org_id, created_at desc);

-- ------------------------------------------------------- fungsi pembantu ----
-- SECURITY DEFINER agar policy RLS tidak rekursif. search_path dikunci.
create function eco.is_platform_admin() returns boolean
language sql stable security definer set search_path = eco, pg_temp as $$
  select exists (select 1 from eco.platform_admins where user_id = auth.uid());
$$;

create function eco.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = eco, pg_temp as $$
  select exists (select 1 from eco.org_members
                 where org_id = p_org and user_id = auth.uid() and status = 'active');
$$;

create function eco.has_permission(p_org uuid, p_perm text) returns boolean
language sql stable security definer set search_path = eco, pg_temp as $$
  select exists (
    select 1 from eco.org_members m
    join eco.role_permissions rp on rp.role_key = m.role_key
    where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active'
      and rp.permission_key = p_perm);
$$;

create function eco.is_owner(p_org uuid) returns boolean
language sql stable security definer set search_path = eco, pg_temp as $$
  select exists (select 1 from eco.org_members
                 where org_id = p_org and user_id = auth.uid() and status = 'active' and role_key = 'owner');
$$;

-- Plan yang berlaku. Aturan ini HARUS sama dengan effectivePlanKey() di packages/entitlements.
-- past_due mendapat masa tenggang 7 hari; selain itu yang tidak aktif jatuh ke 'free'.
create function eco.effective_plan(p_org uuid) returns text
language sql stable security definer set search_path = eco, pg_temp as $$
  select coalesce((
    select case
      when s.status in ('active', 'trialing')
           and (s.current_period_end is null or s.current_period_end > now()) then s.plan_key
      when s.status = 'past_due' and s.current_period_end is not null
           and s.current_period_end + interval '7 days' > now() then s.plan_key
      else 'free' end
    from eco.org_subscriptions s where s.org_id = p_org), 'free');
$$;

-- Batas numerik (NULL = tanpa batas). Internal: tanpa pemeriksaan akses, tidak di-grant ke client.
create function eco._limit(p_org uuid, p_which text) returns int
language plpgsql stable security definer set search_path = eco, pg_temp as $$
declare v_plan eco.plans; v_extra int;
begin
  select * into v_plan from eco.plans where key = eco.effective_plan(p_org);
  if p_which = 'users' then
    if v_plan.max_users is null then return null; end if;
    select coalesce(sum(qty), 0) into v_extra from eco.org_addons
      where org_id = p_org and kind = 'extra_users' and (ends_at is null or ends_at > now());
    return v_plan.max_users + v_extra;
  elsif p_which = 'branches' then
    if v_plan.max_branches is null then return null; end if;
    select coalesce(sum(qty), 0) into v_extra from eco.org_addons
      where org_id = p_org and kind = 'extra_branches' and (ends_at is null or ends_at > now());
    return v_plan.max_branches + v_extra;
  end if;
  raise exception 'unknown limit %', p_which;
end $$;

create function eco._audit(p_org uuid, p_action text, p_entity text, p_entity_id text, p_meta jsonb default '{}')
returns void language sql security definer set search_path = eco, pg_temp as $$
  insert into eco.audit_log (org_id, actor_id, action, entity, entity_id, meta)
  values (p_org, auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_meta, '{}'::jsonb));
$$;

-- Hak lengkap organisasi untuk anggota (sumber kebenaran sisi server).
create function eco.org_entitlements(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = eco, pg_temp as $$
declare v_plan text := eco.effective_plan(p_org); v_pl eco.plans; v_products jsonb; v_sub eco.org_subscriptions;
begin
  if not (eco.is_member(p_org) or eco.is_platform_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_pl from eco.plans where key = v_plan;
  select * into v_sub from eco.org_subscriptions where org_id = p_org;
  select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_products from (
    select product_key as k from eco.plan_products where plan_key = v_plan
    union
    select product_key from eco.org_addons
      where org_id = p_org and kind = 'product' and (ends_at is null or ends_at > now())) x;
  return jsonb_build_object(
    'plan_key', v_plan,
    'downgraded', (v_sub.org_id is not null and v_sub.plan_key <> v_plan),
    'status', v_sub.status,
    'current_period_end', v_sub.current_period_end,
    'products', v_products,
    'features', to_jsonb(v_pl.features),
    'limits', jsonb_build_object('users', eco._limit(p_org, 'users'), 'branches', eco._limit(p_org, 'branches'),
                                 'tx_per_month', v_pl.max_tx_per_month, 'storage_mb', v_pl.storage_mb));
end $$;

create function eco.org_has_product(p_org uuid, p_product text) returns boolean
language sql stable security definer set search_path = eco, pg_temp as $$
  select eco.is_member(p_org) and (eco.org_entitlements(p_org) -> 'products') ? p_product;
$$;

-- --------------------------------------------------------------- RPC tulis ---
create function eco.create_organization(p_name text, p_segment text default 'umkm') returns uuid
language plpgsql security definer set search_path = eco, pg_temp as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_slug text; v_base text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_name is null or char_length(btrim(p_name)) < 2 or char_length(btrim(p_name)) > 120 then
    raise exception 'invalid_name' using errcode = '22023'; end if;
  if p_segment not in ('umkm', 'business', 'corporate') then
    raise exception 'invalid_segment' using errcode = '22023'; end if;
  if (select count(*) from eco.organizations where created_by = v_uid) >= 10 then
    raise exception 'organization_quota_reached' using errcode = '53400'; end if;
  v_base := btrim(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), '-');
  if v_base = '' then v_base := 'org'; end if;
  v_slug := left(v_base, 40) || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
  insert into eco.organizations (name, slug, segment, created_by)
    values (btrim(p_name), v_slug, p_segment, v_uid) returning id into v_id;
  insert into eco.org_members (org_id, user_id, role_key, status) values (v_id, v_uid, 'owner', 'active');
  insert into eco.org_subscriptions (org_id, plan_key, status) values (v_id, 'free', 'active');
  perform eco._audit(v_id, 'org.create', 'organization', v_id::text, jsonb_build_object('segment', p_segment));
  return v_id;
end $$;

create function eco.add_member(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = eco, pg_temp as $$
declare v_limit int; v_count int;
begin
  if not eco.has_permission(p_org, 'members.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role = 'owner' and not eco.is_owner(p_org) then raise exception 'only_owner_can_grant_owner' using errcode = '42501'; end if;
  if not exists (select 1 from eco.roles where key = p_role) then raise exception 'invalid_role' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'user_not_found' using errcode = '22023'; end if;
  perform 1 from eco.organizations where id = p_org for update;  -- serialisasi agar batas tidak terlewati balapan
  v_limit := eco._limit(p_org, 'users');
  select count(*) into v_count from eco.org_members where org_id = p_org and status in ('active', 'invited');
  if v_limit is not null and v_count >= v_limit then raise exception 'user_limit_reached' using errcode = '53400'; end if;
  insert into eco.org_members (org_id, user_id, role_key, status) values (p_org, p_user, p_role, 'active');
  perform eco._audit(p_org, 'member.add', 'user', p_user::text, jsonb_build_object('role', p_role));
end $$;

create function eco.set_member_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = eco, pg_temp as $$
declare v_old text;
begin
  if not eco.has_permission(p_org, 'roles.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from eco.roles where key = p_role) then raise exception 'invalid_role' using errcode = '22023'; end if;
  select role_key into v_old from eco.org_members where org_id = p_org and user_id = p_user;
  if v_old is null then raise exception 'member_not_found' using errcode = '22023'; end if;
  if (p_role = 'owner' or v_old = 'owner') and not eco.is_owner(p_org) then
    raise exception 'only_owner_can_change_owner' using errcode = '42501'; end if;
  update eco.org_members set role_key = p_role where org_id = p_org and user_id = p_user;
  perform eco._audit(p_org, 'member.role', 'user', p_user::text, jsonb_build_object('from', v_old, 'to', p_role));
end $$;

create function eco.remove_member(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = eco, pg_temp as $$
declare v_role text;
begin
  select role_key into v_role from eco.org_members where org_id = p_org and user_id = p_user;
  if v_role is null then raise exception 'member_not_found' using errcode = '22023'; end if;
  if p_user <> auth.uid() then
    if not eco.has_permission(p_org, 'members.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
    if v_role = 'owner' and not eco.is_owner(p_org) then raise exception 'only_owner_can_change_owner' using errcode = '42501'; end if;
  end if;
  delete from eco.org_members where org_id = p_org and user_id = p_user;
  perform eco._audit(p_org, 'member.remove', 'user', p_user::text, jsonb_build_object('role', v_role));
end $$;

-- ------------------------------------------------------------------ trigger --
-- Organisasi tidak boleh kehilangan owner aktif terakhir.
create function eco.guard_last_owner() returns trigger
language plpgsql security definer set search_path = eco, pg_temp as $$
begin
  if OLD.role_key = 'owner' and OLD.status = 'active'
     and (TG_OP = 'DELETE' or NEW.role_key <> 'owner' or NEW.status <> 'active')
     and exists (select 1 from eco.organizations where id = OLD.org_id)   -- lewati saat organisasi sendiri dihapus
     and not exists (select 1 from eco.org_members
                     where org_id = OLD.org_id and role_key = 'owner' and status = 'active' and user_id <> OLD.user_id) then
    raise exception 'last_owner' using errcode = '23514';
  end if;
  return case when TG_OP = 'DELETE' then OLD else NEW end;
end $$;
create trigger org_members_last_owner before update or delete on eco.org_members
  for each row execute function eco.guard_last_owner();

-- Batas cabang mengikuti paket (+ add-on).
create function eco.enforce_branch_limit() returns trigger
language plpgsql security definer set search_path = eco, pg_temp as $$
declare v_limit int;
begin
  perform 1 from eco.organizations where id = NEW.org_id for update;
  v_limit := eco._limit(NEW.org_id, 'branches');
  if v_limit is not null and (select count(*) from eco.branches where org_id = NEW.org_id) >= v_limit then
    raise exception 'branch_limit_reached' using errcode = '53400';
  end if;
  return NEW;
end $$;
create trigger branches_limit before insert on eco.branches
  for each row execute function eco.enforce_branch_limit();

-- --------------------------------------------------------------------- RLS ---
alter table eco.products          enable row level security;
alter table eco.plans             enable row level security;
alter table eco.plan_products     enable row level security;
alter table eco.permissions       enable row level security;
alter table eco.roles             enable row level security;
alter table eco.role_permissions  enable row level security;
alter table eco.platform_admins   enable row level security;
alter table eco.organizations     enable row level security;
alter table eco.org_members       enable row level security;
alter table eco.branches          enable row level security;
alter table eco.departments       enable row level security;
alter table eco.org_subscriptions enable row level security;
alter table eco.org_addons        enable row level security;
alter table eco.audit_log         enable row level security;

-- Katalog: baca untuk semua pengguna login, tulis hanya lewat migration/service role.
create policy products_read         on eco.products         for select to authenticated using (true);
create policy plans_read            on eco.plans            for select to authenticated using (true);
create policy plan_products_read    on eco.plan_products    for select to authenticated using (true);
create policy permissions_read      on eco.permissions      for select to authenticated using (true);
create policy roles_read            on eco.roles            for select to authenticated using (true);
create policy role_permissions_read on eco.role_permissions for select to authenticated using (true);

-- Data tenant: hanya anggota organisasi itu (atau superadmin RADAR untuk baca).
create policy org_read on eco.organizations for select to authenticated
  using (eco.is_member(id) or eco.is_platform_admin());
create policy org_update on eco.organizations for update to authenticated
  using (eco.has_permission(id, 'org.manage')) with check (eco.has_permission(id, 'org.manage'));

create policy members_read on eco.org_members for select to authenticated
  using (eco.is_member(org_id) or eco.is_platform_admin());

create policy branches_read   on eco.branches for select to authenticated using (eco.is_member(org_id));
create policy branches_insert on eco.branches for insert to authenticated with check (eco.has_permission(org_id, 'org.manage'));
create policy branches_update on eco.branches for update to authenticated
  using (eco.has_permission(org_id, 'org.manage')) with check (eco.has_permission(org_id, 'org.manage'));
create policy branches_delete on eco.branches for delete to authenticated using (eco.has_permission(org_id, 'org.manage'));

create policy departments_read   on eco.departments for select to authenticated using (eco.is_member(org_id));
create policy departments_insert on eco.departments for insert to authenticated with check (eco.has_permission(org_id, 'org.manage'));
create policy departments_update on eco.departments for update to authenticated
  using (eco.has_permission(org_id, 'org.manage')) with check (eco.has_permission(org_id, 'org.manage'));
create policy departments_delete on eco.departments for delete to authenticated using (eco.has_permission(org_id, 'org.manage'));

-- Langganan & add-on: anggota boleh MELIHAT; tidak ada policy tulis untuk client.
create policy subs_read   on eco.org_subscriptions for select to authenticated
  using (eco.is_member(org_id) or eco.is_platform_admin());
create policy addons_read on eco.org_addons for select to authenticated
  using (eco.is_member(org_id) or eco.is_platform_admin());

create policy audit_read on eco.audit_log for select to authenticated
  using (eco.has_permission(org_id, 'audit.read') or eco.is_platform_admin());

-- ------------------------------------------------------------------ grants ---
revoke all on schema eco from public;
revoke all on all tables    in schema eco from public;
revoke all on all functions in schema eco from public;

grant usage on schema eco to authenticated;
grant select on eco.products, eco.plans, eco.plan_products, eco.permissions, eco.roles, eco.role_permissions,
                eco.organizations, eco.org_members, eco.branches, eco.departments,
                eco.org_subscriptions, eco.org_addons, eco.audit_log to authenticated;
grant update (name, segment) on eco.organizations to authenticated;
grant insert (org_id, name), update (name) on eco.branches    to authenticated;
grant insert (org_id, name), update (name) on eco.departments to authenticated;
grant delete on eco.branches, eco.departments to authenticated;

-- Function yang dipakai policy harus bisa dieksekusi oleh role pemanggil.
grant execute on function eco.is_platform_admin(), eco.is_member(uuid), eco.has_permission(uuid, text),
                          eco.is_owner(uuid), eco.effective_plan(uuid),
                          eco.org_entitlements(uuid), eco.org_has_product(uuid, text),
                          eco.create_organization(text, text), eco.add_member(uuid, uuid, text),
                          eco.set_member_role(uuid, uuid, text), eco.remove_member(uuid, uuid)
  to authenticated;
-- eco._limit, eco._audit, trigger function: sengaja TIDAK di-grant ke client.

commit;
