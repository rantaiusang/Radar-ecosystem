# Menghubungkan fondasi ke Supabase dan Radar Nota

Urutan aman. Lakukan pertama di **proyek staging / branch Supabase**, bukan produksi.

1. **Backup** database (Supabase → Database → Backups, atau `pg_dump`).
2. Jalankan `supabase/migrations/20261214000100_eco_foundation.sql`, lalu `…0200_eco_seed.sql` (SQL Editor atau `supabase db push`). Keduanya hanya membuat schema `eco`.
3. Settings → API → **Exposed schemas**: tambahkan `eco`.
4. Jalankan query verifikasi: `select count(*) from eco.roles;` (10) dan `select key from eco.plans;` (5).
5. Rollback bila perlu: `supabase/rollback/20261214000100_eco_foundation_down.sql`.

## Yang BELUM dibuat (harus dikerjakan sebelum produksi)
| Hal | Catatan |
|---|---|
| Jembatan Premium Radar Nota → `eco.org_subscriptions` | Butuh skema tabel langganan lama dan cara aktivasinya. Rencana: function/trigger server yang menyalin status ke `eco` dengan `source='legacy_nota_premium'`, satu arah, idempotent. Sumber kebenaran tidak boleh ganda. |
| Pembayaran + webhook | Butuh keputusan penyedia pembayaran dan harga. Penulisan `eco.org_subscriptions` hanya lewat Edge Function (service role) dengan verifikasi tanda tangan webhook dan idempotency key. |
| Undangan anggota via email | `eco.add_member` menerima `user_id` yang sudah ada. Undangan email perlu Edge Function (Auth admin invite). |
| Profil anggota yang terbaca sesama anggota | `auth.users` tidak bisa dibaca client. Perlu tabel/view profil (nama, email) dengan RLS per organisasi. Jangan ubah `handle_new_user` tanpa audit. |
| Adapter Supabase | `portal/src/adapter-supabase.js` hanya kerangka; belum dijalankan terhadap proyek nyata. |
| Skema nomor dokumen, `rls_auto_enable` | Hanya diketahui namanya. Pastikan `rls_auto_enable` (kemungkinan event trigger) tidak membingungkan tabel `eco` yang sudah ber-RLS. |
| Permission yang dapat dikonfigurasi per organisasi | Saat ini role tetap (seed). Tabel override per organisasi disiapkan pada tahap berikutnya. |
| Rate limiting, monitoring, backup terjadwal | Level infrastruktur Supabase/Edge, bukan bagian migration ini. |
| Entitlement per produk (mis. batas transaksi nyata) | Penghitungan pemakaian dari Radar Nota/POS belum ada; angka di portal adalah data contoh. |

## Pemetaan Radar Nota Premium (usulan, belum diputuskan)
Pengguna Premium lama → organisasi pribadi dengan paket `starter` (atau paket lain sesuai keputusan harga) dan `source='legacy_nota_premium'`. Perlu keputusan bisnis.
