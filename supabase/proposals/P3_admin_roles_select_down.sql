-- Grant SELECT sengaja tidak dicabut karena mungkin sudah ada sebelumnya.
begin;
drop policy if exists radar_admin_roles_select_own on public.admin_roles;
commit;
