# RADAR Business Ecosystem — Fondasi (Tahap 1)

Status jujur: **prototipe portal yang berjalan dengan data dummy + migration database aditif yang sudah diuji pada PostgreSQL lokal.**
Belum ada yang terhubung ke proyek Supabase, Radar Nota, atau pembayaran sungguhan. Kode produksi Radar Nota belum tersedia di workspace, jadi tidak disentuh.

## Menjalankan
```bash
npm run build        # portal/dist/index.html (satu file, tanpa dependency)
npm run serve        # http://localhost:8080  (atau buka dist/index.html langsung)
```
Login demo menerima email apa saja. Data tersimpan di localStorage; "Akun → Reset data demo" mengembalikannya.
Akun demo punya 3 organisasi (UMKM / Business / Corporate) dengan role berbeda untuk mencoba hak akses.

## Pengujian
```bash
npm run test:js      # logika entitlement, paritas dengan SQL, seed sinkron (7 tes)
npm run test:sql     # PostgreSQL lokal sementara: migration, RLS, batas paket, rollback (butuh postgres terpasang)
npm run test:ui      # Playwright + Chrome: alur, hak akses, overflow mobile/desktop
```

## Struktur
| Path | Isi |
|---|---|
| `packages/entitlements/index.js` | Sumber kebenaran katalog produk, paket, role, permission + resolver entitlement |
| `tools/gen-seed.js` | Menghasilkan seed SQL dari file di atas (`--check` memastikan sinkron) |
| `supabase/migrations/…0100_eco_foundation.sql` | Schema `eco`: organisasi, anggota, role, cabang, departemen, langganan, add-on, audit, RLS, RPC |
| `supabase/migrations/…0200_eco_seed.sql` | Seed (generated, idempotent) |
| `supabase/rollback/…_down.sql` | `drop schema eco cascade` — tidak menyentuh `public`/`auth` |
| `supabase/tests/` | Stub Supabase + 60-an asersi SQL + runner |
| `portal/src/` | UI (vanilla JS, tanpa framework), `adapter-mock.js` (aktif), `adapter-supabase.js` (kerangka, belum diuji) |
| `docs/INTEGRASI.md` | Langkah menghubungkan ke Supabase dan Radar Nota Premium, serta hambatan |

## Keputusan desain
- **Schema terpisah `eco`**: nol risiko bentrok nama dengan tabel Radar Nota yang belum diaudit; rollback satu perintah.
- **Tidak mengubah** `handle_new_user`, `issue_radar_document_number`, `rls_auto_enable`, `set_updated_at`, tabel transaksi, atau langganan lama.
- **Satu sumber status langganan** untuk ekosistem: `eco.org_subscriptions`, hanya bisa ditulis server. Kolom `source='legacy_nota_premium'` disiapkan untuk jembatan ke Premium lama, tetapi jembatannya **belum dibuat**.
- **Tanpa framework build**: karena instalasi paket tidak tersedia di lingkungan ini. Next.js tetap kandidat saat portal dipindah dari Blogger; logika di `packages/` dan SQL tidak bergantung padanya.
- Harga paket sengaja kosong ("belum ditetapkan"): keputusan bisnis Anda.
