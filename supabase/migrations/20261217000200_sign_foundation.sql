-- RADAR SIGN FOUNDATION V1
-- Tanda tangan elektronik internal (typed / drawn) dengan jejak audit tak dapat diubah.
-- Bukan tanda tangan digital bersertifikat (PSrE); dokumen PDF asli tidak dimodifikasi.

begin;

create schema if not exists eco;

-- ------------------------------------------------------------
-- 1. TABEL
-- ------------------------------------------------------------

create table if not exists eco.sign_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (description is null or char_length(description) <= 2000),
  source_module text,
  source_record_id text,
  document_path text not null,
  document_sha256 text check (document_sha256 is null or document_sha256 ~ '^[0-9a-f]{64}$'),
  final_document_path text,
  status text not null default 'draft'
    check (status in ('draft', 'pending', 'completed', 'cancelled')),
  created_by uuid not null references auth.users(id),
  sent_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sign_documents_org_id_id_unique unique (org_id, id)
);

create index if not exists sign_documents_org_status_idx
  on eco.sign_documents(org_id, status, created_at desc);

create table if not exists eco.sign_recipients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  document_id uuid not null,
  user_id uuid not null references auth.users(id),
  name text,
  email text,
  signing_order int not null default 1 check (signing_order between 1 and 50),
  status text not null default 'pending' check (status in ('pending', 'signed')),
  signed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint sign_recipients_doc_fk foreign key (org_id, document_id)
    references eco.sign_documents(org_id, id) on delete cascade,
  constraint sign_recipients_doc_user_unique unique (document_id, user_id)
);

create index if not exists sign_recipients_user_idx
  on eco.sign_recipients(user_id, status);

create table if not exists eco.sign_signatures (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  document_id uuid not null,
  recipient_id uuid not null unique references eco.sign_recipients(id),
  user_id uuid not null references auth.users(id),
  method text not null check (method in ('typed', 'drawn', 'certificate')),
  signed_name text,
  signature_image text check (signature_image is null or char_length(signature_image) <= 300000),
  consent_text text not null check (char_length(btrim(consent_text)) > 0),
  document_sha256 text,
  signed_at timestamptz not null default now(),
  constraint sign_signatures_doc_fk foreign key (org_id, document_id)
    references eco.sign_documents(org_id, id) on delete cascade
);

create table if not exists eco.sign_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  document_id uuid not null,
  actor_id uuid references auth.users(id),
  event_type text not null
    check (event_type in ('created', 'sent', 'signed', 'completed', 'cancelled')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint sign_events_doc_fk foreign key (org_id, document_id)
    references eco.sign_documents(org_id, id) on delete cascade
);

create index if not exists sign_events_doc_idx
  on eco.sign_events(document_id, created_at);

-- ------------------------------------------------------------
-- 2. CATATAN TIDAK DAPAT DIUBAH (tanda tangan dan jejak audit)
-- ------------------------------------------------------------

create or replace function eco.sign_block_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Penghapusan berantai dari induk (hapus organisasi) berjalan pada kedalaman > 1.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'sign_record_is_immutable' using errcode = '42501';
end;
$$;

drop trigger if exists sign_signatures_immutable on eco.sign_signatures;
create trigger sign_signatures_immutable
  before update or delete on eco.sign_signatures
  for each row execute function eco.sign_block_mutation();

drop trigger if exists sign_events_immutable on eco.sign_events;
create trigger sign_events_immutable
  before update or delete on eco.sign_events
  for each row execute function eco.sign_block_mutation();

-- Peristiwa "created" dicatat otomatis saat dokumen dibuat.
create or replace function eco.sign_log_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into eco.sign_events (org_id, document_id, actor_id, event_type, metadata)
  values (new.org_id, new.id, new.created_by, 'created',
          jsonb_build_object('title', new.title, 'sha256', new.document_sha256));
  return new;
end;
$$;

drop trigger if exists sign_documents_log_created on eco.sign_documents;
create trigger sign_documents_log_created
  after insert on eco.sign_documents
  for each row execute function eco.sign_log_created();

-- ------------------------------------------------------------
-- 3. HAK BACA
--    Pembuat, penandatangan, dan admin organisasi. Fungsi security definer
--    dipakai agar kebijakan antar tabel tidak saling memanggil (rekursi RLS).
-- ------------------------------------------------------------

create or replace function eco.sign_can_view(p_org uuid, p_doc uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select eco.is_org_member(p_org) and (
    eco.is_org_admin(p_org)
    or exists (select 1 from eco.sign_documents d
               where d.id = p_doc and d.org_id = p_org and d.created_by = (select auth.uid()))
    or exists (select 1 from eco.sign_recipients r
               where r.document_id = p_doc and r.org_id = p_org and r.user_id = (select auth.uid()))
  );
$$;

revoke all on function eco.sign_can_view(uuid, uuid) from public;
grant execute on function eco.sign_can_view(uuid, uuid) to authenticated;

alter table eco.sign_documents  enable row level security;
alter table eco.sign_recipients enable row level security;
alter table eco.sign_signatures enable row level security;
alter table eco.sign_events     enable row level security;

drop policy if exists sign_documents_read on eco.sign_documents;
create policy sign_documents_read on eco.sign_documents
  for select to authenticated
  -- created_by dicek langsung pada baris agar INSERT ... RETURNING lolos
  -- (fungsi STABLE tidak melihat baris yang baru dimasukkan pada pernyataan yang sama).
  using (created_by = (select auth.uid()) or eco.sign_can_view(org_id, id));

drop policy if exists sign_documents_insert on eco.sign_documents;
create policy sign_documents_insert on eco.sign_documents
  for insert to authenticated
  with check (
    eco.is_org_member(org_id)
    and created_by = (select auth.uid())
    and status = 'draft'
    and sent_at is null and completed_at is null and cancelled_at is null
    and final_document_path is null
  );

drop policy if exists sign_recipients_read on eco.sign_recipients;
create policy sign_recipients_read on eco.sign_recipients
  for select to authenticated using (eco.sign_can_view(org_id, document_id));

drop policy if exists sign_signatures_read on eco.sign_signatures;
create policy sign_signatures_read on eco.sign_signatures
  for select to authenticated using (eco.sign_can_view(org_id, document_id));

drop policy if exists sign_events_read on eco.sign_events;
create policy sign_events_read on eco.sign_events
  for select to authenticated using (eco.sign_can_view(org_id, document_id));

revoke all on eco.sign_documents, eco.sign_recipients, eco.sign_signatures, eco.sign_events
  from anon, public, authenticated;

grant select, insert on eco.sign_documents to authenticated;
grant select on eco.sign_recipients, eco.sign_signatures, eco.sign_events to authenticated;

-- ------------------------------------------------------------
-- 4. RPC
-- ------------------------------------------------------------

create or replace function eco.sign_send_document(p_org uuid, p_document uuid, p_recipients jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_doc eco.sign_documents;
  r jsonb;
  v_user uuid;
  v_count int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;

  select * into v_doc from eco.sign_documents
   where id = p_document and org_id = p_org for update;
  if not found then raise exception 'document_not_found' using errcode = 'P0002'; end if;

  if v_doc.created_by <> v_uid and not eco.is_org_admin(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_doc.status <> 'draft' then
    raise exception 'document_not_draft' using errcode = '22023';
  end if;

  if p_recipients is null or jsonb_typeof(p_recipients) <> 'array' then
    raise exception 'invalid_sign_recipients' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_recipients);
  if v_count < 1 or v_count > 20 then
    raise exception 'invalid_sign_recipients' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_recipients) loop
    begin
      v_user := (r->>'user_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'invalid_sign_recipients' using errcode = '22023';
    end;

    if v_user is null or not exists (
      select 1 from eco.org_members m
       where m.org_id = p_org and m.user_id = v_user and m.status = 'active'
    ) then
      raise exception 'invalid_sign_recipients' using errcode = '22023';
    end if;

    begin
      insert into eco.sign_recipients (org_id, document_id, user_id, name, email, signing_order)
      values (p_org, p_document, v_user,
              nullif(btrim(r->>'name'), ''), nullif(btrim(r->>'email'), ''),
              coalesce(nullif(r->>'signing_order', '')::int, 1));
    exception when unique_violation or check_violation or invalid_text_representation then
      raise exception 'invalid_sign_recipients' using errcode = '22023';
    end;
  end loop;

  update eco.sign_documents
     set status = 'pending', sent_at = now(), updated_at = now()
   where id = p_document and org_id = p_org
   returning * into v_doc;

  insert into eco.sign_events (org_id, document_id, actor_id, event_type, metadata)
  values (p_org, p_document, v_uid, 'sent', jsonb_build_object('recipients', v_count));

  return to_jsonb(v_doc);
end;
$$;

create or replace function eco.sign_document(
  p_org uuid, p_document uuid, p_recipient uuid,
  p_method text, p_consent_text text,
  p_signed_name text default null, p_signature_image text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_doc eco.sign_documents;
  v_rec eco.sign_recipients;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;

  select * into v_doc from eco.sign_documents
   where id = p_document and org_id = p_org for update;
  if not found then raise exception 'document_not_found' using errcode = 'P0002'; end if;
  if v_doc.status <> 'pending' then
    raise exception 'document_not_pending' using errcode = '22023';
  end if;

  select * into v_rec from eco.sign_recipients
   where id = p_recipient and document_id = p_document and org_id = p_org for update;
  if not found then raise exception 'recipient_not_found' using errcode = 'P0002'; end if;
  if v_rec.user_id <> v_uid then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_rec.status = 'signed' then raise exception 'already_signed' using errcode = '22023'; end if;

  if exists (select 1 from eco.sign_recipients o
              where o.document_id = p_document and o.signing_order < v_rec.signing_order
                and o.status <> 'signed') then
    raise exception 'signing_order_violation' using errcode = '22023';
  end if;

  if p_method is null or p_method not in ('typed', 'drawn', 'certificate') then
    raise exception 'invalid_signature_method' using errcode = '22023';
  end if;
  if p_consent_text is null or btrim(p_consent_text) = '' then
    raise exception 'invalid_consent_text' using errcode = '22023';
  end if;
  if p_method = 'typed' and nullif(btrim(coalesce(p_signed_name, '')), '') is null then
    raise exception 'invalid_signed_name' using errcode = '22023';
  end if;
  if p_method = 'drawn' and (p_signature_image is null or p_signature_image not like 'data:image/png;base64,%') then
    raise exception 'invalid_signature_image' using errcode = '22023';
  end if;

  insert into eco.sign_signatures
    (org_id, document_id, recipient_id, user_id, method, signed_name, signature_image, consent_text, document_sha256)
  values
    (p_org, p_document, p_recipient, v_uid, p_method, nullif(btrim(coalesce(p_signed_name, '')), ''),
     case when p_method = 'drawn' then p_signature_image end, btrim(p_consent_text), v_doc.document_sha256);

  update eco.sign_recipients set status = 'signed', signed_at = now() where id = p_recipient;

  insert into eco.sign_events (org_id, document_id, actor_id, event_type, metadata)
  values (p_org, p_document, v_uid, 'signed',
          jsonb_build_object('recipient_id', p_recipient, 'method', p_method));

  if not exists (select 1 from eco.sign_recipients
                  where document_id = p_document and status <> 'signed') then
    update eco.sign_documents
       set status = 'completed', completed_at = now(), updated_at = now()
     where id = p_document returning * into v_doc;
    insert into eco.sign_events (org_id, document_id, actor_id, event_type, metadata)
    values (p_org, p_document, v_uid, 'completed', '{}'::jsonb);
  else
    select * into v_doc from eco.sign_documents where id = p_document;
  end if;

  return to_jsonb(v_doc);
end;
$$;

create or replace function eco.sign_cancel_document(p_org uuid, p_document uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_doc eco.sign_documents;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;

  select * into v_doc from eco.sign_documents
   where id = p_document and org_id = p_org for update;
  if not found then raise exception 'document_not_found' using errcode = 'P0002'; end if;
  if v_doc.created_by <> v_uid and not eco.is_org_admin(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_doc.status not in ('draft', 'pending') then
    raise exception 'document_not_pending' using errcode = '22023';
  end if;

  update eco.sign_documents
     set status = 'cancelled', cancelled_at = now(), updated_at = now()
   where id = p_document returning * into v_doc;

  insert into eco.sign_events (org_id, document_id, actor_id, event_type, metadata)
  values (p_org, p_document, v_uid, 'cancelled', '{}'::jsonb);

  return to_jsonb(v_doc);
end;
$$;

revoke all on function eco.sign_send_document(uuid, uuid, jsonb) from public;
revoke all on function eco.sign_document(uuid, uuid, uuid, text, text, text, text) from public;
revoke all on function eco.sign_cancel_document(uuid, uuid) from public;
grant execute on function eco.sign_send_document(uuid, uuid, jsonb) to authenticated;
grant execute on function eco.sign_document(uuid, uuid, uuid, text, text, text, text) to authenticated;
grant execute on function eco.sign_cancel_document(uuid, uuid) to authenticated;

-- ------------------------------------------------------------
-- 5. STORAGE (bucket privat radar-sign; path: {org_id}/{document_id}/original.pdf)
-- ------------------------------------------------------------

do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Skema storage tidak ditemukan; bucket radar-sign dilewati.';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('radar-sign', 'radar-sign', false, 20971520, array['application/pdf'])
  on conflict (id) do update
    set public = false, file_size_limit = 20971520, allowed_mime_types = array['application/pdf'];

  drop policy if exists radar_sign_read on storage.objects;
  create policy radar_sign_read on storage.objects
    for select to authenticated
    using (
      bucket_id = 'radar-sign'
      and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/'
      and eco.sign_can_view(((storage.foldername(name))[1])::uuid, ((storage.foldername(name))[2])::uuid)
    );

  drop policy if exists radar_sign_insert on storage.objects;
  create policy radar_sign_insert on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'radar-sign'
      and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/original\.pdf$'
      and eco.is_org_member(((storage.foldername(name))[1])::uuid)
    );

  -- Berkas dihapus hanya oleh pengunggahnya (pembersihan saat pembuatan dokumen gagal).
  drop policy if exists radar_sign_delete on storage.objects;
  create policy radar_sign_delete on storage.objects
    for delete to authenticated
    using (bucket_id = 'radar-sign' and owner = (select auth.uid())
           and not exists (select 1 from eco.sign_documents d where d.document_path = name));
end
$storage$;

commit;
