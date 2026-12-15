const test = require('node:test'), assert = require('node:assert');
const N = require('../portal/src/nota.js');

test('hitung subtotal, diskon %, biaya tambahan, total, sisa', () => {
  const d = N.newDoc('invoice', '2026-12-15'); d.items = [{ name: 'A', qty: 2, unit: 'pcs', price: 15000 }, { name: 'B', qty: 1, unit: '', price: 5000 }];
  d.discount = { type: 'percent', value: 10 }; d.charges = [{ label: 'Ongkir', amount: 7000 }]; d.status = 'sebagian'; d.paid = 10000;
  const c = N.calc(d); assert.equal(c.subtotal, 35000); assert.equal(c.discount, 3500); assert.equal(c.extras, 7000); assert.equal(c.total, 38500); assert.equal(c.balance, 28500);
});
test('terbilang', () => { assert.equal(N.terbilang(0), 'nol rupiah'); assert.match(N.terbilang(1250000), /satu juta dua ratus lima puluh ribu rupiah/); });
test('validasi menolak dokumen tanpa item', () => { const d = N.newDoc('nota', '2026-12-15'); assert.ok(N.validateDoc(d).length > 0); });
test('CSV: penjaga formula-injection', () => {
  const d = N.newDoc('nota', '2026-12-15'); d.customer.name = '=HYPERLINK("http://x")'; d.items = [{ name: 'A', qty: 1, unit: '', price: 1000 }]; d.number = 'N1';
  const csv = N.toCSV([d]); assert.ok(!/(^|,)"?=HYPERLINK/.test(csv.split('\r\n')[1]), csv); assert.ok(csv.startsWith('﻿'));
});
test('WhatsApp: normalisasi nomor + isi pesan', () => {
  assert.equal(N.waPhone('0812-3456-7890'), '6281234567890'); assert.equal(N.waPhone('+62 812 3456 7890'), '6281234567890'); assert.equal(N.waPhone('812345'), '62812345'); assert.equal(N.waPhone(''), '');
  const d = N.newDoc('nota', '2026-12-15'); d.number = 'RN-1'; d.customer = { name: 'Budi', phone: '0812', address: '' }; d.items = [{ name: 'Kopi', qty: 2, unit: '', price: 15000 }];
  const u = N.waLink(d, { name: 'Toko A' }); assert.ok(u.startsWith('https://wa.me/62812?text=')); const t = decodeURIComponent(u.split('text=')[1]); assert.match(t, /RN-1/); assert.match(t, /30\.000/);
});
test('klasifikasi galat: izin/RLS tidak dianggap kolom tidak ada', () => {
  assert.equal(N.classify({ code: '42703', message: 'column x.y does not exist' }), 'struktur-kolom');
  assert.equal(N.classify({ code: '42501', message: 'permission denied for table t' }), 'izin');
  assert.equal(N.classify({ message: 'new row violates row-level security policy' }), 'rls');
  assert.equal(N.classify({ message: 'Failed to fetch' }), 'koneksi');
  assert.equal(N.classify({ code: 'PGRST205', message: 'Could not find the table' }), 'struktur-tabel');
});
test('parse parameter RPC dari hint PostgREST', () => {
  const e = { message: 'Could not find the function public.issue_radar_document_number(__radar_probe__) in the schema cache', hint: 'Perhaps you meant to call the function public.issue_radar_document_number(p_doc_type, p_user_id)' };
  assert.deepEqual(N.parseRpcParams(e, 'issue_radar_document_number'), ['p_doc_type', 'p_user_id']);
  assert.equal(N.parseRpcParams({ message: 'boom' }, 'issue_radar_document_number'), null);
});
test('pemetaan argumen RPC: parameter tak dikenal -> tidak ditebak', () => {
  const ab = N.rpcArgBuilder(['p_doc_type', 'p_user_id', 'p_misterius'], { userId: 'u1' }); assert.deepEqual(ab.unknown, ['p_misterius']);
  const ok = N.rpcArgBuilder(['p_doc_type', 'p_user_id'], { userId: 'u1' }); assert.deepEqual(ok.build({ type: 'invoice', date: '2026-01-01' }), { p_doc_type: 'invoice', p_user_id: 'u1' });
});
test('SupabaseCloud: tidak siap sebelum init; kolom hanya dari yang dikonfirmasi server', async () => {
  const sb = { from: () => { const o = { select: () => o, limit: () => o, then: a => a({ data: null, error: { code: '42501', message: 'permission denied' } }) }; return o; }, rpc: async () => ({ error: { message: 'x' } }) };
  const cl = N.SupabaseCloud(sb, 'u1', {}); assert.equal(cl.ready, false); await cl.init(); assert.equal(cl.ready, false); assert.match(cl.reason, /Izin akses/);
});
