/*
 * RADAR entitlements — sumber kebenaran tunggal untuk katalog produk, paket, role, dan permission.
 *  - Dipakai portal (browser) dan tes (Node).
 *  - tools/gen-seed.js menghasilkan seed SQL dari data ini, sehingga database dan UI tidak bisa berbeda.
 *  - Di produksi, keputusan akses SELALU diambil server (eco.org_entitlements / RLS).
 *    Logika di sini hanya untuk menampilkan UI dan harus menghasilkan jawaban yang sama dengan SQL.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RadarEnt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GRACE_DAYS = 7; // past_due masih aktif selama masa tenggang ini

  const PRODUCTS = [
    { key: 'nota',       name: 'Radar Nota',       status: 'live',    tagline: 'Nota, invoice, kuitansi, dan riwayat transaksi', stage: 0 },
    { key: 'accounting', name: 'Radar Accounting', status: 'beta', tagline: 'Pembukuan, jurnal, buku besar, laporan keuangan', stage: 2 },
    { key: 'expense',    name: 'Radar Expense',    status: 'beta', tagline: 'Pengeluaran, anggaran, reimbursement, approval', stage: 2 },
    { key: 'pos',        name: 'Radar POS',        status: 'beta', tagline: 'Kasir, struk, shift, pembayaran, dan integrasi stok Inventory', stage: 3 },
    { key: 'inventory',  name: 'Radar Inventory',  status: 'beta', tagline: 'Produk, stok, multi-gudang, transfer stok', stage: 3 },
    { key: 'crm',        name: 'Radar CRM',        status: 'planned', tagline: 'Pelanggan, prospek, pipeline penjualan', stage: 3 },
    { key: 'hr',         name: 'Radar HR',         status: 'planned', tagline: 'Karyawan, absensi, cuti, penggajian', stage: 4 },
    { key: 'tax',        name: 'Radar Tax',        status: 'beta', tagline: 'Rekap omzet, ringkasan pajak, data SPT', stage: 4 },
    { key: 'sign',       name: 'Radar Sign',       status: 'planned', tagline: 'Dokumen digital dan alur persetujuan', stage: 4 },
    { key: 'erp',        name: 'Radar ERP',        status: 'planned', tagline: 'Procurement, multi-perusahaan, konsolidasi', stage: 5 }
  ];

  // null = tanpa batas. Harga sengaja tidak ada: belum diputuskan.
  const PLANS = [
    { key: 'free', name: 'Free', max_users: 1, max_branches: 1, max_tx_per_month: 50, storage_mb: 100,
      products: ['nota'], features: [] },
    { key: 'starter', name: 'Starter', max_users: 3, max_branches: 1, max_tx_per_month: 500, storage_mb: 1024,
      products: ['nota', 'expense'], features: [] },
    { key: 'professional', name: 'Professional', max_users: 10, max_branches: 2, max_tx_per_month: 5000, storage_mb: 5120,
      products: ['nota', 'accounting', 'expense', 'pos', 'inventory', 'crm', 'tax'], features: ['audit_log', 'multi_branch'] },
    { key: 'business', name: 'Business', max_users: 50, max_branches: 10, max_tx_per_month: 50000, storage_mb: 51200,
      products: ['nota', 'accounting', 'expense', 'pos', 'inventory', 'crm', 'tax', 'hr', 'sign'],
      features: ['audit_log', 'multi_branch', 'approval_workflow', 'api'] },
    { key: 'enterprise', name: 'Enterprise', max_users: null, max_branches: null, max_tx_per_month: null, storage_mb: null,
      products: ['nota', 'accounting', 'expense', 'pos', 'inventory', 'crm', 'tax', 'hr', 'sign', 'erp'],
      features: ['audit_log', 'multi_branch', 'approval_workflow', 'api', 'multi_entity', 'sso', 'consolidation'] }
  ];

  const FEATURE_LABELS = {
    audit_log: 'Audit log', multi_branch: 'Multi-cabang', approval_workflow: 'Approval workflow',
    api: 'Akses API', multi_entity: 'Multi-entitas', sso: 'Single sign-on (SSO)', consolidation: 'Laporan konsolidasi'
  };

  const PERMISSIONS = [
    ['org.read', 'Melihat organisasi'], ['org.manage', 'Mengelola profil, cabang, departemen'],
    ['members.manage', 'Mengelola anggota tim'], ['roles.manage', 'Mengubah role anggota'],
    ['billing.manage', 'Mengelola langganan'], ['audit.read', 'Melihat audit log'],
    ['report.read', 'Melihat laporan'], ['nota.write', 'Membuat nota dan invoice'],
    ['accounting.write', 'Membukukan transaksi'], ['pos.sell', 'Menjual lewat kasir'],
    ['inventory.write', 'Mengelola stok'], ['crm.write', 'Mengelola pelanggan dan prospek'],
    ['hr.manage', 'Mengelola karyawan'], ['tax.manage', 'Mengelola data pajak'],
    ['expense.submit', 'Mengajukan pengeluaran'], ['expense.approve', 'Menyetujui pengeluaran']
  ].map(([key, description]) => ({ key, description }));

  const ALL_PERMS = PERMISSIONS.map(p => p.key);

  const ROLES = [
    { key: 'owner', name: 'Owner', desc: 'Pemilik perusahaan, akses penuh', perms: ALL_PERMS },
    { key: 'org_admin', name: 'Organization Admin', desc: 'Mengelola organisasi dan tim, tanpa langganan',
      perms: ['org.read', 'org.manage', 'members.manage', 'roles.manage', 'audit.read', 'report.read'] },
    { key: 'finance_manager', name: 'Finance Manager', desc: 'Keuangan, pengeluaran, pajak',
      perms: ['org.read', 'audit.read', 'report.read', 'nota.write', 'accounting.write', 'tax.manage', 'expense.submit', 'expense.approve'] },
    { key: 'accountant', name: 'Accountant', desc: 'Pembukuan dan pajak',
      perms: ['org.read', 'report.read', 'nota.write', 'accounting.write', 'tax.manage', 'expense.submit'] },
    { key: 'sales', name: 'Sales', desc: 'Penjualan dan pelanggan',
      perms: ['org.read', 'nota.write', 'crm.write', 'expense.submit'] },
    { key: 'cashier', name: 'Cashier', desc: 'Kasir', perms: ['org.read', 'pos.sell'] },
    { key: 'inventory_staff', name: 'Inventory Staff', desc: 'Stok dan gudang', perms: ['org.read', 'inventory.write'] },
    { key: 'hr_manager', name: 'HR Manager', desc: 'Karyawan dan penggajian', perms: ['org.read', 'hr.manage', 'expense.submit'] },
    { key: 'employee', name: 'Employee', desc: 'Karyawan umum', perms: ['org.read', 'expense.submit'] },
    { key: 'auditor', name: 'Auditor', desc: 'Hanya baca laporan dan audit', perms: ['org.read', 'audit.read', 'report.read'] }
  ];

  const SEGMENTS = {
    umkm: 'UMKM', business: 'Business', corporate: 'Corporate'
  };

  const byKey = (arr, k) => arr.find(x => x.key === k) || null;
  const getPlan = k => byKey(PLANS, k);
  const getProduct = k => byKey(PRODUCTS, k);
  const getRole = k => byKey(ROLES, k);

  function can(roleKey, perm) {
    const r = getRole(roleKey);
    return !!r && r.perms.includes(perm);
  }

  /** Plan yang berlaku sekarang. Status tidak aktif/kedaluwarsa jatuh ke Free (sama dengan eco.effective_plan). */
  function effectivePlanKey(sub, now) {
    now = now ? new Date(now) : new Date();
    if (!sub || !sub.plan_key) return 'free';
    const end = sub.current_period_end ? new Date(sub.current_period_end) : null;
    if (sub.status === 'active' || sub.status === 'trialing') {
      return (!end || end > now) ? sub.plan_key : 'free';
    }
    if (sub.status === 'past_due' && end) {
      return (end.getTime() + GRACE_DAYS * 864e5 > now.getTime()) ? sub.plan_key : 'free';
    }
    return 'free';
  }

  function activeAddons(addons, now) {
    now = now ? new Date(now) : new Date();
    return (addons || []).filter(a => !a.ends_at || new Date(a.ends_at) > now);
  }

  /** Paket tidak terbaca / tidak dikenal: jangan disamarkan sebagai Free. Hanya Nota dan add-on. */
  function unknownEntitlements(rawKey, addons, now) {
    const products = new Set(['nota']);
    activeAddons(addons, now).filter(a => a.kind === 'product' && a.product_key).forEach(a => products.add(a.product_key));
    return { plan_key: rawKey || null, unknown: true, downgraded: false, products: [...products], features: [],
      limits: { users: null, branches: null, tx_per_month: null, storage_mb: null } };
  }

  /** Hak lengkap sebuah organisasi: produk, fitur, batas. */
  function resolve(sub, addons, now) {
    const planKey = effectivePlanKey(sub, now);
    const plan = getPlan(planKey);
    if (!plan) return unknownEntitlements(planKey, addons, now);
    const ad = activeAddons(addons, now);
    const products = new Set(plan.products);
    ad.filter(a => a.kind === 'product' && a.product_key).forEach(a => products.add(a.product_key));
    const extraUsers = ad.filter(a => a.kind === 'extra_users').reduce((s, a) => s + (a.qty || 0), 0);
    const extraBranches = ad.filter(a => a.kind === 'extra_branches').reduce((s, a) => s + (a.qty || 0), 0);
    const lim = (base, extra) => base === null ? null : base + extra;
    return {
      plan_key: planKey,
      downgraded: !!sub && sub.plan_key !== planKey,
      products: [...products],
      features: [...plan.features],
      limits: {
        users: lim(plan.max_users, extraUsers),
        branches: lim(plan.max_branches, extraBranches),
        tx_per_month: plan.max_tx_per_month,
        storage_mb: plan.storage_mb
      }
    };
  }

  const hasProduct = (ent, key) => ent.products.includes(key);
  const hasFeature = (ent, f) => ent.features.includes(f);
  const underLimit = (limit, used) => limit === null || used < limit;

  /** Keadaan sebuah produk untuk organisasi tertentu: locked | planned | available. */
  function productState(ent, productKey) {
    const p = getProduct(productKey);
    if (!p) return 'locked';
    if (!hasProduct(ent, productKey)) return 'locked';
    return p.status === 'planned' ? 'planned' : 'available';
  }

  /** Paket terendah yang menyertakan produk/fitur — untuk teks upgrade. */
  function minPlanFor({ product, feature }) {
    const p = PLANS.find(pl => (product ? pl.products.includes(product) : pl.features.includes(feature)));
    return p ? p.key : null;
  }

  function daysLeft(sub, now) {
    if (!sub || !sub.current_period_end) return null;
    now = now ? new Date(now) : new Date();
    return Math.ceil((new Date(sub.current_period_end) - now) / 864e5);
  }

  return { PRODUCTS, PLANS, ROLES, PERMISSIONS, SEGMENTS, FEATURE_LABELS, GRACE_DAYS,
    getPlan, getProduct, getRole, can, effectivePlanKey, resolve, unknownEntitlements, hasProduct, hasFeature,
    underLimit, productState, minPlanFor, daysLeft };
});
