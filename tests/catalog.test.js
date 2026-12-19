// Pemuatan katalog paket: adapter Supabase (klien PALSU, bukan bukti terhadap Supabase sungguhan) dan adapter mock.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = globalThis; globalThis.self = globalThis;
const E = require('../packages/entitlements');
globalThis.RadarEnt = E;
require('../portal/src/adapter-supabase.js');
require('../portal/src/adapter-mock.js');
const PROD = require('./fixtures-prod-catalog');
const copy = x => JSON.parse(JSON.stringify(x));
test.after(() => E.resetDemoCatalog());

function fakeSb({ plans = copy(PROD.plans), products = copy(PROD.products), plansErr = null, productsErr = null, schemaMissing = false } = {}) {
  const log = [];
  const tbl = t => {
    const api = {
      select: cols => { log.push([t, cols]); return api; },
      limit: async () => schemaMissing ? { data: null, error: { code: 'PGRST106', message: 'The schema must be one of the following: public' } } : { data: [], error: null },
      then: res => res(t === 'plans' ? { data: plansErr ? null : plans, error: plansErr } : { data: productsErr ? null : products, error: productsErr })
    };
    return api;
  };
  return { log, auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) }, from: () => tbl('x'), schema: () => ({ from: tbl, rpc: async () => ({ data: null, error: null }) }) };
}
const adapter = o => window.RadarSupabaseAdapter(fakeSb(o), {});

test('Supabase: membaca eco.plans (key,name,price_monthly,trial_days,features,is_active) dan eco.products', async () => {
  const sb = fakeSb();
  const raw = await window.RadarSupabaseAdapter(sb, {}).loadCatalog();
  const plansSel = sb.log.find(l => l[0] === 'plans' && l[1] !== 'key');
  assert.deepEqual(plansSel[1].split(',').map(s => s.trim()), ['key', 'name', 'price_monthly', 'trial_days', 'features', 'is_active']);
  assert.ok(sb.log.some(l => l[0] === 'products'));
  E.applyCatalog(raw, 'db');
  assert.equal(E.catalogState().source, 'db');
  assert.equal(E.getPlan('business').price_yearly, 8149800);
  assert.equal(E.getProduct('sign').status, 'beta');
});

test('Supabase: schema eco tidak ada / galat query / data kosong = galat, TANPA fallback ke data demo', async () => {
  await assert.rejects(() => adapter({ schemaMissing: true }).loadCatalog(), /catalog_unavailable/);
  await assert.rejects(() => adapter({ plansErr: { code: '42501', message: 'permission denied for table plans' } }).loadCatalog(), /forbidden/);
  await assert.rejects(() => adapter({ productsErr: { code: 'XX000', message: 'boom' } }).loadCatalog(), /boom/);
  await assert.rejects(() => adapter({ plans: [] }).loadCatalog(), /catalog_plans_empty/);
  await assert.rejects(() => adapter({ products: [] }).loadCatalog(), /catalog_products_empty/);
});

test('alur kegagalan seperti app.js: galat -> setCatalogError -> tidak ada katalog, tidak ada paket berbayar', async () => {
  E.applyCatalog(copy(PROD), 'db');
  E.setCatalogLoading();
  try { E.applyCatalog(await adapter({ plansErr: { message: 'jaringan' } }).loadCatalog(), 'db'); assert.fail('harus gagal'); }
  catch (e) { E.setCatalogError(e); }
  assert.equal(E.catalogState().status, 'error');
  assert.deepEqual(E.PLANS, [], 'tidak jatuh ke harga/katalog demo');
  assert.ok(E.resolve({ plan_key: 'business', status: 'active', current_period_end: null }, [], new Date()).unknown);
});

test('mode mock tetap berfungsi: katalog demo berbentuk baris database dan dipetakan sama', async () => {
  const D = window.RadarData;
  assert.equal(D.mode, 'mock');
  const raw = await D.loadCatalog();
  E.applyCatalog(raw, 'demo');
  assert.equal(E.catalogState().source, 'demo');
  assert.deepEqual(E.offeredPlans().map(p => p.key), ['free', 'starter', 'professional', 'business', 'enterprise']);
  assert.equal(E.getProduct('sign').status, 'beta');
  const orgs = await D.listOrgs();
  assert.ok(orgs.length > 0);
  const o = await D.getOrg(orgs[0].id);
  const ent = E.resolve(o.sub, o.addons);
  assert.ok(!ent.unknown && ent.products.includes('nota'));
  await assert.rejects(() => D.simulatePlanChange('o_group', 'premium'), /invalid_plan/, 'paket nonaktif tidak bisa dipilih');
  await assert.rejects(() => D.simulatePlanChange('o_group', 'tidak-ada'), /invalid_plan/);
});
