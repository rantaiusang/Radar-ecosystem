const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../packages/entitlements');
const PROD = JSON.parse(JSON.stringify(require('./fixtures-prod-catalog')));
const NOW = new Date('2026-12-14T00:00:00Z');
const d = n => new Date(NOW.getTime() + n * 864e5).toISOString();
const sub = (plan, status, end, extra) => Object.assign({ plan_key: plan, status, current_period_end: end }, extra);
const useProd = () => E.applyCatalog(JSON.parse(JSON.stringify(PROD)), 'db');
test.beforeEach(() => useProd());
test.after(() => E.resetDemoCatalog());

/* ---------- pemetaan katalog database ---------- */
test('katalog produksi dipetakan: harga, trial, status aktif, kontrak khusus', () => {
  const p = k => E.getPlan(k);
  assert.deepEqual(E.PLANS.map(x => x.key).sort(), ['business', 'enterprise', 'free', 'premium', 'professional', 'starter']);
  assert.equal(p('free').price_monthly, 0);
  assert.equal(p('starter').price_monthly, 99000, 'numeric berbentuk string tetap terbaca');
  assert.equal(p('starter').price_yearly, 1009800);
  assert.equal(p('professional').price_yearly, 3049800);
  assert.equal(p('business').price_yearly, 8149800);
  assert.equal(p('starter').trial_days, 7);
  assert.equal(p('professional').trial_days, 0);
  assert.ok(p('enterprise').custom_contract && !p('business').custom_contract);
  assert.equal(p('enterprise').price_monthly, 0, 'Rp0 di database, tetapi ditandai kontrak khusus');
  assert.equal(p('premium').is_active, false);
});

test('kuota: seluruh batas terbaca, -1 = tanpa batas, GB -> MB benar', () => {
  assert.deepEqual(E.getPlan('professional').limits, { users: 10, branches: 2, departments: 10, organizations: 3, tx_per_month: 5000, storage_gb: 20, retention_days: 1095, storage_mb: 20480 });
  const b = E.getPlan('business').limits;
  assert.equal(b.departments, null, 'max_departments = -1 -> tanpa batas');
  assert.equal(b.users, 50); assert.equal(b.storage_gb, 100); assert.equal(b.storage_mb, 102400); assert.equal(b.retention_days, 1825);
  const e = E.getPlan('enterprise').limits;
  Object.keys(e).forEach(k => assert.equal(e[k], null, 'enterprise ' + k));
  assert.equal(E.getPlan('free').limits.storage_mb, 1024);
});

test('kuota: 0 = tidak mendapat kuota; null/hilang/tak valid = TIDAK DIKETAHUI, bukan tanpa batas', () => {
  assert.equal(E.parseLimit(0), 0);
  assert.equal(E.parseLimit(-1), null);
  assert.equal(E.parseLimit('5'), 5);
  [null, undefined, '', 'abc', NaN, Infinity, -2, true, {}, []].forEach(v => assert.equal(E.parseLimit(v), undefined, String(JSON.stringify(v))));
  assert.equal(E.limitKind(undefined), 'unknown'); assert.equal(E.limitKind(null), 'unlimited'); assert.equal(E.limitKind(0), 'limited');
  // dalam paket: field hilang atau null -> unknown; 0 -> 0
  const row = { key: 'x', name: 'X', price_monthly: 1, trial_days: 0, is_active: true, features: { max_users: 0, max_branches: null, modules: ['nota'] } };
  const m = E.mapPlanRow(row);
  assert.equal(m.limits.users, 0); assert.equal(m.limits.branches, undefined); assert.equal(m.limits.departments, undefined);
  assert.equal(m.limits.storage_mb, undefined, 'unknown tidak dikonversi');
  // underLimit: 0 menolak, unknown menolak, null menerima
  assert.ok(!E.underLimit(0, 0)); assert.ok(!E.underLimit(undefined, 0)); assert.ok(E.underLimit(null, 1e9)); assert.ok(E.underLimit(3, 2)); assert.ok(!E.underLimit(3, 3));
});

test('kuota tidak diketahui tetap tidak diketahui setelah resolve dan add-on', () => {
  E.applyCatalog({ plans: [{ key: 'free', name: 'Free', price_monthly: 0, trial_days: 0, is_active: true, features: { max_users: 2, modules: ['nota'] } }], products: PROD.products }, 'db');
  const r = E.resolve(sub('free', 'active', null), [{ kind: 'extra_users', qty: 2 }, { kind: 'extra_branches', qty: 1 }], NOW);
  assert.equal(r.limits.users, 4, 'batas + add-on');
  assert.equal(r.limits.branches, undefined, 'tidak diketahui + add-on tetap tidak diketahui');
  assert.equal(r.limits.departments, undefined);
});

test('features.modules: array, objek boolean, dan modul yang sebenarnya fitur (api, approval)', () => {
  const m = E.mapPlanRow({ key: 'a', name: 'A', price_monthly: 1, trial_days: 0, is_active: true, features: { modules: { nota: true, erp: false, hr: true, approval: true, api: true } } });
  assert.deepEqual(m.products.sort(), ['hr', 'nota']); assert.deepEqual(m.features.sort(), ['api', 'approval_workflow']);
  assert.ok(m.modules_known);
  const s = E.mapPlanRow({ key: 'a', name: 'A', price_monthly: 1, trial_days: 0, is_active: true, features: JSON.stringify({ modules: ['Nota', ' CRM '], limits: { max_users: 4 } }) });
  assert.deepEqual(s.products, ['nota', 'crm'], 'features berbentuk string JSON, nama dinormalkan'); assert.equal(s.limits.users, 4, 'batas di features.limits');
  const bad = E.mapPlanRow({ key: 'a', name: 'A', price_monthly: 1, trial_days: 0, is_active: true, features: { max_users: 3 } });
  assert.equal(bad.modules_known, false, 'modules hilang = tidak diketahui, tidak dikarang');
  const r = E.resolve(sub('a', 'active', null), [], NOW);   // 'a' tidak ada di katalog -> unknown
  assert.ok(r.unknown);
});

test('modul mengikuti features.modules; fitur turunan; ERP hanya Enterprise', () => {
  const prod = (plan) => E.resolve(sub(plan, 'active', d(30)), [], NOW).products.sort();
  assert.deepEqual(prod('free'), ['nota']);
  assert.deepEqual(prod('starter'), ['expense', 'nota']);
  assert.deepEqual(prod('professional'), ['accounting', 'crm', 'expense', 'inventory', 'nota', 'pos', 'tax']);
  assert.deepEqual(prod('business'), ['accounting', 'crm', 'expense', 'hr', 'inventory', 'nota', 'pos', 'sign', 'tax']);
  assert.ok(!prod('business').includes('erp'));
  assert.deepEqual(prod('enterprise'), ['accounting', 'crm', 'erp', 'expense', 'hr', 'inventory', 'nota', 'pos', 'sign', 'tax']);
  const f = plan => E.resolve(sub(plan, 'active', d(30)), [], NOW).features.sort();
  assert.deepEqual(f('free'), []); assert.deepEqual(f('starter'), []);
  assert.deepEqual(f('professional'), ['multi_branch']);
  assert.deepEqual(f('business'), ['api', 'approval_workflow', 'multi_branch']);
});

/* ---------- produk, status, Sign ---------- */
test('status produk dari eco.products dipisah dari hak paket: live/beta/planned', () => {
  const st = k => E.getProduct(k).status;
  assert.equal(st('nota'), 'live'); assert.equal(st('accounting'), 'beta'); assert.equal(st('sign'), 'beta'); assert.equal(st('crm'), 'planned'); assert.equal(st('erp'), 'planned');
  const pro = E.resolve(sub('professional', 'active', d(30)), [], NOW);
  assert.equal(E.productState(pro, 'nota'), 'available');
  assert.equal(E.productState(pro, 'accounting'), 'available', 'beta + ada di paket');
  assert.equal(E.productState(pro, 'crm'), 'planned', 'paket mengizinkan tetapi produk planned: belum siap');
  assert.equal(E.productState(pro, 'erp'), 'locked');
  assert.equal(E.productState(pro, 'tidak-ada'), 'locked');
  E.applyCatalog({ plans: PROD.plans, products: PROD.products.map(p => p.key === 'accounting' ? Object.assign({}, p, { status: 'ngawur' }) : p) }, 'db');
  assert.equal(E.productState(E.resolve(sub('professional', 'active', d(30)), [], NOW), 'accounting'), 'planned', 'status tak dikenal = belum siap');
});

test('Sign: beta, hanya paket yang memberi hak (Business, Enterprise)', () => {
  assert.equal(E.getProduct('sign').status, 'beta');
  const s = plan => E.productState(E.resolve(sub(plan, 'active', d(30)), [], NOW), 'sign');
  assert.equal(s('free'), 'locked'); assert.equal(s('starter'), 'locked'); assert.equal(s('professional'), 'locked');
  assert.equal(s('business'), 'available'); assert.equal(s('enterprise'), 'available');
  assert.equal(E.productState(E.resolve(sub('business', 'canceled', d(30)), [], NOW), 'sign'), 'locked', 'langganan tidak aktif -> Free');
  assert.equal(E.productState(E.unknownEntitlements('business'), 'sign'), 'locked');
});

test('katalog demo: Sign juga beta (bukan planned)', () => {
  E.resetDemoCatalog();
  assert.equal(E.catalogState().source, 'demo');
  assert.equal(E.getProduct('sign').status, 'beta');
});

/* ---------- paket aktif / nonaktif / Premium ---------- */
test('hanya paket aktif ditawarkan; Premium nonaktif tidak pernah muncul', () => {
  assert.deepEqual(E.offeredPlans().map(p => p.key), ['free', 'starter', 'professional', 'business', 'enterprise']);
  assert.ok(!E.offeredPlans().some(p => p.key === 'premium'));
  ['nota', 'expense', 'hr', 'erp'].forEach(k => assert.notEqual(E.minPlanFor({ product: k }), 'premium'));
  assert.equal(E.minPlanFor({ product: 'erp' }), 'enterprise');
  assert.equal(E.minPlanFor({ feature: 'multi_branch' }), 'professional');
  assert.equal(E.minPlanFor({ feature: 'sso' }), null, 'tidak ada paket aktif dengan fitur ini di katalog: null, bukan tebakan');
  // is_active hilang/null = nonaktif (tidak ditawarkan)
  E.applyCatalog({ plans: PROD.plans.map(p => p.key === 'starter' ? Object.assign({}, p, { is_active: null }) : p), products: PROD.products }, 'db');
  assert.ok(!E.offeredPlans().some(p => p.key === 'starter'));
});

test('langganan pada paket nonaktif tidak diaktifkan ulang; ditandai plan_inactive', () => {
  const r = E.resolve(sub('premium', 'active', d(30)), [], NOW);
  assert.equal(r.plan_inactive, true); assert.deepEqual(r.products, ['nota']);
});

test('katalog gagal/kosong: tanpa fallback demo, tidak ada akses berbayar', () => {
  assert.throws(() => E.applyCatalog({ plans: [], products: PROD.products }), /catalog_plans_empty/);
  assert.throws(() => E.applyCatalog({ plans: PROD.plans, products: [] }), /catalog_products_empty/);
  assert.throws(() => E.applyCatalog(null), /catalog_plans_empty/);
  assert.equal(E.catalogState().status, 'ready', 'katalog sebelumnya tidak rusak oleh input tidak valid');
  E.setCatalogError(new Error('jaringan putus'));
  assert.deepEqual(E.catalogState(), { status: 'error', source: 'db', error: 'jaringan putus' });
  assert.deepEqual(E.PLANS, []); assert.deepEqual(E.PRODUCTS, []); assert.deepEqual(E.offeredPlans(), []);
  const r = E.resolve(sub('business', 'active', d(30)), [], NOW);
  assert.ok(r.unknown, 'paket tidak terbaca, bukan Free'); assert.deepEqual(r.products, ['nota']);
  assert.deepEqual(Object.values(r.limits), Array(8).fill(undefined), 'kuota semuanya tidak diketahui, bukan tanpa batas');
  ['accounting', 'sign', 'hr', 'erp'].forEach(k => assert.equal(E.productState(r, k), 'locked', k));
  assert.equal(E.productState(r, 'nota'), 'available');
  E.setCatalogLoading();
  assert.equal(E.catalogState().status, 'loading'); assert.deepEqual(E.PLANS, []);
  assert.equal(E.productState(E.resolve(sub('business', 'active', d(30)), [], NOW), 'sign'), 'locked');
});

/* ---------- status langganan, trial, grace ---------- */
test('effectivePlanKey: active, trialing, expired, canceled, downgrade', () => {
  const k = (status, end, plan = 'professional', extra) => E.effectivePlanKey(sub(plan, status, end, extra), NOW);
  assert.equal(k('active', d(3)), 'professional');
  assert.equal(k('active', d(-0.05)), 'free');
  assert.equal(k('active', null), 'professional');
  assert.equal(k('trialing', d(5), 'starter'), 'starter');
  assert.equal(k('trialing', d(-1), 'starter'), 'free', 'trial lewat tanggal = Free');
  assert.equal(k('canceled', d(5)), 'free'); assert.equal(k('expired', d(5)), 'free');
  assert.equal(k('active', 'bukan-tanggal'), 'free', 'tanggal rusak: akses tidak dibuka');
  assert.equal(E.effectivePlanKey(null, NOW), 'free');
  const down = E.resolve(sub('professional', 'canceled', d(9)), [], NOW);
  assert.ok(down.downgraded); assert.equal(down.plan_key, 'free');
});

test('trial dengan current_period_end kosong: tidak dianggap tanpa batas, tidak memakai trial_days', () => {
  const t = E.resolve(sub('starter', 'trialing', null), [], NOW);
  assert.equal(t.plan_key, 'starter', 'status backend dihormati');
  assert.equal(t.period_known, false, 'masa berlaku TIDAK diketahui');
  assert.equal(E.daysLeft(sub('starter', 'trialing', null), NOW), null, 'trial_days (7) tidak dipakai untuk menebak tanggal akhir');
  assert.equal(E.resolve(sub('starter', 'trialing', d(5)), [], NOW).period_known, true);
  assert.equal(E.resolve(sub('starter', 'trialing', 'rusak'), [], NOW).plan_key, 'free');
  assert.equal(E.daysLeft(sub('starter', 'trialing', 'rusak'), NOW), null);
  assert.equal(E.resolve(sub('professional', 'active', null), [], NOW).period_known, true, 'active tanpa tanggal tetap sah');
});

test('past_due: grace_period_end dipakai bila ada; tanpa itu 7 hari dari current_period_end; tanpa keduanya Free', () => {
  const k = (end, grace) => E.effectivePlanKey(sub('professional', 'past_due', end, grace === undefined ? {} : { grace_period_end: grace }), NOW);
  assert.equal(k(d(-3), undefined), 'professional', '3 hari lewat, masih dalam 7 hari');
  assert.equal(k(d(-8), undefined), 'free');
  assert.equal(k(null, undefined), 'free');
  assert.equal(k(d(-30), d(2)), 'professional', 'grace_period_end di masa depan menang atas aturan 7 hari');
  assert.equal(k(d(-1), d(-0.1)), 'free', 'grace_period_end sudah lewat');
  assert.equal(k(null, d(4)), 'professional', 'hanya grace_period_end');
  assert.equal(k(d(-1), 'rusak'), 'free', 'grace rusak: tidak membuka akses');
  assert.equal(E.resolve(sub('professional', 'past_due', null), [], NOW).period_known, false);
  assert.equal(E.resolve(sub('professional', 'past_due', null, { grace_period_end: d(4) }), [], NOW).period_known, true);
});

test('resolve: produk add-on, batas add-on, add-on kedaluwarsa', () => {
  const s = sub('starter', 'active', d(20));
  let r = E.resolve(s, [], NOW);
  assert.equal(r.limits.users, 3);
  r = E.resolve(s, [{ kind: 'extra_users', qty: 1 }, { kind: 'product', product_key: 'crm' }, { kind: 'product', product_key: 'hr', ends_at: d(-1) }], NOW);
  assert.equal(r.limits.users, 4);
  assert.ok(E.hasProduct(r, 'crm')); assert.ok(!E.hasProduct(r, 'hr')); assert.ok(!E.hasProduct(r, 'erp'));
  const ent = E.resolve(sub('enterprise', 'active', d(9)), [{ kind: 'extra_users', qty: 5 }], NOW);
  assert.equal(ent.limits.users, null); assert.ok(E.underLimit(ent.limits.users, 1e9));
});

test('role: permission sesuai aturan', () => {
  assert.ok(E.ROLES.find(r => r.key === 'owner').perms.length === E.PERMISSIONS.length);
  assert.ok(E.can('owner', 'billing.manage')); assert.ok(!E.can('org_admin', 'billing.manage'));
  assert.ok(E.can('sales', 'nota.write') && !E.can('sales', 'members.manage'));
  assert.ok(E.can('auditor', 'audit.read') && !E.can('auditor', 'nota.write'));
  assert.ok(!E.can('tidak-ada', 'org.read'));
  E.ROLES.forEach(r => { assert.ok(r.perms.includes('org.read')); r.perms.forEach(p => assert.ok(E.PERMISSIONS.some(x => x.key === p), p)); });
});
