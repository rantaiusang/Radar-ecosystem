begin;
create or replace function eco.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select eco.is_master_admin()), false) or exists (
    select 1 from eco.org_members om where om.org_id = p_org and om.user_id = (select auth.uid())
      and om.status = 'active' and om.role_key in ('owner', 'admin', 'org_admin'));
$$;
commit;
