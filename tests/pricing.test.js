const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../portal/src/billing-pricing.js');
const E = require('../packages/entitlements');

test('lima paket dengan harga bulanan sesuai rancangan', () => {
  assert.deepEqual(P.PLANS.map(p => p.key), ['free', 'starter', 'professional', 'business', 'enterprise']);
  assert.deepEqual(P.PLANS.map(p => p.custom ? p.startingAt : p.monthly), [0, 99000, 299000, 799000, 2500000]);
  assert.ok(P.PLANS.find(p => p.key === 'enterprise').custom);
  assert.deepEqual(P.PLANS.filter(p => p.featured).map(p => p.key), ['professional']);
});

test('diskon tahunan 15% benar', () => {
  assert.equal(P.ANNUAL_DISCOUNT_PCT, 15);
  assert.equal(P.annualTotal(99000), 1009800);
  assert.equal(P.annualTotal(299000), 3049800);
  assert.equal(P.annualTotal(799000), 8149800);
  assert.equal(P.annualPerMonth(99000), 84150);
  assert.equal(P.annualPerMonth(299000), 254150);
  assert.equal(P.annualPerMonth(799000), 679150);
  assert.equal(P.annualSaving(299000), 538200);
  [99000, 299000, 799000].forEach(m => assert.equal(P.annualTotal(m), m * 12 * 0.85));
});

test('format Rupiah Indonesia', () => {
  assert.equal(P.rupiah(0), 'Rp0');
  assert.equal(P.rupiah(99000), 'Rp99.000');
  assert.equal(P.rupiah(2500000), 'Rp2.500.000');
  assert.equal(P.rupiah(8149800), 'Rp8.149.800');
});

test('add-on sesuai rancangan', () => {
  assert.deepEqual(P.ADDONS.map(a => a.price), [15000, 75000, 25000]);
});

test('batas, modul, dan fitur konsisten dengan packages/entitlements', () => {
  const lim = { users: 'max_users', branches: 'max_branches', tx: 'max_tx_per_month', storageMb: 'storage_mb' };
  P.PLANS.forEach(p => {
    const e = E.getPlan(p.key); assert.ok(e, p.key);
    Object.entries(lim).forEach(([k, ek]) => assert.equal(p.limits[k], e[ek], p.key + ':' + k));
    assert.deepEqual([...p.modules].sort(), [...e.products].sort(), p.key + ' modul');
    assert.deepEqual([...p.features].sort(), [...e.features].sort(), p.key + ' fitur');
  });
});

test('markup: kartu, tombol nonaktif, label Segera Hadir, tanpa data-act pembelian', () => {
  const html = P.sectionHtml('professional', () => 'live');
  assert.equal((html.match(/<article class="card pr-card/g) || []).length, 5);
  ['Rp99.000', 'Rp299.000', 'Rp799.000', 'Mulai Rp2.500.000', 'Rp1.009.800', 'Rp3.049.800', 'Rp8.149.800', 'Harga khusus', 'Paket Unggulan', 'Rp15.000', 'Rp75.000', 'Rp25.000']
    .forEach(s => assert.ok(html.includes(s), s));
  assert.equal((html.match(/<button/g) || []).length, 5);
  assert.equal((html.match(/<button type="button" class="btn sm block" disabled/g) || []).length, 5);
  assert.ok(!/data-act|<form|href=/.test(html));
  assert.equal((html.match(/Paket saat ini/g) || []).length, 1);
});

test('portal tidak menyentuh berkas terlarang: modul baru tidak memakai jaringan/database', () => {
  const src = fs.readFileSync(path.join(__dirname, '../portal/src/billing-pricing.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|supabase|localStorage|createClient/i.test(src.replace(/\/\*[\s\S]*?\*\//, '')));
});
