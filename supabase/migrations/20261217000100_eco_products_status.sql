-- GENERATED oleh tools/gen-seed.js. Hanya memperbarui katalog produk (nama, tagline, status, urutan).
-- Tidak menyentuh paket, langganan, anggota, atau data transaksi.
begin;

insert into eco.products (key, name, tagline, status, sort_order) values
  ('nota', 'Radar Nota', 'Nota, invoice, kuitansi, dan riwayat transaksi', 'live', 0),
  ('accounting', 'Radar Accounting', 'Pembukuan, jurnal, buku besar, laporan keuangan', 'beta', 1),
  ('expense', 'Radar Expense', 'Pengeluaran, anggaran, reimbursement, approval', 'beta', 2),
  ('pos', 'Radar POS', 'Kasir, struk, shift, pembayaran, dan integrasi stok Inventory', 'beta', 3),
  ('inventory', 'Radar Inventory', 'Produk, stok, multi-gudang, transfer stok', 'beta', 4),
  ('crm', 'Radar CRM', 'Pelanggan, prospek, pipeline penjualan', 'planned', 5),
  ('hr', 'Radar HR', 'Karyawan, absensi, cuti, penggajian', 'planned', 6),
  ('tax', 'Radar Tax', 'Rekap omzet, ringkasan pajak, data SPT', 'beta', 7),
  ('sign', 'Radar Sign', 'Dokumen digital dan alur persetujuan', 'beta', 8),
  ('erp', 'Radar ERP', 'Procurement, multi-perusahaan, konsolidasi', 'planned', 9)
on conflict (key) do update set name = excluded.name, tagline = excluded.tagline, status = excluded.status, sort_order = excluded.sort_order;
commit;
