// Pengujian RADAR Nota <-> Supabase dengan klien TIRUAN yang meniru skema radar_transactions, RLS per user_id,
// dan RPC issue_radar_document_number(p_document_type, p_transaction_date, p_request_key). Ini menguji logika klien,
// BUKAN database produksi.
const test = require('node:test'), assert = require('node:assert');
const N = require('../portal/src/nota.js');

const COLS = ['id', 'user_id', 'document_type', 'document_number', 'verification_code', 'business_name', 'customer_name', 'transaction_date', 'due_date', 'items', 'subtotal', 'discount', 'additional_fee', 'grand_total', 'amount_paid', 'payment_status', 'document_status', 'notes', 'document_data', 'created_at', 'updated_at'];
const NOT_NULL = ['user_id', 'document_type', 'document_number', 'business_name', 'customer_name', 'transaction_date', 'items', 'grand_total'];
const TYPES_OK = ['nota', 'invoice', 'kuitansi', 'tanda_terima'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fakeDb(uid, opt) {
  opt = opt || {};
  const db = { rows: [], seq: 0, rpcCalls: [], issued: new Map(), counters: {}, fail: null, down: false, rpcSig: ['p_document_type', 'p_request_key', 'p_transaction_date'], uid };
  const rls = r => r.user_id === db.uid;
  function from(table) {
    if (db.down) throw new TypeError('Failed to fetch');
    let mode = 'select', cols = '*', filters = [], payload = null, lim = null, ord = null, single = false, returning = false;
    const run = () => {
      if (db.fail && db.fail.table === mode) return { data: null, error: db.fail.error };
      if (table !== 'radar_transactions') return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
      if (cols !== '*') { const bad = cols.split(',').find(c => !COLS.includes(c.trim())); if (bad) return { data: null, error: { code: '42703', message: `column radar_transactions.${bad} does not exist` } }; }
      const match = r => filters.every(([k, v]) => String(r[k]) === String(v));
      if (mode === 'select') { let d = db.rows.filter(rls).filter(match); if (ord) d = d.slice().sort((a, b) => String(b[ord]).localeCompare(String(a[ord]))); if (lim) d = d.slice(0, lim); return { data: d.map(r => Object.assign({}, r)), error: null }; }
      if (mode === 'insert') {
        const row = Object.assign({}, payload);
        const unknown = Object.keys(row).find(k => !COLS.includes(k)); if (unknown) return { data: null, error: { code: 'PGRST204', message: `Could not find the '${unknown}' column of 'radar_transactions' in the schema cache` } };
        if (!rls(row)) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "radar_transactions"' } };
        const nn = NOT_NULL.find(k => row[k] == null); if (nn) return { data: null, error: { code: '23502', message: `null value in column "${nn}" of relation "radar_transactions" violates not-null constraint` } };
        row.id = 'id-' + (++db.seq); row.created_at = new Date(1700000000000 + db.seq * 1000).toISOString(); row.verification_code = 'VC' + db.seq;
        COLS.forEach(k => { if (!(k in row)) row[k] = null; }); db.rows.push(row); return { data: [Object.assign({}, row)], error: null };
      }
      if (mode === 'update') { const hit = db.rows.filter(rls).filter(match); hit.forEach(r => Object.assign(r, payload)); return { data: hit.map(r => Object.assign({}, r)), error: null }; }
    };
    const b = {
      select(c) { if (mode === 'select') cols = c || '*'; else returning = true; return b; }, limit(n) { lim = n; return b; }, order(c) { ord = c; return b; }, eq(k, v) { filters.push([k, v]); return b; },
      insert(p) { mode = 'insert'; payload = p; return b; }, update(p) { mode = 'update'; payload = p; return b; }, single() { single = true; return b; },
      then(res, rej) { return Promise.resolve().then(() => { const r = run(); if (single && !r.error) r.data = r.data[0]; return r; }).then(res, rej); }
    };
    return b;
  }
  async function rpc(fn, args) {
    if (db.down) throw new TypeError('Failed to fetch');
    db.rpcCalls.push({ fn, args });
    const names = Object.keys(args || {}).sort();
    if (fn !== 'issue_radar_document_number' || names.join() !== db.rpcSig.slice().sort().join())
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn}(${names.join(', ')}) in the schema cache`, hint: `Perhaps you meant to call the function public.${fn}(${db.rpcSig.join(', ')})` } };
    if (!UUID.test(args.p_request_key)) return { data: null, error: { code: '22P02', message: `invalid input syntax for type uuid: "${args.p_request_key}"` } };
    if (!TYPES_OK.includes(args.p_document_type)) return { data: null, error: { code: 'P0001', message: 'invalid document type' } };
    if (db.issued.has(args.p_request_key)) return { data: db.issued.get(args.p_request_key), error: null };
    const y = args.p_transaction_date.slice(0, 4), k = args.p_document_type + y; db.counters[k] = (db.counters[k] || 0) + 1;
    const no = `${args.p_document_type.toUpperCase()}/${y}/${String(db.counters[k]).padStart(4, '0')}`; db.issued.set(args.p_request_key, no); return { data: no, error: null };
  }
  return { from, rpc, db };
}
const mkDoc = (o) => { const d = N.newDoc('nota', '2026-12-17'); d.customer.name = 'Budi'; d.items = [{ name: 'Kopi', qty: 2, unit: 'pcs', price: 15000 }]; return Object.assign(d, o || {}); };
const ready = async (sb, uid) => { const cl = N.SupabaseCloud(sb, uid || 'u1', {}); await cl.init(); return cl; };

test('init: tabel kosong -> document_data dikenali sebagai payload, RPC 3 parameter terkonfirmasi, tidak ada nomor terbit', async () => {
  const f = fakeDb('u1'); const cl = await ready(f);
  assert.equal(cl.ready, true, cl.reason); assert.equal(cl.mapping.payload, 'document_data'); assert.equal(cl.mapping.owner, 'user_id'); assert.equal(cl.mapping.docNo, 'document_number'); assert.equal(cl.mapping.total, 'grand_total');
  assert.deepEqual(cl.diag.rpcParams, ['p_document_type', 'p_transaction_date', 'p_request_key']);
  assert.equal(f.db.issued.size, 0, 'pemeriksaan tidak boleh menerbitkan nomor');
  assert.ok(f.db.rpcCalls.every(c => c.args.p_request_key === 'bukan-uuid' && !('__radar_probe__' in c.args)));
});
test('init: ada baris contoh -> kolom dibaca dari baris, tetap siap', async () => {
  const f = fakeDb('u1'); const c0 = await ready(f); await c0.save(mkDoc(), { businessName: 'Toko A' });
  const cl = await ready(f); assert.equal(cl.ready, true, cl.reason); assert.equal(cl.mapping.payload, 'document_data');
});
test('simpan nota: nomor dari RPC, kolom tabel terisi, document_data berupa objek JSONB', async () => {
  const f = fakeDb('u1'); const cl = await ready(f); const doc = N.cleanDoc(mkDoc({ dueDate: '' }));
  const saved = await cl.save(doc, { businessName: 'Toko A' });
  assert.equal(saved.number, 'NOTA/2026/0001'); const r = f.db.rows[0];
  assert.equal(r.user_id, 'u1'); assert.equal(r.document_type, 'nota'); assert.equal(r.document_number, 'NOTA/2026/0001'); assert.equal(r.business_name, 'Toko A'); assert.equal(r.customer_name, 'Budi');
  assert.equal(r.transaction_date, '2026-12-17'); assert.equal(r.due_date, null); assert.equal(r.subtotal, 30000); assert.equal(r.grand_total, 30000); assert.equal(r.discount, 0); assert.equal(r.additional_fee, 0);
  assert.equal(typeof r.document_data, 'object'); assert.equal(r.document_data.items[0].name, 'Kopi'); assert.equal(r.document_data.number, 'NOTA/2026/0001'); assert.ok(Array.isArray(r.items));
  assert.equal(r.payment_status, null, 'kolom status dibiarkan ke default database'); assert.equal(r.verification_code, 'VC1');
  assert.equal(saved.id, 'id-1'); assert.equal(N.calc(saved).total, 30000);
});
test('nomor otomatis berurutan; kunci permintaan yang sama tidak menggandakan nomor', async () => {
  const f = fakeDb('u1'); const cl = await ready(f); const a = mkDoc(), b = mkDoc();
  const n1 = await cl.issue(N.cleanDoc(a)), n1b = await cl.issue(N.cleanDoc(a)), n2 = await cl.issue(N.cleanDoc(b));
  assert.equal(n1, 'NOTA/2026/0001'); assert.equal(n1b, n1); assert.equal(n2, 'NOTA/2026/0002');
  const inv = N.newDoc('invoice', '2026-12-17'); assert.equal(await cl.issue(inv), 'INVOICE/2026/0001');
  const withNo = N.cleanDoc(mkDoc({ number: 'SUDAH-ADA' })); assert.equal(await cl.issue(withNo), 'SUDAH-ADA');
});
test('gagal insert setelah nomor terbit: percobaan ulang memakai nomor yang sama, tidak membakar nomor baru', async () => {
  const f = fakeDb('u1'); const cl = await ready(f); const doc = N.cleanDoc(mkDoc());
  f.db.fail = { table: 'insert', error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
  await assert.rejects(() => cl.save(doc, {}), e => { assert.equal(e.issuedNumber, 'NOTA/2026/0001'); assert.equal(e.code, '23505'); assert.match(e.message, /duplicate key/); return true; });
  f.db.fail = null; const saved = await cl.save(doc, {}); assert.equal(saved.number, 'NOTA/2026/0001'); assert.equal(f.db.issued.size, 1);
});
test('baca daftar: hanya milik sendiri, terbaru dulu; detail sama dengan yang disimpan', async () => {
  const f = fakeDb('u1'); const cl = await ready(f);
  const a = await cl.save(N.cleanDoc(mkDoc({ customer: { name: 'A', address: '', phone: '' } })), {}); const b = await cl.save(N.cleanDoc(mkDoc({ customer: { name: 'B', address: '', phone: '' } })), {});
  f.db.rows.push(Object.assign({}, f.db.rows[0], { id: 'id-x', user_id: 'u2', customer_name: 'ORANG LAIN' }));
  const list = await cl.list(); assert.deepEqual(list.map(d => d.customer.name), ['B', 'A']); assert.ok(!list.some(d => d.customer.name === 'ORANG LAIN'));
  const det = list.find(d => d.id === a.id); assert.equal(det.number, a.number); assert.equal(N.calc(det).total, 30000); assert.equal(det.items[0].unit, 'pcs');
  const html = N.renderDocument(det, { name: 'Toko A' }); assert.match(html, /Kopi/); assert.match(html, /NOTA\/2026\/0001/);
});
test('pengguna lain tidak bisa membaca maupun mengubah nota milik orang lain (RLS) dan klien tidak menulis user_id orang lain', async () => {
  const f = fakeDb('u1'); const c1 = await ready(f, 'u1'); const mine = await c1.save(N.cleanDoc(mkDoc()), {});
  f.db.uid = 'u2'; const c2 = await ready(f, 'u2'); assert.deepEqual(await c2.list(), []);
  await assert.rejects(() => c2.update(mine.id, N.cleanDoc(Object.assign(mkDoc(), { number: mine.number })), {}), /update_not_allowed/);
  assert.equal(f.db.rows[0].grand_total, 30000);
  const forged = fakeDb('u1'); const cf = await ready(forged, 'u3'); // klien mengaku u3 padahal sesi u1: RLS menolak insert
  await assert.rejects(() => cf.save(N.cleanDoc(mkDoc()), {}), e => { assert.equal(e.kat, 'rls'); assert.equal(e.code, '42501'); return true; });
});
test('edit nota: nomor tetap, total dan payload berubah; baris lain tidak tersentuh', async () => {
  const f = fakeDb('u1'); const cl = await ready(f); const a = await cl.save(N.cleanDoc(mkDoc()), {}), b = await cl.save(N.cleanDoc(mkDoc()), {});
  const edit = JSON.parse(JSON.stringify(a)); edit.items[0].qty = 5; edit.customer.name = 'Budi Baru';
  const upd = await cl.update(a.id, N.cleanDoc(edit), { businessName: 'Toko A' });
  assert.equal(upd.number, a.number); assert.equal(N.calc(upd).total, 75000); const r = f.db.rows.find(x => x.id === a.id);
  assert.equal(r.grand_total, 75000); assert.equal(r.document_number, a.number); assert.equal(r.customer_name, 'Budi Baru'); assert.equal(r.document_data.items[0].qty, 5);
  assert.equal(f.db.rows.find(x => x.id === b.id).grand_total, 30000);
});
test('nota lama (tanpa document_data, item bentuk lain) tetap terbaca dengan total yang benar', async () => {
  const f = fakeDb('u1'); const cl = await ready(f);
  f.db.rows.push({ id: 7, user_id: 'u1', document_type: 'invoice', document_number: 'INV-OLD-1', business_name: 'Toko Lama', customer_name: 'Siti', transaction_date: '2026-01-05', due_date: '2026-01-20',
    items: [{ nama: 'Beras', jumlah: 3, satuan: 'kg', harga: 12000 }, { nama: 'Minyak', jumlah: 1, harga: 20000 }], subtotal: 56000, discount: 6000, additional_fee: 4000, grand_total: 54000, amount_paid: 20000, payment_status: 'partial', notes: 'lama', document_data: null, created_at: '2026-01-05T01:00:00Z' });
  f.db.rows.push({ id: 8, user_id: 'u1', document_type: 'Nota Penjualan', document_number: 'N-OLD-2', business_name: 'X', customer_name: 'Pelanggan umum', transaction_date: '2026-01-06', items: 'bukan json', grand_total: 25000, amount_paid: 25000, document_data: { acak: true }, created_at: '2026-01-06T01:00:00Z' });
  const l = await cl.list(); const o = l.find(d => d.number === 'INV-OLD-1'), p = l.find(d => d.number === 'N-OLD-2');
  assert.equal(o.id, '7'); assert.equal(o.type, 'invoice'); assert.equal(o.items[0].name, 'Beras'); assert.equal(o.items[0].qty, 3); assert.equal(o.items[0].unit, 'kg'); assert.equal(N.calc(o).total, 54000); assert.equal(N.calc(o).status, 'sebagian'); assert.equal(N.calc(o).paid, 20000); assert.equal(o.customer.name, 'Siti');
  assert.equal(p.type, 'nota'); assert.equal(N.calc(p).total, 25000); assert.equal(N.calc(p).status, 'lunas'); assert.equal(p.customer.name, '');
  assert.ok(N.renderDocument(o, {}).includes('Beras')); assert.ok(N.toCSV(l).includes('INV-OLD-1')); assert.equal(N.buildReport(l, {}).sales.count, 2);
});
test('galat asli Supabase tidak disamarkan: RLS/izin/kolom/koneksi', async () => {
  const f = fakeDb('u1'); const cl = await ready(f);
  f.db.fail = { table: 'insert', error: { code: '42501', message: 'new row violates row-level security policy for table "radar_transactions"', details: 'x', hint: 'cek policy' } };
  await assert.rejects(() => cl.save(N.cleanDoc(mkDoc()), {}), e => { const t = N.fmtErr(e); assert.match(e.message, /row-level security policy/); assert.notEqual(e.message, 'premium_required'); assert.match(t, /42501/); assert.match(t, /cek policy/); assert.match(t, /Kebijakan RLS/); return true; });
  f.db.fail = { table: 'select', error: { code: '42703', message: 'column radar_transactions.zzz does not exist' } };
  await assert.rejects(() => cl.list(), e => { assert.match(N.fmtErr(e), /zzz does not exist/); assert.equal(e.kat, 'struktur-kolom'); return true; });
});
test('koneksi putus: init melaporkan galat asli; simpan/baca melempar galat koneksi', async () => {
  const f = fakeDb('u1'); f.db.down = true; const cl = N.SupabaseCloud(f, 'u1', {}); await cl.init();
  assert.equal(cl.ready, false); assert.match(cl.reason, /Failed to fetch/); assert.match(cl.reason, /Koneksi/);
  const g = fakeDb('u1'); const ok = await ready(g); g.db.down = true;
  await assert.rejects(() => ok.list(), e => { assert.equal(e.kat, 'koneksi'); assert.match(e.message, /Failed to fetch/); return true; });
  await assert.rejects(() => ok.save(N.cleanDoc(mkDoc()), {}), e => { assert.equal(e.kat, 'koneksi'); return true; });
});
test('signature RPC di server berbeda: dibaca dari hint, bukan dari parameter uji kita', async () => {
  const f = fakeDb('u1'); f.db.rpcSig = ['p_doc_type', 'p_user_id']; const cl = await ready(f);
  assert.deepEqual(cl.diag.rpcParams, ['p_doc_type', 'p_user_id']); assert.equal(cl.ready, true, cl.reason);
  const g = fakeDb('u1'); g.db.rpcSig = ['p_aneh']; const c2 = await ready(g); assert.equal(c2.ready, false); assert.match(c2.reason, /p_aneh/);
});
test('RPC tidak ada: galat server ditampilkan apa adanya', async () => {
  const f = fakeDb('u1'); f.rpc = async () => ({ data: null, error: { code: '42883', message: 'function public.issue_radar_document_number does not exist' } });
  const cl = await ready(f); assert.equal(cl.ready, false); assert.match(cl.reason, /does not exist/); assert.match(cl.reason, /42883/);
});
test('kolom payload tidak ada: pesan jelas, tidak siap', async () => {
  const f = fakeDb('u1'); const i = COLS.indexOf('document_data'); const keep = COLS.splice(i, 1);
  try { const cl = await ready(f); assert.equal(cl.ready, false); assert.match(cl.reason, /payload/); } finally { COLS.splice(i, 0, keep[0]); }
});
test('statusValues dari config menulis payment_status/document_status; tanpa config dibiarkan', async () => {
  const f = fakeDb('u1'); const cl = N.SupabaseCloud(f, 'u1', { statusValues: { payment: { belum: 'unpaid', sebagian: 'partial', lunas: 'paid' }, document: 'issued' } }); await cl.init();
  await cl.save(N.cleanDoc(mkDoc({ status: 'lunas' })), {}); assert.equal(f.db.rows[0].payment_status, 'paid'); assert.equal(f.db.rows[0].document_status, 'issued');
});
test('request_key: dokumen baru/duplikat punya kunci unik; "simpan sebagai baru" tidak memakai ulang nomor', () => {
  const a = N.newDoc('nota'), b = N.newDoc('nota'); assert.match(a.requestKey, /^[0-9a-f-]{36}$/); assert.notEqual(a.requestKey, b.requestKey); assert.notEqual(N.duplicateDoc(a).requestKey, a.requestKey);
  assert.equal(N.cleanDoc(a).requestKey, a.requestKey);
});
