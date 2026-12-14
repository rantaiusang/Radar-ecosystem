-- GENERATED oleh tools/gen-seed.js dari packages/entitlements/index.js. JANGAN edit manual.
-- Seed bersifat idempotent (on conflict do update) sehingga aman dijalankan ulang.
begin;

insert into eco.products (key, name, tagline, status, sort_order) values
  ('nota', 'Radar Nota', 'Nota, invoice, kuitansi, dan riwayat transaksi', 'live', 0),
  ('accounting', 'Radar Accounting', 'Pembukuan, jurnal, buku besar, laporan keuangan', 'planned', 1),
  ('expense', 'Radar Expense', 'Pengeluaran, anggaran, reimbursement, approval', 'planned', 2),
  ('pos', 'Radar POS', 'Kasir, struk, shift, multi-outlet', 'planned', 3),
  ('inventory', 'Radar Inventory', 'Produk, stok, multi-gudang, transfer stok', 'planned', 4),
  ('crm', 'Radar CRM', 'Pelanggan, prospek, pipeline penjualan', 'planned', 5),
  ('hr', 'Radar HR', 'Karyawan, absensi, cuti, penggajian', 'planned', 6),
  ('tax', 'Radar Tax', 'Rekap omzet, ringkasan pajak, data SPT', 'planned', 7),
  ('sign', 'Radar Sign', 'Dokumen digital dan alur persetujuan', 'planned', 8),
  ('erp', 'Radar ERP', 'Procurement, multi-perusahaan, konsolidasi', 'planned', 9)
on conflict (key) do update set name = excluded.name, tagline = excluded.tagline, status = excluded.status, sort_order = excluded.sort_order;

insert into eco.plans (key, name, sort_order, max_users, max_branches, max_tx_per_month, storage_mb, features) values
  ('free', 'Free', 0, 1, 1, 50, 100, '{}'::text[]),
  ('starter', 'Starter', 1, 3, 1, 500, 1024, '{}'::text[]),
  ('professional', 'Professional', 2, 10, 2, 5000, 5120, array['audit_log', 'multi_branch']::text[]),
  ('business', 'Business', 3, 50, 10, 50000, 51200, array['audit_log', 'multi_branch', 'approval_workflow', 'api']::text[]),
  ('enterprise', 'Enterprise', 4, null, null, null, null, array['audit_log', 'multi_branch', 'approval_workflow', 'api', 'multi_entity', 'sso', 'consolidation']::text[])
on conflict (key) do update set name = excluded.name, sort_order = excluded.sort_order, max_users = excluded.max_users, max_branches = excluded.max_branches, max_tx_per_month = excluded.max_tx_per_month, storage_mb = excluded.storage_mb, features = excluded.features;

delete from eco.plan_products;
insert into eco.plan_products (plan_key, product_key) values
  ('free', 'nota'),
  ('starter', 'nota'),
  ('starter', 'expense'),
  ('professional', 'nota'),
  ('professional', 'accounting'),
  ('professional', 'expense'),
  ('professional', 'pos'),
  ('professional', 'inventory'),
  ('professional', 'crm'),
  ('professional', 'tax'),
  ('business', 'nota'),
  ('business', 'accounting'),
  ('business', 'expense'),
  ('business', 'pos'),
  ('business', 'inventory'),
  ('business', 'crm'),
  ('business', 'tax'),
  ('business', 'hr'),
  ('business', 'sign'),
  ('enterprise', 'nota'),
  ('enterprise', 'accounting'),
  ('enterprise', 'expense'),
  ('enterprise', 'pos'),
  ('enterprise', 'inventory'),
  ('enterprise', 'crm'),
  ('enterprise', 'tax'),
  ('enterprise', 'hr'),
  ('enterprise', 'sign'),
  ('enterprise', 'erp');

insert into eco.permissions (key, description) values
  ('org.read', 'Melihat organisasi'),
  ('org.manage', 'Mengelola profil, cabang, departemen'),
  ('members.manage', 'Mengelola anggota tim'),
  ('roles.manage', 'Mengubah role anggota'),
  ('billing.manage', 'Mengelola langganan'),
  ('audit.read', 'Melihat audit log'),
  ('report.read', 'Melihat laporan'),
  ('nota.write', 'Membuat nota dan invoice'),
  ('accounting.write', 'Membukukan transaksi'),
  ('pos.sell', 'Menjual lewat kasir'),
  ('inventory.write', 'Mengelola stok'),
  ('crm.write', 'Mengelola pelanggan dan prospek'),
  ('hr.manage', 'Mengelola karyawan'),
  ('tax.manage', 'Mengelola data pajak'),
  ('expense.submit', 'Mengajukan pengeluaran'),
  ('expense.approve', 'Menyetujui pengeluaran')
on conflict (key) do update set description = excluded.description;

insert into eco.roles (key, name, description) values
  ('owner', 'Owner', 'Pemilik perusahaan, akses penuh'),
  ('org_admin', 'Organization Admin', 'Mengelola organisasi dan tim, tanpa langganan'),
  ('finance_manager', 'Finance Manager', 'Keuangan, pengeluaran, pajak'),
  ('accountant', 'Accountant', 'Pembukuan dan pajak'),
  ('sales', 'Sales', 'Penjualan dan pelanggan'),
  ('cashier', 'Cashier', 'Kasir'),
  ('inventory_staff', 'Inventory Staff', 'Stok dan gudang'),
  ('hr_manager', 'HR Manager', 'Karyawan dan penggajian'),
  ('employee', 'Employee', 'Karyawan umum'),
  ('auditor', 'Auditor', 'Hanya baca laporan dan audit')
on conflict (key) do update set name = excluded.name, description = excluded.description;

delete from eco.role_permissions;
insert into eco.role_permissions (role_key, permission_key) values
  ('owner', 'org.read'),
  ('owner', 'org.manage'),
  ('owner', 'members.manage'),
  ('owner', 'roles.manage'),
  ('owner', 'billing.manage'),
  ('owner', 'audit.read'),
  ('owner', 'report.read'),
  ('owner', 'nota.write'),
  ('owner', 'accounting.write'),
  ('owner', 'pos.sell'),
  ('owner', 'inventory.write'),
  ('owner', 'crm.write'),
  ('owner', 'hr.manage'),
  ('owner', 'tax.manage'),
  ('owner', 'expense.submit'),
  ('owner', 'expense.approve'),
  ('org_admin', 'org.read'),
  ('org_admin', 'org.manage'),
  ('org_admin', 'members.manage'),
  ('org_admin', 'roles.manage'),
  ('org_admin', 'audit.read'),
  ('org_admin', 'report.read'),
  ('finance_manager', 'org.read'),
  ('finance_manager', 'audit.read'),
  ('finance_manager', 'report.read'),
  ('finance_manager', 'nota.write'),
  ('finance_manager', 'accounting.write'),
  ('finance_manager', 'tax.manage'),
  ('finance_manager', 'expense.submit'),
  ('finance_manager', 'expense.approve'),
  ('accountant', 'org.read'),
  ('accountant', 'report.read'),
  ('accountant', 'nota.write'),
  ('accountant', 'accounting.write'),
  ('accountant', 'tax.manage'),
  ('accountant', 'expense.submit'),
  ('sales', 'org.read'),
  ('sales', 'nota.write'),
  ('sales', 'crm.write'),
  ('sales', 'expense.submit'),
  ('cashier', 'org.read'),
  ('cashier', 'pos.sell'),
  ('inventory_staff', 'org.read'),
  ('inventory_staff', 'inventory.write'),
  ('hr_manager', 'org.read'),
  ('hr_manager', 'hr.manage'),
  ('hr_manager', 'expense.submit'),
  ('employee', 'org.read'),
  ('employee', 'expense.submit'),
  ('auditor', 'org.read'),
  ('auditor', 'audit.read'),
  ('auditor', 'report.read');

commit;
