-- STUB untuk tes lokal saja. Meniru bagian Supabase yang dipakai migration + tabel "lama" fiktif
-- yang berfungsi sebagai kanari: harus identik sebelum dan sesudah migration/rollback.
-- Ini BUKAN skema produksi Radar Nota (skema aslinya belum tersedia).
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create table public.transactions (id bigint generated always as identity primary key, user_id uuid, amount numeric, doc_no text);
create table public.subscriptions (id bigint generated always as identity primary key, user_id uuid, plan text, status text);
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create function public.issue_radar_document_number(p text) returns text language sql as $$ select p || '-0001' $$;
insert into public.transactions (user_id, amount, doc_no)
  select gen_random_uuid(), g * 1000, 'INV-' || g from generate_series(1, 25) g;
insert into public.subscriptions (user_id, plan, status)
  select gen_random_uuid(), 'premium', 'active' from generate_series(1, 5);
