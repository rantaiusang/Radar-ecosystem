-- BACA SAJA. Jalankan di Supabase SQL Editor dan kirim hasilnya. Tidak mengubah apa pun.
-- 1. Kolom tabel Purchasing (cocokkan dengan purchasing.js)
select table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns where table_schema='eco' and table_name like 'purchasing\_%' order by table_name, ordinal_position;
-- 2. Constraint (unique nomor, idempotency_key, FK, check status)
select conrelid::regclass as tabel, conname, pg_get_constraintdef(oid) as definisi
  from pg_constraint where connamespace='eco'::regnamespace and conrelid::regclass::text like 'eco.purchasing\_%' order by 1,2;
-- 3. RLS: aktif? kebijakan? apakah memeriksa produk 'purchasing' (org_has_product)?
select c.relname, c.relrowsecurity as rls_aktif, p.polname, p.polcmd, pg_get_expr(p.polqual, p.polrelid) as using_expr, pg_get_expr(p.polwithcheck, p.polrelid) as check_expr
  from pg_class c left join pg_policy p on p.polrelid=c.oid
 where c.relnamespace='eco'::regnamespace and c.relname like 'purchasing\_%' order by 1,3;
-- 4. Fungsi: signature, SECURITY DEFINER, dan apakah mengecek paket
select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as security_definer, p.proconfig,
       position('org_has_product' in pg_get_functiondef(p.oid)) > 0 as cek_paket,
       position('purchasing' in lower(pg_get_functiondef(p.oid))) > 0 as menyebut_purchasing
  from pg_proc p where p.pronamespace='eco'::regnamespace and p.proname like 'purchasing\_%';
-- 5. Katalog: produk dan modul paket
select key, sort_order, status from eco.products order by sort_order;
select key, features->'modules' as modules from eco.plans order by key;
-- 6. Kolom inventory_movements (untuk memastikan hasil posting)
select column_name, data_type from information_schema.columns where table_schema='eco' and table_name='inventory_movements' order by ordinal_position;
