// Menguji aturan tampilan Sign di portal/src/app.js dengan MENGEKSTRAK kode aslinya (productState) dan menjalankannya
// dengan entitlement nyata dari packages/entitlements. Ini hanya tampilan; penegakan ada di database
// (supabase/tests/sign_master). Bukan uji browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const E = require('../packages/entitlements');
const PROD = JSON.parse(JSON.stringify(require('./fixtures-prod-catalog')));
const NOW = new Date();
const d = n => new Date(NOW.getTime() + n * 864e5).toISOString();
const sub = (plan, status, end) => ({ plan_key: plan, status, current_period_end: end });

const src = fs.readFileSync(require('node:path').join(__dirname, '../portal/src/app.js'), 'utf8');
const start = src.indexOf('const MEMBER_ONLY_EXCEPTION');
const end = src.indexOf('};', src.indexOf('const productState', start)) + 2;
assert.ok(start > 0 && end > start, 'blok productState tidak ditemukan di app.js');
const block = src.slice(start, end);
assert.ok(!/ENTITLEMENT_ONLY/.test(src), 'ENTITLEMENT_ONLY tidak boleh tersisa');

function stateFor({ master, member, plan, status = 'active', productStatus, key = 'sign' }) {
  E.applyCatalog({ plans: PROD.plans, products: PROD.products.map(p => p.key === 'sign' && productStatus ? Object.assign({}, p, { status: productStatus }) : p) }, 'db');
  const st = { user: { isMasterAdmin: !!master }, org: { is_member: member }, ent: E.resolve(sub(plan, status, d(10)), [], NOW) };
  const isMasterAdmin = () => !!(st.user && st.user.isMasterAdmin);
  return new Function('E', 'st', 'isMasterAdmin', block + '; return productState;')(E, st, isMasterAdmin)(key);
}
test.after(() => E.resetDemoCatalog());

test('Master Admin + anggota aktif + Starter + sign beta: available', () => assert.equal(stateFor({ master: true, member: true, plan: 'starter', status: 'trialing' }), 'available'));
test('Master Admin + BUKAN anggota (org pelanggan) + Starter: tetap locked', () => assert.equal(stateFor({ master: true, member: false, plan: 'starter', status: 'trialing' }), 'locked'));
test('Master Admin + is_member tidak diketahui: locked (aman secara default)', () => assert.equal(stateFor({ master: true, member: undefined, plan: 'starter' }), 'locked'));
test('Master Admin + anggota + sign planned: planned (tidak dibuka)', () => assert.equal(stateFor({ master: true, member: true, plan: 'starter', productStatus: 'planned' }), 'planned'));
test('Master Admin + anggota + Business: available lewat paket normal', () => assert.equal(stateFor({ master: true, member: true, plan: 'business' }), 'available'));
test('Pengguna biasa + Starter: locked walau anggota', () => assert.equal(stateFor({ master: false, member: true, plan: 'starter' }), 'locked'));
test('Pengguna biasa + Business aktif: available', () => assert.equal(stateFor({ master: false, member: true, plan: 'business' }), 'available'));
test('Pengguna biasa + Business dibatalkan: locked', () => assert.equal(stateFor({ master: false, member: true, plan: 'business', status: 'canceled' }), 'locked'));
test('Modul lain tidak berubah: Master Admin tetap melihat accounting (beta) available tanpa paket', () => assert.equal(stateFor({ master: true, member: false, plan: 'starter', key: 'accounting' }), 'available'));
