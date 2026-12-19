const test = require('node:test'), assert = require('node:assert/strict');
global.self = global; require('../portal/src/purchasing.js');
const PU = global.RadarPurchasing, P = PU._pure;
const E = require('../packages/entitlements/index.js');

test('perhitungan baris dan total', () => {
  assert.deepEqual(P.lineCalc({ quantity: 3, unit_price: 10000, discount_amount: 2000, tax_amount: 1100 }), { gross: 30000, discount: 2000, tax: 1100, total: 29100 });
  const t = P.totalsOf([{ quantity: 2, unit_price: 5000, discount_amount: 0, tax_amount: 0 }, { quantity: 1, unit_price: 1000, discount_amount: 100, tax_amount: 50 }]);
  assert.deepEqual(t, { subtotal: 11000, discount: 100, tax: 50, total: 10950 });
});
test('validasi baris', () => {
  assert.ok(P.validateLines([]));
  assert.ok(P.validateLines([{ product_id: '', quantity: 1, unit_price: 1 }]));
  assert.ok(P.validateLines([{ product_id: 'p', quantity: 0, unit_price: 1 }]));
  assert.ok(P.validateLines([{ product_id: 'p', quantity: 1, unit_price: 10, discount_amount: 11 }]));
  assert.equal(P.validateLines([{ product_id: 'p', quantity: 1, unit_price: 10, discount_amount: 1, tax_amount: 0 }]), '');
});
test('sisa penerimaan parsial hanya menghitung receipt posted', () => {
  const items = [{ id: 'i1', quantity: 10 }, { id: 'i2', quantity: 5 }];
  const receipts = [{ id: 'r1', status: 'posted' }, { id: 'r2', status: 'draft' }];
  const ri = [{ receipt_id: 'r1', purchase_item_id: 'i1', received_quantity: 4 }, { receipt_id: 'r2', purchase_item_id: 'i1', received_quantity: 6 }];
  const r = P.remainingByItem(items, receipts, ri);
  assert.equal(r[0].received, 4); assert.equal(r[0].remaining, 6); assert.equal(r[1].remaining, 5);
});
test('dashboard: draft dan batal tidak dihitung; tanpa data dummy', () => {
  const ps = [
    { status: 'confirmed', purchase_date: '2026-12-02', total_amount: 1000, payment_type: 'cash' },
    { status: 'confirmed', purchase_date: '2026-12-10', total_amount: 2500, payment_type: 'credit' },
    { status: 'draft', purchase_date: '2026-12-11', total_amount: 9999, payment_type: 'cash' },
    { status: 'confirmed', purchase_date: '2026-11-30', total_amount: 700, payment_type: 'cash' }];
  assert.deepEqual(P.dashboardStats(ps, '2026-12'), { total: 3500, count: 2, cash: 1000, credit: 2500 });
  assert.deepEqual(P.dashboardStats([], '2026-12'), { total: 0, count: 0, cash: 0, credit: 0 });
  const s = P.monthSeries(ps, '2026-12', 3); assert.deepEqual(s.map(x => x.key), ['2026-10', '2026-11', '2026-12']); assert.equal(s[2].total, 3500);
});
test('paket: hanya fitur Basic aktif; PR/PO/approval/budget mati', () => {
  assert.equal(PU.tierOf('professional'), 'basic'); assert.equal(PU.tierOf('business'), 'advanced'); assert.equal(PU.tierOf('enterprise'), 'enterprise');
  assert.equal(PU.tierOf('free'), null); assert.equal(PU.tierOf('starter'), null);
  for (const t of ['basic', 'advanced', 'enterprise']) {
    ['direct_purchase', 'supplier_management', 'goods_receipt', 'purchase_reports', 'inventory_integration'].forEach(f => assert.equal(PU.featureOn(t, f), true));
    ['purchase_request', 'purchase_order', 'approval_workflow', 'budget_control', 'multi_level_approval'].forEach(f => assert.equal(PU.featureOn(t, f), false));
  }
  assert.equal(PU.featureOn(null, 'direct_purchase'), false);
});
test('katalog: urutan dan akses paket', () => {
  const keys = E.getCatalog ? null : null;
  const order = E.PRODUCTS.map(p => p.key);
  assert.deepEqual(order, ['purchasing', 'inventory', 'pos', 'nota', 'expense', 'accounting', 'crm', 'hr', 'tax', 'sign', 'erp']);
  assert.equal(E.PRODUCTS.find(p => p.key === 'purchasing').tagline, 'Pengadaan barang, permintaan pembelian, dan pengelolaan supplier.');
  assert.equal(E.PRODUCTS.find(p => p.key === 'purchasing').status, 'live');
  assert.deepEqual(E.PRODUCTS.filter(p => p.status === 'planned').map(p => p.key), ['crm', 'hr', 'erp']);
  const modsOf = k => E.PLANS.find(p => p.key === k).products;
  ['professional', 'business', 'enterprise'].forEach(k => assert.ok(modsOf(k).includes('purchasing'), k));
  ['free', 'starter'].forEach(k => assert.ok(!modsOf(k).includes('purchasing'), k));
});

/* ---- klien Supabase palsu: memeriksa query, RPC, dan tidak adanya tulis stok ---- */
function fakeSb(db) {
  const calls = [];
  const mk = table => {
    const q = { table, filters: {}, op: 'select', payload: null };
    const run = () => { calls.push(q); const e = db.fail && db.fail(q); if (e) return { data: null, error: e };
      if (q.op === 'select') return { data: (db[table] || []).filter(r => Object.entries(q.filters).every(([k, v]) => r[k] === v)).slice(q.from || 0, (q.to || 999) + 1), error: null };
      if (q.op === 'insert') { const rows = [].concat(q.payload).map((r, i) => Object.assign({ id: table + '-' + (db[table] || []).length + '-' + i }, r)); (db[table] = db[table] || []).push(...rows); return { data: q.single ? rows[0] : rows, error: null }; }
      return { data: null, error: null }; };
    const api = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (res, rej) => Promise.resolve(run()).then(res, rej);
      if (k === 'eq') return (c, v) => { q.filters[c] = v; return api; };
      if (k === 'range') return (a, b) => { q.from = a; q.to = b; return api; };
      if (['insert', 'update', 'delete'].includes(k)) return p => { q.op = k; q.payload = p; return api; };
      if (k === 'single' || k === 'maybeSingle') return () => { q.single = true; return api; };
      return () => api; } });
    return api;
  };
  return { calls, auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    schema: s => { assert.equal(s, 'eco'); return { from: mk, rpc: async (fn, args) => { calls.push({ rpc: fn, args }); return { data: null, error: null }; } }; } };
}
function fakeHost() {
  const h = { innerHTML: '', L: {}, addEventListener(t, f) { this.L[t] = f; }, removeEventListener() {}, contains: () => true, querySelector: () => null, replaceChildren() {} };
  return h;
}
const click = (host, dataset) => host.L.click({ target: { closest: () => ({ dataset }) } });
const tick = () => new Promise(r => setTimeout(r, 20));

test('mount: semua baca terfilter org_id; konfirmasi dan posting lewat RPC dengan argumen tepat; tanpa tulis stok', async () => {
  const db = { purchasing_purchases: [{ id: 'P1', org_id: 'o1', status: 'draft', purchase_number: 'PUR-1' }, { id: 'X', org_id: 'other' }], purchasing_receipts: [{ id: 'R1', org_id: 'o1', status: 'draft', purchase_id: 'P1' }] };
  const sb = fakeSb(db), host = fakeHost();
  PU.mount({ root: host, supabase: sb, orgId: 'o1', planKey: 'professional', canWrite: true, toast() {} });
  await tick();
  const reads = sb.calls.filter(c => c.table && c.op === 'select');
  assert.ok(reads.length >= 7); reads.forEach(c => assert.equal(c.filters.org_id, 'o1'));
  assert.ok(!host.innerHTML.includes('PUR-X'));
  click(host, { pu: 'confirm', id: 'P1' }); await tick();
  click(host, { pu: 'post', id: 'R1' }); await tick();
  const rpcs = sb.calls.filter(c => c.rpc);
  assert.deepEqual(rpcs, [{ rpc: 'purchasing_confirm_purchase', args: { p_purchase_id: 'P1' } }, { rpc: 'purchasing_post_receipt', args: { p_receipt_id: 'R1' } }]);
  const writes = sb.calls.filter(c => c.table && c.op !== 'select');
  assert.equal(writes.filter(w => /^inventory_/.test(w.table)).length, 0, 'frontend tidak boleh menulis inventory');
});
test('read-only: tanpa canWrite tombol tulis tidak berjalan', async () => {
  const sb = fakeSb({}), host = fakeHost();
  PU.mount({ root: host, supabase: sb, orgId: 'o1', canWrite: false, toast() {} }); await tick();
  click(host, { pu: 'confirm', id: 'P1' }); await tick();
  assert.equal(sb.calls.filter(c => c.rpc).length, 0);
});
test('galat server ditampilkan, tidak menimpa keadaan', async () => {
  const sb = fakeSb({ fail: q => q.table === 'purchasing_purchases' ? { message: 'permission denied for table', code: '42501' } : null }), host = fakeHost();
  PU.mount({ root: host, supabase: sb, orgId: 'o1', canWrite: true, toast() {} }); await tick();
  assert.match(host.innerHTML, /Server menolak akses/);
});

test('alur draft -> penerimaan parsial: item tersimpan, idempotency_key dikirim, stok tidak disentuh', async () => {
  const db = {
    expense_vendors: [{ id: 'v1', org_id: 'o1', name: 'CV Maju', is_active: true }],
    inventory_warehouses: [{ id: 'w1', org_id: 'o1', name: 'Utama', code: 'UTM', active: true }],
    inventory_products: [{ id: 'pr1', org_id: 'o1', sku: 'A1', name: 'Beras', unit: 'karung', unit_cost: 60000, active: true }]
  };
  const sb = fakeSb(db), host = fakeHost();
  PU.mount({ root: host, supabase: sb, orgId: 'o1', planKey: 'professional', canWrite: true, toast() {} }); await tick();
  click(host, { pu: 'new' });
  const set = (ds, value, type = 'change') => host.L.change({ type, target: { dataset: ds, value, tagName: 'INPUT' } });
  set({ pv: 'vendor_id' }, 'v1'); set({ pv: 'warehouse_id' }, 'w1');
  set({ pl: 'product_id', i: '0' }, 'pr1');
  set({ pl: 'quantity', i: '0' }, '10', 'input'); set({ pl: 'unit_price', i: '0' }, '61000', 'input'); set({ pl: 'discount_amount', i: '0' }, '1000', 'input'); set({ pl: 'tax_amount', i: '0' }, '500', 'input');
  host.L.submit({ preventDefault() {}, target: { closest: () => ({ dataset: { pform: 'purchase' } }) } }); await tick();
  const head = db.purchasing_purchases[0], line = db.purchasing_purchase_items[0];
  assert.equal(head.status, 'draft'); assert.equal(head.org_id, 'o1'); assert.match(head.purchase_number, /^PUR-/);
  assert.equal(head.subtotal, 610000); assert.equal(head.total_amount, 609500); assert.equal(head.created_by, 'u1');
  assert.deepEqual([line.product_name, line.sku, line.quantity, line.line_total], ['Beras', 'A1', 10, 609500]);
  // simulasi pembelian sudah confirmed oleh RPC, lalu penerimaan parsial 4 dari 10
  head.status = 'confirmed'; click(host, { pu: 'reload' }); await tick();
  click(host, { pu: 'new-receipt', id: head.id });
  host.L.change({ type: 'input', target: { dataset: { pri: '0' }, value: '4' } });
  host.L.submit({ preventDefault() {}, target: { closest: () => ({ dataset: { pform: 'receipt' } }) } }); await tick();
  const rec = db.purchasing_receipts[0], ri = db.purchasing_receipt_items[0];
  assert.equal(rec.status, 'draft'); assert.ok(rec.idempotency_key && rec.idempotency_key.length > 8); assert.equal(rec.warehouse_id, 'w1');
  assert.deepEqual([ri.received_quantity, ri.unit_cost, ri.purchase_item_id], [4, 61000, line.id]);
  assert.equal(sb.calls.filter(c => c.table && c.op !== 'select' && /^inventory_/.test(c.table)).length, 0);
  assert.equal(sb.calls.filter(c => c.rpc === 'purchasing_post_receipt').length, 0, 'stok hanya lewat posting eksplisit');
});

test('entitlement per paket memakai bentuk katalog produksi (modul purchasing dari eco.plans)', () => {
  const fx = JSON.parse(JSON.stringify(require('./fixtures-prod-catalog.js')));
  const NOW = new Date('2026-12-19T00:00:00Z');
  const sub = k => ({ plan_key: k, status: 'active', current_period_end: '2027-01-19T00:00:00Z' });
  const stateOf = k => E.productState(E.resolve(sub(k), [], NOW), 'purchasing');
  // Sebelum migration katalog dijalankan: tidak ada di paket mana pun -> terkunci (benar, bukan terbuka diam-diam)
  fx.products.push({ key: 'purchasing', name: 'Radar Purchasing', status: 'live', sort_order: 0, tagline: 'x' });
  E.applyCatalog(fx, 'db');
  ['free', 'starter', 'professional', 'business', 'enterprise'].forEach(k => assert.equal(stateOf(k), 'locked', 'pra-migration ' + k));
  // Sesudah migration: modul ditambahkan hanya ke Professional, Business, Enterprise
  fx.plans.forEach(p => { if (['professional', 'business', 'enterprise'].includes(p.key)) p.features.modules = p.features.modules.concat('purchasing'); });
  E.applyCatalog(fx, 'db');
  ['professional', 'business', 'enterprise'].forEach(k => assert.equal(stateOf(k), 'available', k));
  ['free', 'starter'].forEach(k => assert.equal(stateOf(k), 'locked', k));
  // Produk lain tidak berubah
  assert.equal(E.productState(E.resolve(sub('starter'), [], NOW), 'expense'), 'available');
  assert.equal(E.productState(E.resolve(sub('professional'), [], NOW), 'crm'), 'planned');
  E.resetDemoCatalog();
});
