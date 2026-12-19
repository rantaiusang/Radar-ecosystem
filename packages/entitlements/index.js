/*
 * RADAR entitlements — pemetaan katalog paket/produk, role, dan permission untuk UI.
 *  - Dipakai portal (browser) dan tes (Node).
 *  - Mode Supabase: katalog paket dibaca dari eco.plans dan eco.products (lewat adapter) dan dipetakan di sini.
 *    Database adalah sumber harga, kuota, dan modul. Konstanta DEMO_* hanya untuk mode mock.
 *  - Di produksi, keputusan akses SELALU diambil server (RLS / fungsi backend). Logika di sini hanya menampilkan UI.
 *  - tools/gen-seed.js tidak lagi dipakai: skema produksi (features JSONB, tanpa plan_products) berbeda dari seed lama.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RadarEnt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Hanya dipakai bila data langganan past_due TIDAK menyediakan grace_period_end.
  const GRACE_DAYS = 7;

  /* ======================================================================================
   * KATALOG PAKET & PRODUK
   *  - Produksi (Supabase): katalog dibaca dari eco.plans dan eco.products lewat adapter, lalu dipetakan oleh
   *    applyCatalog(). Tidak ada harga, kuota, atau hak modul produksi yang ditulis di JS.
   *  - Mode mock: DEMO_CATALOG di bawah memakai bentuk baris yang SAMA dengan database, sehingga mock
   *    menjalankan pemetaan yang sama. Nilainya salinan data produksi yang sudah dikonfirmasi, hanya untuk pengembangan.
   *  - Tanpa katalog (belum dimuat / gagal): PLANS dan PRODUCTS kosong. Tidak ada fallback ke data demo.
   * Aturan kuota: -1 = tanpa batas (null), 0 = tidak mendapat kuota, null/hilang/tak valid = TIDAK DIKETAHUI (undefined).
   * ==================================================================================== */
  // Urutan katalog FINAL (alur operasional UMKM). Sumber urutan produksi = eco.products.sort_order;
  // baris ini hanya cermin untuk mode demo/tes. Jangan ubah salah satu tanpa yang lain.
  const DEMO_PRODUCT_ROWS = [
    { key: 'purchasing', name: 'Radar Purchasing', status: 'live',    tagline: 'Pengadaan barang, permintaan pembelian, dan pengelolaan supplier.', sort_order: 0 },
    { key: 'inventory',  name: 'Radar Inventory',  status: 'beta',    tagline: 'Produk, stok, multi-gudang, transfer stok', sort_order: 1 },
    { key: 'pos',        name: 'Radar POS',        status: 'beta',    tagline: 'Kasir, struk, shift, pembayaran, dan integrasi stok Inventory', sort_order: 2 },
    { key: 'nota',       name: 'Radar Nota',       status: 'live',    tagline: 'Nota, invoice, kuitansi, dan riwayat transaksi', sort_order: 3 },
    { key: 'expense',    name: 'Radar Expense',    status: 'beta',    tagline: 'Pengeluaran, anggaran, reimbursement, approval', sort_order: 4 },
    { key: 'accounting', name: 'Radar Accounting', status: 'beta',    tagline: 'Pembukuan, jurnal, buku besar, laporan keuangan', sort_order: 5 },
    { key: 'crm',        name: 'Radar CRM',        status: 'planned', tagline: 'Pelanggan, prospek, pipeline penjualan', sort_order: 6 },
    { key: 'hr',         name: 'Radar HR',         status: 'planned', tagline: 'Karyawan, absensi, cuti, penggajian', sort_order: 7 },
    { key: 'tax',        name: 'Radar Tax',        status: 'beta',    tagline: 'Rekap omzet, ringkasan pajak, data SPT', sort_order: 8 },
    { key: 'sign',       name: 'Radar Sign',       status: 'beta',    tagline: 'Dokumen digital dan alur persetujuan', sort_order: 9 },
    { key: 'erp',        name: 'Radar ERP',        status: 'planned', tagline: 'Procurement, multi-perusahaan, konsolidasi', sort_order: 10 }
  ];
  const M_PRO = ['nota', 'expense', 'accounting', 'pos', 'purchasing', 'inventory', 'crm', 'tax'];
  const DEMO_PLAN_ROWS = [
    { key: 'free', name: 'Free', price_monthly: 0, trial_days: 0, is_active: true,
      features: { max_users: 1, max_branches: 1, max_departments: 1, max_organizations: 1, max_transactions_monthly: 50, storage_gb: 1, retention_days: 30, modules: ['nota'] } },
    { key: 'starter', name: 'Starter', price_monthly: 99000, trial_days: 7, is_active: true,
      features: { annual_price: 1009800, max_users: 3, max_branches: 1, max_departments: 3, max_organizations: 1, max_transactions_monthly: 500, storage_gb: 5, retention_days: 365, modules: ['nota', 'expense'] } },
    { key: 'professional', name: 'Professional', price_monthly: 299000, trial_days: 0, is_active: true,
      features: { annual_price: 3049800, max_users: 10, max_branches: 2, max_departments: 10, max_organizations: 3, max_transactions_monthly: 5000, storage_gb: 20, retention_days: 1095, modules: M_PRO } },
    { key: 'business', name: 'Business', price_monthly: 799000, trial_days: 0, is_active: true,
      features: { annual_price: 8149800, max_users: 50, max_branches: 10, max_departments: -1, max_organizations: 10, max_transactions_monthly: 50000, storage_gb: 100, retention_days: 1825,
        modules: M_PRO.concat(['hr', 'sign', 'api', 'approval']) } },
    { key: 'enterprise', name: 'Enterprise', price_monthly: 0, trial_days: 0, is_active: true,
      features: { custom_contract: true, annual_price: 0, max_users: -1, max_branches: -1, max_departments: -1, max_organizations: -1, max_transactions_monthly: -1, storage_gb: -1, retention_days: -1,
        modules: M_PRO.concat(['hr', 'sign', 'erp', 'api', 'approval']) } },
    // Premium: nonaktif, tidak boleh ditawarkan. Kuota sengaja tidak diisi (tidak dikarang): terbaca "tidak diketahui".
    { key: 'premium', name: 'Premium', price_monthly: 59000, trial_days: 7, is_active: false, features: { modules: ['nota'] } }
  ];
  const DEMO_CATALOG = { plans: DEMO_PLAN_ROWS, products: DEMO_PRODUCT_ROWS };

  const FEATURE_LABELS = {
    audit_log: 'Audit log', multi_branch: 'Multi-cabang', approval_workflow: 'Approval workflow',
    api: 'Akses API', multi_entity: 'Multi-entitas', sso: 'Single sign-on (SSO)', consolidation: 'Laporan konsolidasi'
  };

  // Modul produksi yang sebenarnya adalah fitur (mis. "api", "approval" di features.modules) -> fitur, bukan produk.
  const FEATURE_ALIASES = { api: 'api', approval: 'approval_workflow', approval_workflow: 'approval_workflow', audit_log: 'audit_log',
    multi_branch: 'multi_branch', multi_entity: 'multi_entity', sso: 'sso', consolidation: 'consolidation' };
  const PRODUCT_STATUSES = ['live', 'beta', 'planned'];

  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const toNumber = v => (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) ? Number(v) : v;

  /** Kuota dari JSONB: angka >= 0; -1 -> null (tanpa batas); selain itu undefined (TIDAK DIKETAHUI, bukan tanpa batas). */
  function parseLimit(v) {
    const n = toNumber(v);
    if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
    if (n === -1) return null;
    if (n < 0) return undefined;
    return n;
  }
  const limitKind = v => v === undefined ? 'unknown' : v === null ? 'unlimited' : 'limited';
  function parseMoney(v) {
    const n = toNumber(v);
    return (typeof n === 'number' && Number.isFinite(n) && n >= 0) ? n : null;
  }
  const pick = (f, name) => (f[name] !== undefined ? f[name] : (isObj(f.limits) ? f.limits[name] : undefined));

  /** features.modules: array nama atau objek {nama: true}. Mengembalikan null bila bentuknya tidak dikenal. */
  function parseModules(m) {
    let keys;
    if (Array.isArray(m)) keys = m.filter(x => typeof x === 'string');
    else if (isObj(m)) keys = Object.keys(m).filter(k => m[k] === true || m[k] === 'true' || (isObj(m[k]) && m[k].enabled === true));
    else return null;
    const out = { products: [], features: [] };
    keys.map(k => k.trim().toLowerCase()).filter(Boolean).forEach(k => {
      const bucket = FEATURE_ALIASES[k] ? out.features : out.products, val = FEATURE_ALIASES[k] || k;
      if (!bucket.includes(val)) bucket.push(val);
    });
    return out;
  }

  /** Satu baris eco.plans -> struktur entitlement internal. */
  function mapPlanRow(row) {
    let f = row.features;
    if (typeof f === 'string') { try { f = JSON.parse(f); } catch (e) { f = null; } }
    f = isObj(f) ? f : {};
    const mods = parseModules(f.modules);
    const limits = {
      users: parseLimit(pick(f, 'max_users')), branches: parseLimit(pick(f, 'max_branches')),
      departments: parseLimit(pick(f, 'max_departments')), organizations: parseLimit(pick(f, 'max_organizations')),
      tx_per_month: parseLimit(pick(f, 'max_transactions_monthly')), storage_gb: parseLimit(pick(f, 'storage_gb')),
      retention_days: parseLimit(pick(f, 'retention_days'))
    };
    limits.storage_mb = typeof limits.storage_gb === 'number' ? Math.round(limits.storage_gb * 1024) : limits.storage_gb; // 1 GB = 1024 MB
    const features = mods ? mods.features.slice() : [];
    Object.keys(FEATURE_LABELS).forEach(k => { if (f[k] === true && !features.includes(k)) features.push(k); });
    // multi_branch tidak disimpan di produksi: diturunkan dari kuota cabang (lebih dari 1 atau tanpa batas).
    if (!features.includes('multi_branch') && (limits.branches === null || (typeof limits.branches === 'number' && limits.branches > 1))) features.push('multi_branch');
    const trial = Number(row.trial_days);
    return {
      key: String(row.key), name: row.name || String(row.key),
      price_monthly: parseMoney(row.price_monthly), price_yearly: parseMoney(pick(f, 'annual_price')),
      trial_days: Number.isInteger(trial) && trial >= 0 ? trial : null,
      is_active: row.is_active === true,
      custom_contract: f.custom_contract === true || f.custom_contract === 'true' || row.custom_contract === true,
      limits, modules_known: !!mods, products: mods ? mods.products : [], features
    };
  }
  function mapProductRows(rows) {
    return rows.filter(r => r && r.key).map((r, i) => ({
      key: String(r.key), name: r.name || String(r.key), tagline: r.tagline || '',
      status: PRODUCT_STATUSES.includes(r.status) ? r.status : 'planned',   // status tak dikenal = belum siap
      sort: Number.isFinite(Number(r.sort_order)) && r.sort_order !== null ? Number(r.sort_order) : i
    })).sort((a, b) => a.sort - b.sort);
  }
  // Urutan tampilan: kontrak khusus terakhir, lainnya menurut harga bulanan (harga tak diketahui sebelum kontrak).
  const planRank = p => (p.custom_contract ? 2 : p.price_monthly === null ? 1 : 0);
  const sortPlans = ps => ps.sort((a, b) => planRank(a) - planRank(b) || (a.price_monthly || 0) - (b.price_monthly || 0) || (a.key < b.key ? -1 : 1));

  let catalog = buildCatalog('demo', DEMO_CATALOG.plans, DEMO_CATALOG.products);
  function buildCatalog(source, planRows, productRows) {
    if (!Array.isArray(planRows) || !planRows.length) throw new Error('catalog_plans_empty');
    if (!Array.isArray(productRows) || !productRows.length) throw new Error('catalog_products_empty');
    return { source, status: 'ready', error: null, plans: sortPlans(planRows.filter(r => r && r.key).map(mapPlanRow)), products: mapProductRows(productRows) };
  }
  /** Terapkan katalog dari database. Melempar galat bila kosong/tak valid; state sebelumnya tidak diubah. */
  function applyCatalog(raw, source) {
    catalog = buildCatalog(source || 'db', raw && raw.plans, raw && raw.products);
    return catalog;
  }
  const setCatalogLoading = () => { catalog = { source: 'db', status: 'loading', error: null, plans: [], products: [] }; };
  const setCatalogError = err => { catalog = { source: 'db', status: 'error', error: (err && err.message) || String(err || 'catalog_error'), plans: [], products: [] }; };
  const resetDemoCatalog = () => { catalog = buildCatalog('demo', DEMO_CATALOG.plans, DEMO_CATALOG.products); };
  const catalogState = () => ({ status: catalog.status, source: catalog.source, error: catalog.error });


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
  const getPlan = k => byKey(catalog.plans, k);
  const getProduct = k => byKey(catalog.products, k);
  const getRole = k => byKey(ROLES, k);
  const offeredPlans = () => catalog.plans.filter(p => p.is_active);   // hanya paket aktif yang boleh ditawarkan

  function can(roleKey, perm) {
    const r = getRole(roleKey);
    return !!r && r.perms.includes(perm);
  }

  // Tanggal kosong = null; tanggal rusak = Invalid Date (semua perbandingan salah, sehingga akses tidak dibuka).
  const toDate = v => (v === null || v === undefined || v === '') ? null : new Date(v);
  const validDate = d => !!d && !isNaN(d.getTime());

  /**
   * Plan yang berlaku sekarang. Status tidak aktif/kedaluwarsa jatuh ke Free.
   *  - active/trialing: berlaku sampai current_period_end. Tanpa tanggal: tetap sesuai status (lihat periodKnown).
   *  - past_due: berlaku sampai grace_period_end bila ada; bila tidak ada, current_period_end + GRACE_DAYS; tanpa keduanya: Free.
   */
  function effectivePlanKey(sub, now) {
    now = now ? new Date(now) : new Date();
    if (!sub || !sub.plan_key) return 'free';
    const end = toDate(sub.current_period_end);
    if (sub.status === 'active' || sub.status === 'trialing') return (!end || end > now) ? sub.plan_key : 'free';
    if (sub.status === 'past_due') {
      const grace = toDate(sub.grace_period_end);
      const until = grace || (end ? new Date(end.getTime() + GRACE_DAYS * 864e5) : null);
      return (until && until > now) ? sub.plan_key : 'free';
    }
    return 'free';
  }

  /** false bila masa berlaku tidak dapat dipastikan (trial/past_due tanpa tanggal yang valid). Bukan berarti tanpa batas. */
  function periodKnown(sub) {
    if (!sub) return false;
    if (sub.status === 'trialing') return validDate(toDate(sub.current_period_end));
    if (sub.status === 'past_due') return validDate(toDate(sub.grace_period_end)) || validDate(toDate(sub.current_period_end));
    return true;
  }

  function activeAddons(addons, now) {
    now = now ? new Date(now) : new Date();
    return (addons || []).filter(a => !a.ends_at || new Date(a.ends_at) > now);
  }

  const UNKNOWN_LIMITS = () => ({ users: undefined, branches: undefined, departments: undefined, organizations: undefined,
    tx_per_month: undefined, storage_gb: undefined, storage_mb: undefined, retention_days: undefined });

  /** Paket tidak terbaca / tidak dikenal / katalog belum ada: jangan disamarkan sebagai Free. Hanya Nota dan add-on. Kuota = tidak diketahui. */
  function unknownEntitlements(rawKey, addons, now) {
    const products = new Set(['nota']);
    activeAddons(addons, now).filter(a => a.kind === 'product' && a.product_key).forEach(a => products.add(a.product_key));
    return { plan_key: rawKey || null, unknown: true, downgraded: false, period_known: false, plan_inactive: false, products: [...products], features: [], limits: UNKNOWN_LIMITS() };
  }

  /** Hak lengkap sebuah organisasi: produk, fitur, batas. Semuanya dari katalog yang dimuat. */
  function resolve(sub, addons, now) {
    const planKey = effectivePlanKey(sub, now);
    const plan = getPlan(planKey);
    if (!plan || !plan.modules_known) return unknownEntitlements(planKey, addons, now);
    const ad = activeAddons(addons, now);
    const products = new Set(plan.products);
    ad.filter(a => a.kind === 'product' && a.product_key).forEach(a => products.add(a.product_key));
    const extra = kind => ad.filter(a => a.kind === kind).reduce((s, a) => s + (a.qty || 0), 0);
    const lim = (base, add) => (base === null || base === undefined) ? base : base + add;   // null tetap tanpa batas, undefined tetap tidak diketahui
    const L = plan.limits;
    return {
      plan_key: planKey,
      downgraded: !!sub && sub.plan_key !== planKey,
      period_known: periodKnown(sub),
      plan_inactive: !plan.is_active,
      products: [...products],
      features: [...plan.features],
      limits: {
        users: lim(L.users, extra('extra_users')), branches: lim(L.branches, extra('extra_branches')),
        departments: L.departments, organizations: L.organizations, tx_per_month: L.tx_per_month,
        storage_gb: L.storage_gb, storage_mb: L.storage_mb, retention_days: L.retention_days
      }
    };
  }

  const hasProduct = (ent, key) => ent.products.includes(key);
  const hasFeature = (ent, f) => ent.features.includes(f);
  /** Tanpa batas (null) selalu boleh; kuota tidak diketahui (undefined) TIDAK boleh; selain itu used harus di bawah batas. */
  const underLimit = (limit, used) => limit === null || (typeof limit === 'number' && used < limit);

  /**
   * Keadaan sebuah produk untuk organisasi tertentu: locked | planned | available.
   * Hak paket dan status produk dipisah: paket memberi hak, eco.products.status (live/beta/planned) menentukan kesiapan.
   * Katalog belum termuat/gagal: hanya Nota (paket Free) yang terbuka.
   */
  function productState(ent, productKey) {
    if (catalog.status !== 'ready') return productKey === 'nota' ? 'available' : 'locked';
    const p = getProduct(productKey);
    if (!p || !hasProduct(ent, productKey)) return 'locked';
    return (p.status === 'live' || p.status === 'beta') ? 'available' : 'planned';
  }

  /** Paket aktif terendah yang menyertakan produk/fitur — untuk teks upgrade. */
  function minPlanFor({ product, feature }) {
    const p = offeredPlans().find(pl => (product ? pl.products.includes(product) : pl.features.includes(feature)));
    return p ? p.key : null;
  }

  function daysLeft(sub, now) {
    if (!sub || !sub.current_period_end) return null;
    now = now ? new Date(now) : new Date();
    const n = Math.ceil((new Date(sub.current_period_end) - now) / 864e5);
    return Number.isFinite(n) ? n : null;
  }

  return { get PRODUCTS() { return catalog.products; }, get PLANS() { return catalog.plans; },
    ROLES, PERMISSIONS, SEGMENTS, FEATURE_LABELS, GRACE_DAYS, DEMO_CATALOG,
    getPlan, getProduct, getRole, offeredPlans, can, effectivePlanKey, periodKnown, resolve, unknownEntitlements, hasProduct, hasFeature,
    underLimit, limitKind, parseLimit, mapPlanRow, productState, minPlanFor, daysLeft,
    applyCatalog, setCatalogLoading, setCatalogError, resetDemoCatalog, catalogState };
});
