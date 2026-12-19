# Radar Sign: akses uji Master Admin + penegakan entitlement

Status: **siap review, BELUM dijalankan di Supabase produksi.** Target skema: produksi (hasil audit), bukan migration foundation repo.

## Aturan (eco.sign_can_access_org)
Akses Sign diberikan hanya jika SEMUA benar: sesi ada; anggota aktif nyata di `eco.org_members`; `eco.products.sign` berstatus `live`/`beta`; dan salah satu dari
(a) entitlement paket efektif atau add-on `sign`, (b) pengguna Master Admin (`public.is_master_admin()`) yang lolos syarat anggota aktif di org tersebut.
Platform Super Admin tidak mendapat pengecualian. Paket efektif mengikuti `packages/entitlements/index.js`: `active/trialing` sampai `current_period_end` (kosong = berlaku), `past_due` + 7 hari, status lain = tidak berhak; add-on `kind='product'`, `product_key='sign'`, `ends_at` kosong/di masa depan.

## Cara penegakan (tanpa menulis ulang objek produksi yang tidak ada di repo)
1. Policy RESTRICTIVE `sign_org_access_guard` pada tabel Sign yang ada (di-AND dengan policy lama; yang lama tidak dihapus).
2. Policy RESTRICTIVE `radar_sign_org_access_guard` pada `storage.objects` khusus bucket `radar-sign`.
3. Trigger `sign_access_guard` (INSERT/UPDATE) pada `sign_documents`, `sign_recipients`, `sign_signatures` agar RPC SECURITY DEFINER tetap tunduk. Proses server tanpa sesi pengguna (service_role/SQL Editor) tidak dibatasi, jadi `sign_commit_finalization` dan Edge Function tetap jalan.
Tidak diubah: `eco.is_org_member/is_org_admin`, `public.is_master_admin`, `eco.is_platform_super_admin`, paket, langganan, add-on, trigger immutable, ACL `sign_commit_finalization`, bucket.

## File
- `supabase/migrations/20261219000100_sign_master_admin_test_access.sql` (+ `rollback/..._down.sql`)
- `supabase/proposals/P4_sign_master_admin_audit*.sql` (audit opsional, tidak otomatis)
- `portal/src/{adapter-supabase,app,sign}.js`, `tests/sign-*.test.js`, `supabase/tests/sign_master/*`, `supabase/tests/run_modules.sh`, `package.json`

## Pra-pemeriksaan produksi (read-only; jalankan SEBELUM migration)
```sql
-- V1 struktur yang diasumsikan migration (migration juga memeriksanya dan membatalkan diri bila beda)
select table_name, column_name, data_type from information_schema.columns
 where table_schema='eco' and table_name in ('sign_documents','sign_recipients','sign_signatures','sign_events','sign_document_proofs','org_members','org_subscriptions','org_addons','plans','products','audit_log')
 order by 1, ordinal_position;
select org_id, count(*) from eco.org_subscriptions group by 1 having count(*) > 1;      -- harus kosong
select to_regprocedure('auth.role()'), to_regprocedure('public.is_master_admin()');
-- V2 definisi fungsi Sign produksi (belum pernah dibaca; periksa tidak ada jalur lain ke data lintas org)
select p.oid::regprocedure, p.prosecdef, pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace='eco'::regnamespace and p.proname like 'sign\_%';
-- V3 policy yang ada
select schemaname, tablename, policyname, permissive, cmd, roles, qual, with_check from pg_policies
 where (schemaname='eco' and tablename like 'sign\_%') or (schemaname='storage' and tablename='objects');
-- V4 pemilik tabel dan atribut role
select tablename, tableowner from pg_tables where schemaname='eco' and tablename like 'sign\_%';
select rolname, rolbypassrls from pg_roles where rolname in ('postgres','service_role','authenticated','anon');
-- V5 dampak: org yang punya dokumen Sign tetapi tidak berhak (akan kehilangan akses baca)
select d.org_id, s.plan_key, s.status, s.current_period_end, count(*) docs from eco.sign_documents d
 left join eco.org_subscriptions s on s.org_id=d.org_id group by 1,2,3,4 order by docs desc;
select org_id, product_key, ends_at from eco.org_addons where product_key='sign';
-- V6 pengecualian Master Admin berlaku di SETIAP org tempat ia anggota aktif: pastikan hanya org uji
select o.name, m.role_key, m.status, s.plan_key from eco.org_members m join eco.organizations o on o.id=m.org_id
 left join eco.org_subscriptions s on s.org_id=o.id where m.user_id in (select user_id from public.admin_roles where role='master_admin');
-- V7 (untuk P4) kolom eco.audit_log
select column_name, data_type from information_schema.columns where table_schema='eco' and table_name='audit_log';
-- V8 ACL sign_commit_finalization (catat; harus identik setelah migration)
select proacl from pg_proc where proname='sign_commit_finalization';
```
Di luar SQL: tinjau kode Edge Function `radar-sign-finalize` (tidak ada di repo). Ia memakai service role dan menerima `orgId`/`documentId` dari klien; harus memverifikasi sendiri JWT pemanggil, keanggotaan, entitlement, dan bahwa `documentId` milik `orgId`.

## Urutan deployment
1. Backup: Supabase backup/PITR + `pg_dump --schema-only` untuk skema eco dan storage policy; simpan `rollback/20261219000100_..._down.sql`.
2. Staging (salinan produksi): jalankan V1-V8, lalu migration. Uji manual: akun Master Admin anggota org uji Starter (buka Sign, buat, kirim, tanda tangan, unggah PDF, unduh), Master Admin di org pelanggan (ditolak), pemilik Starter (ditolak), pemilik Business (berhasil), `sign_commit_finalization` lewat Edge Function (berhasil), modul lain (Nota, Accounting, Expense, POS, Inventory, Tax) smoke test.
3. Putuskan kebijakan dokumen lama pada org tanpa entitlement (hasil V5).
4. Produksi pada jam sepi: migration, ulangi V3/V8, uji ulang butir 2.
5. Deploy frontend (Vercel menjalankan `npm run build`). Boleh sebelum/sesudah migration; sebelum migration hanya tampilan yang berubah.
6. Opsional: P4 setelah V7 cocok. Rollback: file `_down.sql` (menghapus guard; policy lama tidak pernah diubah).
