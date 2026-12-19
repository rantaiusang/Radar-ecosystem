-- P4 (BELUM diterapkan): catatan audit akses Master Admin ke Radar Sign.
-- Prasyarat: migration 20261219000100 sudah diterapkan DAN eco.audit_log produksi memiliki kolom
-- org_id, actor_id, action, entity, entity_id, meta, created_at (belum terverifikasi di produksi).
-- Fungsi ini audit "upaya terbaik" yang dipanggil portal saat Sign dibuka. Penegakan akses TIDAK bergantung
-- padanya. Pembacaan langsung via API tidak tercatat. Tidak menyimpan isi dokumen, nama berkas, token,
-- tanda tangan, atau data penerima.
begin;

do $$
declare v_missing text := '';
begin
  if to_regprocedure('eco.sign_can_access_org(uuid)') is null then
    raise exception 'Terapkan migration 20261219000100 lebih dulu';
  end if;
  select string_agg(c, ', ') into v_missing from unnest(array['org_id','actor_id','action','entity','entity_id','meta','created_at']) c
   where not exists (select 1 from information_schema.columns
     where table_schema = 'eco' and table_name = 'audit_log' and column_name = c);
  if v_missing is not null then
    raise exception 'eco.audit_log tidak memiliki kolom: %', v_missing;
  end if;
end $$;

create or replace function eco.sign_enter(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_allowed boolean;
  v_member boolean;
  v_result text;
  v_reason text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;

  v_allowed := eco.sign_can_access_org(p_org);

  -- Pengguna biasa tidak dicatat di sini (akses normal mengikuti paket).
  if not coalesce(public.is_master_admin(), false) then
    return jsonb_build_object('allowed', v_allowed);
  end if;

  v_member := exists (select 1 from eco.org_members m
                      where m.org_id = p_org and m.user_id = v_uid and m.status = 'active');

  -- Akses normal lewat paket/add-on: tidak perlu dicatat sebagai pengecualian.
  if v_allowed and eco.sign_org_entitled(p_org) then
    return jsonb_build_object('allowed', true);
  end if;

  v_result := case when v_allowed then 'granted_exception' else 'denied' end;
  v_reason := case when not v_member then 'not_active_member'
                   when v_allowed then 'master_admin_test_access'
                   else 'sign_product_unavailable' end;

  if exists (select 1 from eco.organizations o where o.id = p_org)
     and not exists (
       select 1 from eco.audit_log a
       where a.actor_id = v_uid and a.org_id = p_org and a.action = 'sign.master_admin_access'
         and a.meta ->> 'result' = v_result and a.created_at > now() - interval '10 minutes'
     ) then
    insert into eco.audit_log (org_id, actor_id, action, entity, entity_id, meta)
    values (p_org, v_uid, 'sign.master_admin_access', 'sign_org', p_org::text,
            jsonb_build_object('result', v_result, 'reason', v_reason));
  end if;

  return jsonb_build_object('allowed', v_allowed);
end;
$$;

revoke all on function eco.sign_enter(uuid) from public, anon;
grant execute on function eco.sign_enter(uuid) to authenticated;

commit;
