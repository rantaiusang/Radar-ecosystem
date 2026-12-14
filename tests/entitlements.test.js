const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const E = require('../packages/entitlements');
const NOW = new Date('2026-12-14T00:00:00Z');
const d = n => new Date(NOW.getTime() + n * 864e5).toISOString();

// Skenario sama dengan supabase/tests/10_eco_tests.sql bagian 8 (paritas UI <-> database).
test('effectivePlanKey: paritas dengan eco.effective_plan', () => {
  const k = (status, end, plan = 'professional') => E.effectivePlanKey({ plan_key: plan, status, current_period_end: end }, NOW);
  assert.equal(k('active', d(3)), 'professional');
  assert.equal(k('active', d(-0.05)), 'free');
  assert.equal(k('active', null), 'professional');
  assert.equal(k('past_due', d(-3)), 'professional');
  assert.equal(k('past_due', d(-8)), 'free');
  assert.equal(k('past_due', null), 'free');
  assert.equal(k('canceled', d(5)), 'free');
  assert.equal(k('expired', d(5)), 'free');
  assert.equal(k('trialing', d(5), 'business'), 'business');
  assert.equal(E.effectivePlanKey(null, NOW), 'free');
});

test('resolve: produk, batas, add-on', () => {
  const sub = { plan_key: 'starter', status: 'active', current_period_end: d(20) };
  let r = E.resolve(sub, [], NOW);
  assert.deepEqual(r.products.sort(), ['expense', 'nota']);
  assert.equal(r.limits.users, 3);
  r = E.resolve(sub, [{ kind: 'extra_users', qty: 1 }, { kind: 'product', product_key: 'crm' }, { kind: 'product', product_key: 'hr', ends_at: d(-1) }], NOW);
  assert.equal(r.limits.users, 4);
  assert.ok(E.hasProduct(r, 'crm')); assert.ok(!E.hasProduct(r, 'hr')); assert.ok(!E.hasProduct(r, 'erp'));
  const ent = E.resolve({ plan_key: 'enterprise', status: 'active', current_period_end: d(9) }, [], NOW);
  assert.equal(ent.limits.users, null); assert.ok(E.underLimit(ent.limits.users, 1e9));
  const down = E.resolve({ plan_key: 'professional', status: 'canceled', current_period_end: d(9) }, [], NOW);
  assert.ok(down.downgraded); assert.equal(down.plan_key, 'free');
});

test('batas: underLimit tepat di ambang', () => {
  assert.ok(E.underLimit(3, 2)); assert.ok(!E.underLimit(3, 3)); assert.ok(!E.underLimit(1, 1));
});

test('productState: locked / planned / available', () => {
  const free = E.resolve(null, [], NOW), pro = E.resolve({ plan_key: 'professional', status: 'active', current_period_end: d(5) }, [], NOW);
  assert.equal(E.productState(free, 'nota'), 'available');
  assert.equal(E.productState(free, 'accounting'), 'locked');
  assert.equal(E.productState(pro, 'accounting'), 'planned');
  assert.equal(E.productState(pro, 'erp'), 'locked');
  assert.equal(E.productState(pro, 'tidak-ada'), 'locked');
});

test('role: permission sesuai aturan', () => {
  assert.ok(E.ROLES.find(r => r.key === 'owner').perms.length === E.PERMISSIONS.length);
  assert.ok(E.can('owner', 'billing.manage'));
  assert.ok(!E.can('org_admin', 'billing.manage'));
  assert.ok(E.can('sales', 'nota.write') && !E.can('sales', 'members.manage'));
  assert.ok(E.can('auditor', 'audit.read') && !E.can('auditor', 'nota.write'));
  assert.ok(!E.can('tidak-ada', 'org.read'));
  E.ROLES.forEach(r => { assert.ok(r.perms.includes('org.read')); r.perms.forEach(p => assert.ok(E.PERMISSIONS.some(x => x.key === p), p)); });
});

test('integritas katalog: paket hanya berisi produk yang ada, paket naik monoton', () => {
  E.PLANS.forEach(p => p.products.forEach(k => assert.ok(E.getProduct(k), `${p.key}:${k}`)));
  for (let i = 1; i < E.PLANS.length; i++) {
    const a = E.PLANS[i - 1], b = E.PLANS[i];
    a.products.forEach(k => assert.ok(b.products.includes(k), `${b.key} harus memuat ${k}`));
    a.features.forEach(f => assert.ok(b.features.includes(f), `${b.key} harus memuat fitur ${f}`));
    ['max_users', 'max_branches', 'max_tx_per_month', 'storage_mb'].forEach(f => assert.ok(b[f] === null || (a[f] !== null && b[f] >= a[f]), f));
  }
  assert.equal(E.minPlanFor({ product: 'erp' }), 'enterprise');
  assert.equal(E.minPlanFor({ feature: 'multi_branch' }), 'professional');
});

test('seed SQL sinkron dengan packages/entitlements', () => {
  execFileSync('node', ['tools/gen-seed.js', '--check'], { cwd: __dirname + '/..' });
});
