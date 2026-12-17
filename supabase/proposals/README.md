# Usulan SQL (BELUM diterapkan, tidak dijalankan otomatis)

Folder ini di luar `supabase/migrations`, jadi `supabase db push` tidak menjalankannya.
Setiap usulan punya file `_down.sql` untuk rollback. Diuji hanya pada PostgreSQL lokal
(`bash supabase/tests/run_modules.sh`). Coba di project Supabase staging/salinan sebelum produksi.

| File | Masalah | Dampak bila diterapkan | Risiko |
|---|---|---|---|
| P1_org_admin_role | `is_org_admin` memeriksa role `admin`; role yang ada `org_admin` | `org_admin` bisa mengelola Accounting dan persetujuan Expense | Memperluas hak org_admin |
| P2_enforce_plan | Server tidak membatasi Accounting/Expense/Tax menurut paket | Data BARU ditolak (`product_not_in_plan`) bila paket organisasi tidak mencakup modul; data lama tetap terbaca | Organisasi tanpa paket yang benar di `org_subscriptions` tidak bisa menambah data; Master Admin non-anggota juga ditolak |
| P3_admin_roles_select | Migration Master Admin menyalakan RLS `admin_roles` tanpa policy baca | Portal dapat mengenali Master Admin (hanya baris miliknya sendiri) | Periksa dulu `pg_policies`; mungkin sudah ada policy lain |

Belum diusulkan: Master Admin belum bisa menulis Inventory/Tax (memakai pemeriksaan role terpisah);
RPC `expense_create_transaction` belum menerima nomor referensi.
