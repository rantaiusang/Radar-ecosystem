// Alur UI RADAR Nota (handler klik asli) dengan DOM minimal tiruan + Supabase tiruan. BUKAN uji visual/peramban.
const test = require('node:test'), assert = require('node:assert');
const L = {}; let printed = 0;
const el = (n, k) => ({ dataset: Object.assign({ n }, k || {}), tagName: 'BUTTON' });
global.document = { addEventListener: (t, f) => { L[t] = f; }, getElementById: () => null, querySelectorAll: () => [], body: { appendChild() {}, classList: { add() {}, remove() {} } }, createElement: () => ({ remove() {}, set innerHTML(v) {} }) };
global.window = Object.assign(global, { addEventListener() {}, removeEventListener() {}, print() { printed++; } });
const N = require('../portal/src/nota.js'), S = N._state;
const click = (n, k) => { const e = el(n, k); L.click({ target: { closest: () => e } }); };
const tick = () => new Promise(r => setTimeout(r, 20));

function fakeCloud(over) {
  const c = { kind: 'supabase', ready: true, done: true, canNumber: true, simulated: false, label: 'x', reason: '', saves: [], updates: [], issues: [], init: async () => {}, list: async () => [],
    async issue(doc) { c.issues.push(doc); return doc.number || 'NOTA/2026/0001'; },
    async save(doc, meta) { c.saves.push({ doc, meta }); return Object.assign({}, doc, { id: 'id-1', number: 'NOTA/2026/0001' }); },
    async update(id, doc, meta) { c.updates.push({ id, doc, meta }); return Object.assign({}, doc, { id }); } };
  return Object.assign(c, over || {});
}
const mkCtx = cloud => ({ orgId: 'o1', orgName: 'Org', mode: 'supabase', userId: 'u1', premium: true, cloud, rerender() {}, toast(m, e) { this.last = { m, e }; } });
function fillDraft() { const d = S.draft; d.customer.name = 'Budi'; d.items = [{ name: 'Kopi', qty: 2, unit: 'pcs', price: 15000 }]; }

test('simpan: kunci permintaan dibuat, nama usaha ikut dikirim sebagai metadata, draft ditutup', async () => {
  const cl = fakeCloud(), ctx = mkCtx(cl); N.view(ctx); S.data.profile.name = 'Toko A';
  click('start', { type: 'nota' }); fillDraft(); S.draft.requestKey = ''; click('save'); await tick();
  assert.equal(cl.saves.length, 1); assert.match(cl.saves[0].doc.requestKey, /^[0-9a-f-]{36}$/); assert.equal(cl.saves[0].meta.businessName, 'Toko A');
  assert.equal(S.draft, null); assert.equal(S.viewing.number, 'NOTA/2026/0001'); assert.match(ctx.last.m, /Tersimpan dengan nomor NOTA/);
});
test('simpan gagal: galat asli Supabase muncul di toast DAN di kotak peringatan form; nomor yang sudah terbit dipertahankan', async () => {
  const e = Object.assign(new Error('new row violates row-level security policy for table "radar_transactions"'), { code: '42501', kat: 'rls', issuedNumber: 'NOTA/2026/0009' });
  const cl = fakeCloud({ async save() { throw e; } }), ctx = mkCtx(cl); N.view(ctx);
  click('start', { type: 'nota' }); fillDraft(); S.step = 'preview'; click('save'); await tick();
  assert.match(ctx.last.m, /row-level security policy/); assert.match(ctx.last.m, /42501/); assert.ok(ctx.last.e);
  assert.equal(S.errors.length, 1); assert.match(S.errors[0], /row-level security policy/); assert.equal(S.step, 'isi'); assert.equal(S.draft.number, 'NOTA/2026/0009');
  assert.ok(!/premium_required|Premium aktif diperlukan/.test(S.errors[0]));
});
test('edit: update dipanggil dengan id tersimpan; "simpan sebagai baru" mengosongkan nomor dan mengganti kunci permintaan', async () => {
  const cl = fakeCloud(), ctx = mkCtx(cl); N.view(ctx);
  const saved = Object.assign(N.cleanDoc(Object.assign(N.newDoc('nota'), { customer: { name: 'Budi', address: '', phone: '' }, items: [{ name: 'Kopi', qty: 2, unit: 'pcs', price: 15000 }] })), { id: 'id-5', number: 'NOTA/2026/0005' });
  S.viewing = saved; S.sub = 'make'; click('edit-saved'); assert.equal(S.editId, 'id-5'); const key = S.draft.requestKey;
  click('save'); await tick(); assert.equal(cl.updates.length, 1); assert.equal(cl.updates[0].id, 'id-5'); assert.equal(cl.updates[0].doc.number, 'NOTA/2026/0005');
  S.viewing = saved; click('edit-saved'); click('save-new'); await tick();
  assert.equal(cl.saves.length, 1); assert.equal(cl.saves[0].doc.number, ''); assert.notEqual(cl.saves[0].doc.requestKey, key);
});
test('cetak: nomor resmi diminta dengan kunci permintaan draft; gagal -> pesan galat asli, tetap tercetak tanpa nomor', async () => {
  const cl = fakeCloud(), ctx = mkCtx(cl); N.view(ctx); click('start', { type: 'nota' }); fillDraft(); S.draft.requestKey = '';
  click('print'); await tick(); await tick(); assert.equal(cl.issues.length, 1); assert.match(cl.issues[0].requestKey, /^[0-9a-f-]{36}$/); assert.equal(cl.issues[0].requestKey, S.draft.requestKey); assert.equal(S.draft.number, 'NOTA/2026/0001');
  const bad = fakeCloud({ async issue() { throw Object.assign(new Error('Failed to fetch'), { kat: 'koneksi' }); } }), c2 = mkCtx(bad); N.view(Object.assign(c2, { userId: 'u2' })); click('start', { type: 'nota' }); fillDraft(); const before = printed;
  click('print'); await tick(); await tick(); assert.match(c2.last.m, /Failed to fetch/); assert.match(c2.last.m, /Koneksi/); assert.ok(printed > before, 'tetap dicetak');
});
