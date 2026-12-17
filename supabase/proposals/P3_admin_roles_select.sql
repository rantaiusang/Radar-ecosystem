-- Cek dulu: select * from pg_policies where tablename = 'admin_roles';
begin;
grant select on public.admin_roles to authenticated;
drop policy if exists radar_admin_roles_select_own on public.admin_roles;
create policy radar_admin_roles_select_own on public.admin_roles for select to authenticated using (user_id = (select auth.uid()));
commit;
