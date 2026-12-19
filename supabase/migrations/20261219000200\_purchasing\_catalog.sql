-- Radar Purchasing: HANYA katalog produk dan hak paket. Tidak membuat tabel/fungsi Purchasing
-- (sudah ada di Supabase) dan tidak menyentuh harga, kuota, langganan, atau data transaksi.
-- Idempotent: aman dijalankan ulang.
begin;

-- 1. Urutan katalog: Nota, Accounting, Expense, POS, Purchasing, Inventory, CRM, HR, Tax, Sign, ERP.
insert into eco.products (key, name, tagline, status, sort_order) values
  ('nota',       'Radar Nota',       'Nota, invoice, kuitansi, dan riwayat transaksi', 'live', 0),
  ('accounting', 'Radar Accounting', 'Pembukuan, jurnal, buku besar, laporan keuangan', 'beta', 1),
  ('expense',    'Radar Expense',    'Pengeluaran, anggaran, reimbursement, approval', 'beta', 2),
  ('pos',        'Radar POS',        'Kasir, struk, shift, pembayaran, dan integrasi stok Inventory', 'beta', 3),
  ('purchasing', 'Radar Purchasing', 'Pengadaan barang, permintaan pembelian, dan pengelolaan supplier.', 'beta', 4),
  ('inventory',  'Radar Inventory',  'Produk, stok, multi-gudang, transfer stok', 'beta', 5),
  ('crm',        'Radar CRM',        'Pelanggan, prospek, pipeline penjualan', 'planned', 6),
  ('hr',         'Radar HR',         'Karyawan, absensi, cuti, penggajian', 'planned', 7),
  ('tax',        'Radar Tax',        'Rekap omzet, ringkasan pajak, data SPT', 'beta', 8),
  ('sign',       'Radar Sign',       'Dokumen digital dan alur persetujuan', 'beta', 9),
  ('erp',        'Radar ERP',        'Procurement, multi-perusahaan, konsolidasi', 'planned', 10)
on conflict (key) do update
  set name = excluded.name, tagline = excluded.tagline, status = excluded.status, sort_order = excluded.sort_order;

-- 2. Hak paket: Professional (Basic), Business (Advanced), Enterprise. Free dan Starter tidak berubah (terkunci).
--    Hanya menambah 'purchasing' ke features.modules bila berbentuk array dan belum ada.
update eco.plans
   set features = jsonb_set(features, '{modules}', (features->'modules') || to_jsonb('purchasing'::text))
 where key in ('professional', 'business', 'enterprise')
   and jsonb_typeof(features->'modules') = 'array'
   and not (features->'modules') ? 'purchasing';

commit;
