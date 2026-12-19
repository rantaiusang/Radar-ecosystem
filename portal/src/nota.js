/*
 * RADAR NOTA — modul internal portal (bukan iframe, bukan tautan Blogger).
 *
 * Bagian 1 (murni, diuji di Node): perhitungan, validasi, terbilang, pencarian, laporan, CSV.
 * Bagian 2: penyimpanan — lokal (identitas usaha, pelanggan, barang, draft) dan "cloud" lewat adapter:
 *    - DemoCloud      : SIMULASI di localStorage untuk mode demo (nomor "DEMO-…", bukan nomor global).
 *    - SupabaseCloud  : memakai tabel radar_transactions + RPC nomor dokumen YANG SUDAH ADA, lewat PEMETAAN di
 *                       RADAR_CONFIG.nota. Selama pemetaan kosong, cloud dinyatakan belum siap (tidak menebak kolom).
 * Bagian 3: UI (vanilla JS), dipasang ke app.js lewat RadarNota.view(ctx).
 *
 * Aturan: tidak ada sistem akun/transaksi/Premium/nomor dokumen kedua. Nomor dokumen HANYA dari RPC server.
 * Pembatasan Premium di UI hanyalah tampilan; penegakan sebenarnya oleh RLS di database.
 */
(function (root, factory) {
  const m = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = m; else root.RadarNota = m;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';

  /* ======================= Bagian 1: logika murni ======================= */
  const TYPES = {
    nota:        { label: 'Nota Penjualan', title: 'NOTA PENJUALAN', short: 'Nota', prefix: 'NOTA', hasPrice: true,  desc: 'Bukti jual-beli untuk pembeli.' },
    invoice:     { label: 'Invoice',        title: 'INVOICE',        short: 'Invoice', prefix: 'INV', hasPrice: true, desc: 'Tagihan dengan jatuh tempo.' },
    kuitansi:    { label: 'Kuitansi',       title: 'KUITANSI',       short: 'Kuitansi', prefix: 'KWT', hasPrice: true, desc: 'Bukti uang sudah diterima.' },
    tanda_terima:{ label: 'Tanda Terima',   title: 'TANDA TERIMA',   short: 'Tanda terima', prefix: 'TT', hasPrice: false, desc: 'Bukti barang atau dokumen diterima.' }
  };
  const STATUS = { belum: 'Belum dibayar', sebagian: 'Dibayar sebagian', lunas: 'Lunas' };
  const METHODS = ['Tunai', 'Transfer bank', 'QRIS', 'Lainnya'];
  // Pilihan satuan umum lintas perdagangan, jasa, logistik, dan administrasi (dikelompokkan agar mudah dipilih).
  const UNIT_GROUPS = [
    ['Jumlah', ['pcs', 'unit', 'buah', 'biji', 'butir', 'pasang', 'set', 'lusin', 'gross', 'kodi', 'ekor', 'potong', 'porsi', 'cup', 'serving', 'titik']],
    ['Berat', ['kg', 'gram', 'mg', 'ons', 'kuintal', 'ton']],
    ['Volume', ['liter', 'ml', 'kl', 'galon', 'jerigen', 'gelas', 'm³', 'cm³', 'meter kubik']],
    ['Panjang dan luas', ['meter', 'cm', 'mm', 'km', 'm²', 'cm²', 'meter persegi']],
    ['Kemasan', ['dus', 'box', 'karton', 'pak', 'pack', 'paket', 'bungkus', 'botol', 'kaleng', 'sachet', 'karung', 'sak', 'ikat']],
    ['Lembaran dan gulungan', ['lembar', 'helai', 'rim', 'roll', 'gulung', 'gulungan', 'batang']],
    ['Waktu', ['menit', 'jam', 'hari', 'minggu', 'bulan', 'tahun']],
    ['Jasa dan orang', ['orang', 'tenaga kerja', 'siswa', 'peserta', 'tamu', 'pelanggan', 'kunjungan', 'layanan', 'jasa', 'pekerjaan', 'proyek']],
    ['Lainnya', ['kWh', 'watt', 'karakter', 'halaman', 'file', 'dokumen', 'koloni', 'lainnya']]
  ];
  const UNITS = UNIT_GROUPS.reduce((a, g) => a.concat(g[1]), []).filter((v, i, a) => a.indexOf(v) === i);
  const MAX_TOTAL = 999999999999999; // < 1 triliun x 1000

  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const toInt = v => Math.round(num(v));
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

  /* ---- format angka Indonesia: titik = pemisah ribuan, koma = desimal (maks. 2 digit) ---- */
  const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  /** Teks yang diketik/ditempel -> angka. Titik dibaca ribuan bila dipisah tepat 3 digit; "1.5" / "1000.50" dibaca desimal. */
  function parseMoney(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? Math.max(0, round2(v)) : 0;
    const s = String(v == null ? '' : v).replace(/[^\d.,]/g, ''); if (!s) return 0;
    const lc = s.lastIndexOf(','); let ip, fp = '';
    if (lc >= 0) { ip = s.slice(0, lc).replace(/[.,]/g, ''); fp = s.slice(lc + 1).replace(/[.,]/g, ''); }
    else { const parts = s.split('.'); if (parts.length === 2 && parts[1].length !== 3) { ip = parts[0]; fp = parts[1]; } else ip = parts.join(''); }
    const n = Number((ip || '0') + (fp ? '.' + fp.slice(0, 2) : '')); return Number.isFinite(n) ? n : 0;
  }
  /** Teks mentah di kolom -> teks berformat (1000000 -> "1.000.000", "1000,5" -> "1.000,5"). Titik dianggap pemisah ribuan buatan sendiri. */
  function formatMoneyText(raw) {
    const s = String(raw == null ? '' : raw).replace(/[^\d,]/g, ''), i = s.indexOf(',');
    let ip = (i >= 0 ? s.slice(0, i) : s).replace(/^0+(?=\d)/, '').slice(0, 15);
    const fp = i >= 0 ? s.slice(i + 1).replace(/,/g, '').slice(0, 2) : null;
    ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return fp === null ? ip : (ip || '0') + ',' + fp;
  }
  /** Angka -> teks isian berformat; 0/kosong -> '' agar placeholder tampil. */
  function moneyToInput(n) { const v = parseMoney(n); if (!v) return ''; return formatMoneyText(String(round2(v)).replace('.', ',')); }
  /** Tampilan harga satuan: bulat seperti biasa, desimal (koma) hanya bila memang ada pecahan. */
  function fmtRpD(n) { n = Number(n); if (!Number.isFinite(n)) n = 0; const r = round2(n); if (Number.isInteger(r)) return fmtRp(r); const [a, b] = r.toFixed(2).split('.'); return 'Rp ' + a.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + b; }

  function fmtRp(n) { n = toInt(n); const neg = n < 0; const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return (neg ? '-' : '') + 'Rp ' + s; }
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T00:00:00Z').getTime());
  function fmtDate(s) { if (!isDate(s)) return '—'; const [y, m, d] = s.split('-'); return `${+d} ${MONTHS[+m - 1]} ${y}`; }
  function todayISO(d) { d = d || new Date(); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }

  const SAT = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  function tb(n) {
    if (n < 12) return SAT[n];
    if (n < 20) return tb(n - 10) + ' belas';
    if (n < 100) return tb(Math.floor(n / 10)) + ' puluh' + (n % 10 ? ' ' + tb(n % 10) : '');
    if (n < 200) return 'seratus' + (n - 100 ? ' ' + tb(n - 100) : '');
    if (n < 1000) return tb(Math.floor(n / 100)) + ' ratus' + (n % 100 ? ' ' + tb(n % 100) : '');
    if (n < 2000) return 'seribu' + (n - 1000 ? ' ' + tb(n - 1000) : '');
    const units = [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta'], [1e3, 'ribu']];
    for (const [u, w] of units) if (n >= u) return tb(Math.floor(n / u)) + ' ' + w + (n % u ? ' ' + tb(n % u) : '');
    return '';
  }
  function terbilang(n) {
    n = toInt(n);
    if (n < 0 || n > MAX_TOTAL) return '';
    return (n === 0 ? 'nol' : tb(n)) + ' rupiah';
  }

  /** Perhitungan dokumen dalam rupiah bulat. Baris kosong diabaikan; qty boleh desimal. */
  function calc(doc) {
    doc = doc || {};
    const lines = (doc.items || []).map(it => {
      const qty = num(it && it.qty), price = Math.max(0, round2(num(it && it.price)));
      return { qty, price, amount: qty > 0 ? Math.round(qty * price) : 0 };
    });
    const subtotal = lines.reduce((s, l) => s + l.amount, 0);
    const d = doc.discount || {}, dv = Math.max(0, num(d.value));
    const rawDisc = d.type === 'percent' ? Math.round(subtotal * Math.min(dv, 100) / 100) : toInt(dv);
    const discount = Math.min(rawDisc, subtotal);
    const extras = (doc.charges || []).reduce((s, c) => s + Math.max(0, toInt(c && c.amount)), 0);
    const total = subtotal - discount + extras;
    const status = doc.type === 'kuitansi' ? 'lunas' : (doc.status || 'belum');
    const paid = status === 'lunas' ? total : status === 'sebagian' ? clamp(toInt(doc.paid), 0, total) : 0;
    return { lines, subtotal, discount, extras, total, paid, balance: total - paid, status };
  }

  const isBlankItem = it => !String((it && it.name) || '').trim() && !num(it && it.price) && !num(it && it.qty);
  function validateDoc(doc) {
    const e = [];
    if (!doc || !TYPES[doc.type]) return ['Jenis dokumen tidak dikenal.'];
    if (!isDate(doc.date)) e.push('Tanggal belum valid.');
    if (doc.type === 'invoice' && doc.dueDate) { if (!isDate(doc.dueDate)) e.push('Tanggal jatuh tempo belum valid.'); else if (doc.dueDate < doc.date) e.push('Jatuh tempo tidak boleh sebelum tanggal invoice.'); }
    const cname = String((doc.customer && doc.customer.name) || '').trim();
    if (doc.type !== 'nota' && !cname) e.push(doc.type === 'kuitansi' ? 'Isi nama pihak yang membayar (diterima dari).' : doc.type === 'tanda_terima' ? 'Isi nama pihak pemberi.' : 'Nama pelanggan wajib untuk invoice.');
    const items = (doc.items || []).filter(it => !isBlankItem(it));
    if (!items.length) e.push('Tambahkan minimal satu barang atau jasa.');
    items.forEach((it, i) => {
      const n = i + 1;
      if (!String(it.name || '').trim()) e.push(`Baris ${n}: nama barang/jasa kosong.`);
      if (!(num(it.qty) > 0)) e.push(`Baris ${n}: jumlah harus lebih dari 0.`);
      if (TYPES[doc.type].hasPrice && !(num(it.price) >= 0)) e.push(`Baris ${n}: harga tidak valid.`);
    });
    const c = calc(Object.assign({}, doc, { items }));
    if (doc.discount && doc.discount.type === 'percent' && (num(doc.discount.value) < 0 || num(doc.discount.value) > 100)) e.push('Diskon persen harus 0 sampai 100.');
    if (doc.discount && doc.discount.type !== 'percent' && toInt(doc.discount.value) > c.subtotal) e.push('Diskon melebihi subtotal.');
    if (TYPES[doc.type].hasPrice) {
      if (c.total > MAX_TOTAL) e.push('Total terlalu besar.');
      if (doc.type !== 'kuitansi' && doc.status === 'sebagian' && !(toInt(doc.paid) > 0 && toInt(doc.paid) < c.total)) e.push('Pembayaran sebagian harus lebih dari 0 dan kurang dari total.');
      if (doc.type === 'kuitansi' && c.total <= 0) e.push('Kuitansi harus bernilai lebih dari 0.');
    }
    return e;
  }

  const uid = () => 'n' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  function newDoc(type, today) {
    const t = TYPES[type] || TYPES.nota;
    const key = Object.keys(TYPES).find(k => TYPES[k] === t);
    return { id: uid(), requestKey: newUuid(), type: key, businessName: '', number: '', date: today || todayISO(), dueDate: '', customer: { name: '', address: '', phone: '' },
      items: [{ name: '', qty: '', unit: '', price: 0 }], discount: { type: 'amount', value: 0 }, charges: [],
      status: key === 'invoice' ? 'belum' : 'lunas', paid: 0, method: 'Tunai', notes: '', forPayment: '' };
  }
  /** Salinan untuk dokumen baru: tanpa nomor, tanggal hari ini. */
  function duplicateDoc(doc, today) {
    const d = JSON.parse(JSON.stringify(doc));
    return Object.assign(d, { id: uid(), requestKey: newUuid(), number: '', savedId: undefined, createdAt: undefined, date: today || todayISO() });
  }
  function cleanDoc(doc) { // dokumen siap simpan: buang baris kosong, rapikan tipe
    const d = JSON.parse(JSON.stringify(doc));
    d.items = d.items.filter(it => !isBlankItem(it)).map(it => ({ name: String(it.name).trim(), qty: num(it.qty), unit: String(it.unit || '').trim(), price: Math.max(0, round2(num(it.price))) }));
    d.charges = (d.charges || []).filter(c => String(c.label || '').trim() || num(c.amount)).map(c => ({ label: String(c.label || '').trim() || 'Biaya tambahan', amount: Math.max(0, toInt(c.amount)) }));
    delete d.legacy; d.businessName = String(d.businessName || '').trim().slice(0, 200);
    if (d.type === 'kuitansi') d.status = 'lunas';
    if (d.type === 'tanda_terima') { d.status = 'lunas'; d.items = d.items.map(i => Object.assign(i, { price: 0 })); }
    d.paid = toInt(d.paid);
    return d;
  }

  const hay = d => [d.number, TYPES[d.type] && TYPES[d.type].label, d.customer && d.customer.name, d.customer && d.customer.phone, d.notes,
    (d.items || []).map(i => i.name).join(' '), STATUS[calc(d).status], d.date].join(' ').toLowerCase();
  function searchDocs(docs, q) {
    const toks = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!toks.length) return docs.slice();
    return docs.filter(d => { const h = hay(d); return toks.every(t => h.includes(t)); });
  }
  function filterDocs(docs, f) {
    f = f || {};
    return docs.filter(d => (!f.type || d.type === f.type) && (!f.status || calc(d).status === f.status) && (!f.from || d.date >= f.from) && (!f.to || d.date <= f.to));
  }

  /** Penjualan = nota + invoice. Kuitansi dilaporkan terpisah (agar tidak terhitung ganda dengan invoice). Tanda terima tidak bernilai. */
  function buildReport(docs, range) {
    const list = filterDocs(docs, range);
    const r = { count: list.length, byType: {}, sales: { count: 0, total: 0, paid: 0, outstanding: 0 }, receipts: { count: 0, total: 0 }, byMonth: [], topCustomers: [], outstandingDocs: [] };
    Object.keys(TYPES).forEach(k => { r.byType[k] = { count: 0, total: 0 }; });
    const months = {}, cust = {};
    list.forEach(d => {
      const c = calc(d);
      r.byType[d.type].count++; if (TYPES[d.type].hasPrice) r.byType[d.type].total += c.total;
      if (d.type === 'nota' || d.type === 'invoice') {
        r.sales.count++; r.sales.total += c.total; r.sales.paid += c.paid; r.sales.outstanding += c.balance;
        const m = String(d.date).slice(0, 7); months[m] = months[m] || { month: m, count: 0, total: 0 }; months[m].count++; months[m].total += c.total;
        const n = (d.customer && d.customer.name || '').trim() || 'Pelanggan umum'; cust[n] = cust[n] || { name: n, count: 0, total: 0 }; cust[n].count++; cust[n].total += c.total;
        if (c.balance > 0) r.outstandingDocs.push({ number: d.number, type: d.type, customer: n, date: d.date, balance: c.balance });
      } else if (d.type === 'kuitansi') { r.receipts.count++; r.receipts.total += c.total; }
    });
    r.byMonth = Object.values(months).sort((a, b) => a.month.localeCompare(b.month));
    r.topCustomers = Object.values(cust).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 5);
    r.outstandingDocs.sort((a, b) => b.balance - a.balance);
    return r;
  }

  const CSV_COLS = ['Nomor', 'Jenis', 'Tanggal', 'Jatuh tempo', 'Pelanggan', 'Subtotal', 'Diskon', 'Biaya tambahan', 'Total', 'Dibayar', 'Sisa', 'Status', 'Metode', 'Jumlah item', 'Catatan'];
  function csvCell(v) {
    if (typeof v === 'number') return String(v);
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;           // cegah formula injection di Excel/Sheets
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(docs) {
    const rows = docs.map(d => { const c = calc(d); return [d.number || '', TYPES[d.type].label, d.date, d.dueDate || '', (d.customer && d.customer.name) || '',
      c.subtotal, c.discount, c.extras, c.total, c.paid, c.balance, STATUS[c.status], d.method || '', (d.items || []).length, d.notes || '']; });
    return '﻿' + [CSV_COLS].concat(rows).map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  /** Tautan WhatsApp (wa.me) berisi ringkasan dokumen. Tanpa API/token: pengguna menekan kirim sendiri di WhatsApp. */
  function waPhone(raw) { let d = String(raw || '').replace(/[^\d]/g, ''); if (!d) return ''; if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d; return d; }
  function waText(doc, profile) {
    const t = TYPES[doc.type], c = calc(doc), p = profile || {}, cu = (doc.customer && doc.customer.name) || '';
    const lines = [`*${t.title}${doc.number ? ' ' + doc.number : ''}*`, (String(doc.businessName || '').trim() || p.name || '') , `Tanggal: ${fmtDate(doc.date)}`, cu ? `Kepada: ${cu}` : ''];
    (doc.items || []).filter(i => String(i.name || '').trim()).slice(0, 15).forEach((i, n) => lines.push(`${n + 1}. ${i.name} x${i.qty}${i.unit ? ' ' + i.unit : ''}${t.hasPrice ? ' = ' + fmtRp(Math.round(num(i.qty) * num(i.price))) : ''}`));
    if (t.hasPrice) { lines.push(`*Total: ${fmtRp(c.total)}*`); if (doc.type !== 'kuitansi') lines.push(`Status: ${STATUS[c.status] || ''}${c.balance > 0 ? ' (sisa ' + fmtRp(c.balance) + ')' : ''}`); }
    if (p.bank && doc.type !== 'tanda_terima' && c.balance > 0) lines.push(`Pembayaran: ${p.bank}`);
    lines.push('Terima kasih.'); return lines.filter(x => x !== '').join('\n');
  }
  function waLink(doc, profile) { const ph = waPhone(doc.customer && doc.customer.phone); return `https://wa.me/${ph}?text=${encodeURIComponent(waText(doc, profile))}`; }

  /* ======================= Bagian 2: penyimpanan ======================= */
  const ls = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  const emptyData = () => ({ profile: { name: '', address: '', phone: '', email: '', signer: '', bank: '', footer: '' }, customers: [], items: [], draft: null });
  const Local = {
    key: org => 'radar.nota.v1.' + org,
    load(org) { try { const s = ls(); const d = s && JSON.parse(s.getItem(Local.key(org))); return Object.assign(emptyData(), d || {}); } catch (e) { return emptyData(); } },
    save(org, data) { try { const s = ls(); if (s) s.setItem(Local.key(org), JSON.stringify(data)); } catch (e) { /* penyimpanan penuh / dinonaktifkan */ } }
  };

  /** SIMULASI untuk mode demo. Nomor "DEMO-…" bukan nomor global dan tidak boleh dianggap nomor resmi. */
  function DemoCloud(org) {
    const key = 'radar.nota.cloudsim.v1.' + org;
    const get = () => { try { return Object.assign({ counter: {}, docs: [] }, JSON.parse(ls().getItem(key))); } catch (e) { return { counter: {}, docs: [] }; } };
    const put = d => { try { ls().setItem(key, JSON.stringify(d)); } catch (e) { /* abaikan */ } };
    return { kind: 'demo', ready: true, done: true, canNumber: true, init() { return Promise.resolve(); }, async issue(doc) { if (doc.number) return doc.number; const d = get(), t = TYPES[doc.type]; d.counter[doc.type] = (d.counter[doc.type] || 0) + 1; put(d); return `DEMO-${t.prefix}-${String(d.counter[doc.type]).padStart(4, '0')}`; }, async update(id, doc) { const d = get(), i = d.docs.findIndex(x => x.id === id); if (i < 0) throw new Error('update_not_allowed'); d.docs[i] = Object.assign({}, d.docs[i], doc); put(d); return d.docs[i]; }, simulated: true, label: 'Simulasi: tersimpan di browser ini, bukan di Supabase',
      async list() { return get().docs.slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')); },
      async save(doc) {
        const d = get(), t = TYPES[doc.type];
        d.counter[doc.type] = (d.counter[doc.type] || 0) + 1;
        const saved = Object.assign({}, doc, { number: doc.number || `DEMO-${t.prefix}-${String(d.counter[doc.type]).padStart(4, '0')}`, createdAt: new Date().toISOString() });
        d.docs.push(saved); put(d); return saved;
      } };
  }

  const MAP_KEYS = ['owner', 'docNo', 'docType', 'total', 'payload'];
  /**
   * Kandidat nama kolom per peran. Nama pada skema radar_transactions yang sudah ada diletakkan PERTAMA.
   * Hanya nama yang DIKONFIRMASI ada oleh server (SELECT berhasil) yang dipakai; kolom opsional yang tidak ada dilewati.
   */
  const COL_CANDIDATES = {
    owner: ['user_id', 'owner_id', 'created_by', 'uid', 'profile_id'],
    docNo: ['document_number', 'doc_number', 'doc_no', 'document_no', 'nomor_dokumen', 'no_dokumen', 'nomor', 'number', 'invoice_number'],
    docType: ['document_type', 'doc_type', 'type', 'jenis_dokumen', 'jenis', 'kind'],
    total: ['grand_total', 'total', 'total_amount', 'amount', 'nominal', 'total_harga'],
    payload: ['document_data', 'payload', 'data', 'document', 'doc', 'content', 'details', 'metadata', 'meta'],
    createdAt: ['created_at', 'inserted_at', 'created'],
    businessName: ['business_name'], customerName: ['customer_name'], txDate: ['transaction_date'], dueDate: ['due_date'],
    items: ['items'], subtotal: ['subtotal'], discount: ['discount'], additionalFee: ['additional_fee'], amountPaid: ['amount_paid'],
    notes: ['notes'], paymentStatus: ['payment_status'], documentStatus: ['document_status']
  };
  const SUB_STATUS = ['status', 'subscription_status', 'plan_status', 'state'];
  const SUB_END = ['current_period_end', 'expires_at', 'expired_at', 'end_date', 'ends_at', 'valid_until', 'premium_until', 'period_end', 'end_at'];
  const SUB_ACTIVE = ['active', 'aktif', 'paid', 'premium', 'trialing'];

  /** Membedakan penyebab galat: koneksi, sesi, izin, RLS, struktur (tabel/kolom). Izin/RLS TIDAK PERNAH dianggap "kolom tidak ada". */
  function classify(e) {
    if (!e) return null; const code = String(e.code || ''), m = String(e.message || '');
    if (!code && /failed to fetch|networkerror|load failed|network request|timeout/i.test(m)) return 'koneksi';
    if (code === 'PGRST301' || /jwt/i.test(m)) return 'sesi';
    if (code === '42703' || code === 'PGRST204' || /column .*does not exist/i.test(m)) return 'struktur-kolom';
    if (code === '42P01' || code === 'PGRST205' || /relation .*does not exist|could not find the table/i.test(m)) return 'struktur-tabel';
    if (/row-level security/i.test(m)) return 'rls'; // Postgres memakai kode 42501 juga untuk pelanggaran RLS: periksa teksnya lebih dulu
    if (code === '42501' || /permission denied/i.test(m)) return 'izin';
    return 'lainnya';
  }
  const KAT = { koneksi: 'Koneksi', sesi: 'Sesi login', 'struktur-kolom': 'Struktur (kolom)', 'struktur-tabel': 'Struktur (tabel)', izin: 'Izin akses', rls: 'Kebijakan RLS', lainnya: 'Lainnya' };
  /** Teks galat apa adanya dari Supabase (pesan, kode, detail, petunjuk) + kategori penyebab. Tidak disamarkan. */
  function fmtErr(e) {
    if (!e) return '';
    let s = String(e.message || e);
    if (e.code) s += ` [kode ${e.code}]`;
    if (e.details) s += ` — ${e.details}`;
    if (e.hint) s += ` — petunjuk: ${e.hint}`;
    const k = e.kat || (e.code || e.message ? classify(e) : null);
    if (k && k !== 'lainnya') s += ` (penyebab: ${KAT[k]})`;
    return s;
  }
  /** UUID v4 untuk request_key RPC nomor dokumen (idempoten: kunci sama => nomor sama). */
  function newUuid() {
    try { if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID(); } catch (e) { /* lanjut ke cadangan */ }
    const b = new Uint8Array(16);
    try { root.crypto.getRandomValues(b); } catch (e) { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  const isUuid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));

  /** Mengurai hint galat PostgREST PGRST202 ("Perhaps you meant to call the function public.fn(a, b)") menjadi daftar parameter. */
  function parseRpcParams(err, fn) {
    if (!err) return null;
    const txt = [err.hint, err.message, err.details].filter(Boolean).join(' | ');
    const re = new RegExp(fn + '\\(([^)]*)\\)', 'g'); let m, found = null;
    while ((m = re.exec(txt))) { const list = m[1].split(',').map(x => x.trim().split(/\s+/)[0]).filter(Boolean); if (!list.includes('__radar_probe__')) found = list; }
    if (found) return found;
    if (/without parameters|no parameters/i.test(txt)) return [];
    return null;
  }
  /** Memetakan nama parameter RPC ke nilai dari dokumen. Parameter yang tidak dikenali -> null (cloud tidak siap, tidak ditebak). */
  function rpcArgBuilder(params, ctx) {
    const rules = [[/(^|_)(type|jenis|kind)(_|$)/, d => (ctx.typeValues && ctx.typeValues[d.type]) || d.type], [/prefix/, d => TYPES[d.type].prefix],
      [/(request|idempot)/, d => d.requestKey || newUuid()],
      [/(user|uid|owner)/, () => ctx.userId], [/org/, () => ctx.orgId], [/(year|tahun)/, d => Number(String(d.date || todayISO()).slice(0, 4))], [/(date|tanggal)/, d => d.date || todayISO()]];
    const unknown = [], fns = params.map(p => { const r = rules.find(x => x[0].test(p.toLowerCase())); if (!r) unknown.push(p); return [p, r && r[1]]; });
    return { unknown, build: doc => { const o = {}; fns.forEach(([p, f]) => { if (f) o[p] = f(doc); }); return o; } };
  }

  /* ---- membaca baris radar_transactions menjadi dokumen UI (termasuk nota lama tanpa document_data) ---- */
  const pick = (o, ks) => { for (const k of ks) if (o && o[k] != null && o[k] !== '') return o[k]; return undefined; };
  const jsonOf = v => { if (typeof v === 'string') { try { return JSON.parse(v); } catch (e) { return null; } } return v; };
  function typeFromValue(v, reverse) {
    const s = String(v == null ? '' : v).trim(); if (TYPES[s]) return s; if (reverse && reverse[s]) return reverse[s];
    const l = s.toLowerCase(), u = l.replace(/[\s-]+/g, '_'); if (TYPES[u]) return u;
    if (l === 'kwitansi') return 'kuitansi';
    const k = Object.keys(TYPES).find(x => [TYPES[x].label, TYPES[x].short, TYPES[x].prefix].some(t => t.toLowerCase() === l));
    return k || 'nota';
  }
  function legacyItems(raw) {
    return (Array.isArray(jsonOf(raw)) ? jsonOf(raw) : []).filter(x => x && typeof x === 'object').map(it => {
      const q = pick(it, ['qty', 'quantity', 'jumlah']);
      return { name: String(pick(it, ['name', 'nama', 'item', 'description', 'deskripsi', 'product']) || ''), qty: q === undefined ? 1 : num(q), unit: String(pick(it, ['unit', 'satuan']) || ''), price: Math.max(0, round2(num(pick(it, ['price', 'harga', 'unit_price', 'harga_satuan'])))) };
    }).filter(it => it.name || it.price);
  }
  /** Dokumen dari kolom-kolom biasa. Dipakai untuk nota lama (document_data kosong / bentuk lain) dan melengkapi field yang hilang. */
  function docFromColumns(r, c, reverse) {
    const g = role => (c[role] ? r[c[role]] : undefined);
    const type = typeFromValue(g('docType'), reverse), total = num(g('total')), paid = num(g('amountPaid')), ps = String(g('paymentStatus') || '');
    let status = /lunas|paid|settled/i.test(ps) && !/unpaid|belum/i.test(ps) ? 'lunas' : /sebagian|partial/i.test(ps) ? 'sebagian' : /belum|unpaid|pending/i.test(ps) ? 'belum' : (total > 0 && paid >= total ? 'lunas' : paid > 0 ? 'sebagian' : 'belum');
    if (type === 'kuitansi' || type === 'tanda_terima') status = 'lunas';
    let items = legacyItems(g('items')), discount = { type: 'amount', value: Math.max(0, num(g('discount'))) };
    let charges = num(g('additionalFee')) > 0 ? [{ label: 'Biaya tambahan', amount: toInt(g('additionalFee')) }] : [];
    if (!items.some(it => calc({ items: [it] }).subtotal > 0) && total > 0) { items = [{ name: 'Rincian tidak tersedia', qty: 1, unit: '', price: total }]; discount = { type: 'amount', value: 0 }; charges = []; }
    if (!items.length) items = [{ name: '', qty: '', unit: '', price: 0 }];
    const cr = String(g('createdAt') || ''), d = String(g('txDate') || '').slice(0, 10) || cr.slice(0, 10), due = String(g('dueDate') || '').slice(0, 10);
    return { type, number: String(g('docNo') || ''), date: isDate(d) ? d : '', dueDate: isDate(due) ? due : '', customer: { name: String(g('customerName') || '').replace(/^Pelanggan umum$/, ''), address: '', phone: '' },
      items, discount, charges, status, paid: status === 'sebagian' ? toInt(paid) : 0, method: 'Tunai', notes: String(g('notes') || ''), forPayment: '', legacy: true };
  }

  /**
   * Cloud nyata: tabel radar_transactions + RPC nomor dokumen yang SUDAH ADA (tidak membuat tabel/RPC baru).
   * Struktur dideteksi saat init() dengan query baca-saja; RADAR_CONFIG.nota boleh menimpa hasil deteksi.
   * RLS (INSERT butuh langganan aktif, baris milik sendiri) adalah penegak Premium/kepemilikan yang sebenarnya.
   */
  function SupabaseCloud(sb, userId, cfg, orgId) {
    cfg = cfg || {};
    const typeValues = cfg.typeValues || (cfg.numberRpc && cfg.numberRpc.typeValues) || null;
    const reverseTypes = typeValues ? Object.keys(typeValues).reduce((o, k) => { o[typeValues[k]] = k; return o; }, {}) : null;
    const typeVal = t => (typeValues && typeValues[t]) || t;
    const st = { ready: false, reason: 'Memeriksa struktur database…', done: false, table: cfg.table || 'radar_transactions', c: Object.assign({}, cfg.columns || {}),
      rpcName: (cfg.numberRpc && cfg.numberRpc.name) || 'issue_radar_document_number', build: (cfg.numberRpc && cfg.numberRpc.buildArgs) || null,
      diag: { table: null, columns: {}, alts: {}, sampleKeys: null, rpcParams: null, rpcUnknown: [], problems: [], checks: [], unsure: {} } };
    /** Galat asli Supabase dipertahankan (pesan, kode, detail, petunjuk). Tidak diganti pesan lain. */
    const err = (e, extra) => { const x = new Error((e && e.message) || 'Galat Supabase tanpa pesan'); x.code = e && e.code; x.details = e && e.details; x.hint = e && e.hint; x.kat = classify(e); x.original = e; return Object.assign(x, extra || {}); };
    /** Galat yang dilempar (mis. jaringan putus: TypeError "Failed to fetch") disamakan bentuknya dengan {error}. */
    const call = async fn => { try { return await fn(); } catch (e) { return { data: null, error: { message: (e && e.message) || String(e), code: e && e.code, details: e && e.details, hint: e && e.hint } }; } };
    let initP = null;

    async function discover() {
      const d = st.diag; d.problems = []; d.checks = []; d.columns = {}; d.alts = {}; d.unsure = {};
      const check = (name, status, kat, detail) => { d.checks.push({ name, status, kat: kat || '', detail: detail || '' }); if (status !== 'ok') d.problems.push(`${name}: ${detail || status}${kat ? ' [' + KAT[kat] + ']' : ''}`); };
      // --- tabel transaksi (hanya SELECT)
      const probe = await call(() => sb.from(st.table).select('*').limit(1));
      if (probe.error) { d.table = false; const k = classify(probe.error); check(`Tabel ${st.table} dapat dibaca`, 'gagal', k, probe.error.message + (probe.error.code ? ` [kode ${probe.error.code}]` : '')); }
      else {
        d.table = true; const row = (probe.data || [])[0]; d.sampleKeys = row ? Object.keys(row) : null;
        check(`Tabel ${st.table} dapat dibaca`, 'ok', '', row ? 'ada baris contoh milik Anda' : 'tidak ada baris yang terlihat (kosong atau disaring RLS); kolom dicek lewat query SELECT');
        const roles = Object.keys(COL_CANDIDATES);
        // Jalur cepat tanpa baris contoh: satu SELECT atas semua kolom bernama baku. Berhasil => semuanya terkonfirmasi sekaligus.
        let fast = null;
        if (!row) {
          const want = roles.filter(r => !st.c[r]), cols = want.map(r => COL_CANDIDATES[r][0]);
          if (want.length) { const q = await call(() => sb.from(st.table).select(cols.join(',')).limit(1)); if (!q.error) fast = want; }
        }
        for (const role of roles) {
          const required = MAP_KEYS.includes(role);
          if (st.c[role]) { d.columns[role] = st.c[role]; check(`Kolom ${role}`, 'ok', '', st.c[role] + ' (dari config)'); continue; }
          if (fast && fast.includes(role)) { st.c[role] = COL_CANDIDATES[role][0]; d.columns[role] = st.c[role]; check(`Kolom ${role}`, 'ok', '', st.c[role]); continue; }
          let res; // tiap kandidat: 'ada' | 'tidak' | 'tak-pasti'
          if (row) res = COL_CANDIDATES[role].map(k => (k in row ? ['ada'] : ['tidak']));
          else res = await Promise.all(COL_CANDIDATES[role].map(k => call(() => sb.from(st.table).select(k).limit(1)).then(r => (!r.error ? ['ada'] : classify(r.error) === 'struktur-kolom' ? ['tidak'] : ['tak-pasti', classify(r.error), r.error.message]))));
          const present = COL_CANDIDATES[role].filter((k, i) => res[i][0] === 'ada'), unsure = res.find(x => x[0] === 'tak-pasti');
          if (present.length) { st.c[role] = present[0]; d.columns[role] = present[0]; if (present.length > 1) d.alts[role] = present; check(`Kolom ${role}`, 'ok', '', present[0] + (present.length > 1 ? ` (kandidat lain: ${present.slice(1).join(', ')})` : '')); }
          else if (unsure && !required) { /* kolom opsional tak terbaca: diabaikan */ }
          else if (unsure) { d.unsure[role] = true; check(`Kolom ${role}`, 'tak-pasti', unsure[1], 'tidak dapat dipastikan ada atau tidak: ' + unsure[2]); }
          else if (required) check(`Kolom ${role}`, 'gagal', 'struktur-kolom', 'tidak ada kolom yang cocok dengan kandidat ' + COL_CANDIDATES[role].join(', ') + (d.sampleKeys ? '. Kolom terbaca: ' + d.sampleKeys.join(', ') : ''));
        }
        if (row && st.c.payload && typeof row[st.c.payload] === 'string') st.payloadAsText = true;
      }
      // --- RPC nomor dokumen. Pemeriksaan tidak boleh menerbitkan nomor: request_key sengaja bukan UUID, sehingga Postgres
      //     menolak argumen (22P02) SEBELUM isi fungsi dijalankan. Galat itu membuktikan nama + tipe parameter cocok.
      if (!st.build) {
        const r = await call(() => sb.rpc(st.rpcName, { p_document_type: '__radar_probe__', p_transaction_date: '1900-01-01', p_request_key: 'bukan-uuid' }));
        const raw = r.error ? r.error.message + (r.error.code ? ` [kode ${r.error.code}]` : '') : '';
        if (r.error && (r.error.code === '22P02' || /invalid input syntax for type uuid/i.test(r.error.message))) {
          st.build = doc => ({ p_document_type: typeVal(doc.type), p_transaction_date: doc.date || todayISO(), p_request_key: isUuid(doc.requestKey) ? doc.requestKey : newUuid() });
          d.rpcParams = ['p_document_type', 'p_transaction_date', 'p_request_key'];
          check(`RPC ${st.rpcName}`, 'ok', '', 'signature terkonfirmasi: p_document_type, p_transaction_date, p_request_key (diuji dengan request_key tidak valid, tidak ada nomor terbit)');
        } else if (!r.error) check(`RPC ${st.rpcName}`, 'tak-pasti', '', 'merespons panggilan uji dengan argumen tidak valid; pemetaan parameter tidak dapat dipastikan');
        else {
          const params = parseRpcParams({ hint: r.error.hint }, st.rpcName); d.rpcParams = params; // hanya hint: pesan galat memuat parameter yang KITA coba, bukan yang asli
          if (params === null) check(`RPC ${st.rpcName}`, 'gagal', classify(r.error), 'galat server: ' + raw);
          else { const ab = rpcArgBuilder(params, { userId, orgId, typeValues }); d.rpcUnknown = ab.unknown;
            if (ab.unknown.length) check(`RPC ${st.rpcName}`, 'gagal', 'struktur-kolom', `signature di server berbeda dari yang diharapkan: (${params.join(', ') || 'tanpa parameter'}); belum dikenali: ${ab.unknown.join(', ')}. Isi RADAR_CONFIG.nota.numberRpc.buildArgs`);
            else { st.build = ab.build; check(`RPC ${st.rpcName}`, 'ok', '', 'parameter dikenali dari server: ' + (params.join(', ') || 'tanpa parameter')); } }
        }
      } else { d.rpcParams = ['(buildArgs dari config)']; check(`RPC ${st.rpcName}`, 'ok', '', 'buildArgs dari config'); }
      const req = MAP_KEYS.every(k => st.c[k]);
      st.ready = d.table === true && req && !!st.build && d.problems.length === 0; st.done = true;
      st.reason = st.ready ? '' : (d.problems.join(' • ') || 'Pemeriksaan belum lengkap.');
    }
    const api = {
      kind: 'supabase', simulated: false, label: 'Supabase: tabel ' + st.table,
      get ready() { return st.ready; }, get reason() { return st.reason; }, get done() { return st.done; }, get diag() { return st.diag; },
      get canNumber() { return !!st.build; }, get mapping() { return Object.assign({}, st.c); },
      init(force) { if (!initP || force) initP = discover().catch(e => { st.ready = false; st.done = true; st.reason = 'Pemeriksaan database gagal: ' + fmtErr(e); }); return initP; },
      /** Nomor resmi dari RPC global yang sudah ada. Dipakai ulang jika sudah ada di dokumen. request_key membuat percobaan ulang aman (nomor sama). */
      async issue(doc) {
        if (doc.number) return doc.number;
        if (!st.build) throw new Error('rpc_unmapped');
        const r = await call(() => sb.rpc(st.rpcName, st.build(doc))); if (r.error) throw err(r.error);
        const v = r.data; return typeof v === 'string' ? v : (v && (v.number || v.doc_no || v.document_number)) || (Array.isArray(v) && v[0] && (typeof v[0] === 'string' ? v[0] : Object.values(v[0])[0])) || String(v);
      },
      /** Baris tabel -> dokumen UI. Memakai document_data bila valid; nota lama (tanpa/bentuk lain) dibangun dari kolom biasa. */
      fromRow(r) {
        const c = st.c; let p = c.payload ? jsonOf(r[c.payload]) : null; p = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
        const base = docFromColumns(r, c, reverseTypes), good = TYPES[p.type] && Array.isArray(p.items);
        const doc = good ? Object.assign(base, p, { legacy: undefined }) : base;
        return Object.assign(doc, { id: r.id != null ? String(r.id) : (p.id || uid()), number: (c.docNo && r[c.docNo]) || doc.number || '', createdAt: (c.createdAt && r[c.createdAt]) || r.created_at || p.createdAt });
      },
      async list() {
        const r = await call(() => { let q = sb.from(st.table).select('*').eq(st.c.owner || 'user_id', userId); if (st.c.createdAt && q.order) q = q.order(st.c.createdAt, { ascending: false }); return q.limit(2000); }); if (r.error) throw err(r.error); return (r.data || []).map(api.fromRow);
      },
      /** Baris yang ditulis ke tabel. Hanya kolom yang terkonfirmasi ada; kolom status/kode verifikasi dibiarkan ke default database. */
      row(doc, number, meta) {
        const c = st.c, cc = calc(doc), m = meta || {}, sv = cfg.statusValues || {}, o = {}; const set = (role, v) => { if (c[role]) o[c[role]] = v; };
        const payload = Object.assign({}, doc, { number });
        if (number) set('docNo', number); set('docType', typeVal(doc.type)); set('total', cc.total);
        set('payload', st.payloadAsText ? JSON.stringify(payload) : payload);
        set('businessName', String(m.businessName || '').trim()); set('customerName', String(doc.customer && doc.customer.name || '').trim() || 'Pelanggan umum');
        set('txDate', doc.date); set('dueDate', doc.dueDate || null); set('items', doc.items || []);
        set('subtotal', cc.subtotal); set('discount', cc.discount); set('additionalFee', cc.extras); set('amountPaid', cc.paid); set('notes', doc.notes || '');
        if (sv.payment && sv.payment[cc.status] != null) set('paymentStatus', sv.payment[cc.status]);
        if (sv.document != null) set('documentStatus', sv.document);
        return o;
      },
      async save(doc, meta) {
        const number = await api.issue(doc);
        const row = Object.assign(api.row(doc, number, meta), { [st.c.owner]: userId });
        const ins = await call(() => sb.from(st.table).insert(row).select().single());
        if (ins.error) throw err(ins.error, { issuedNumber: number }); // nomor sudah terbit: pakai ulang saat mencoba lagi (request_key sama)
        return api.fromRow(ins.data);
      },
      /** Ubah dokumen tersimpan milik sendiri. Hanya berhasil jika RLS memperbolehkan UPDATE; kalau tidak, error update_not_allowed. */
      async update(id, doc, meta) {
        const row = api.row(doc, doc.number, meta);
        const r = await call(() => sb.from(st.table).update(row).eq('id', id).eq(st.c.owner, userId).select());
        if (r.error) throw err(r.error);
        if (!r.data || !r.data.length) throw new Error('update_not_allowed');
        return api.fromRow(r.data[0]);
      } };
    return api;
  }

  /* ======================= Bagian 3: UI ======================= */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const S = { key: '', sub: 'dash', setTab: 'usaha', data: null, draft: null, viewing: null, step: 'isi', errors: [], history: [], loaded: false, loading: false, cloudErr: '',
    q: '', fType: '', fStatus: '', from: '', to: '', edit: null, busy: false, ctx: null };
  const ctxOk = () => S.ctx;
  const premium = () => (S.ctx ? S.ctx.premium : null);
  const cloud = () => S.ctx && S.ctx.cloud;
  const rerender = () => S.ctx && S.ctx.rerender();
  const toast = (m, e) => S.ctx && S.ctx.toast(m, e);
  const persist = () => { if (S.ctx) { S.data.draft = S.draft; Local.save(S.ctx.orgId, S.data); } };

  const ICON = { nota: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', invoice: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3', kuitansi: 'M3 7h18v10H3zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', tanda_terima: 'M4 12l5 5L20 6' };
  const ico = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;

  const AUDIT_SQL = `-- BACA-SAJA: aman dijalankan di Supabase SQL Editor. Tidak mengubah apa pun.
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema='public' and table_name in ('profiles','subscriptions','payment_logs','radar_transactions','radar_document_counters','radar_document_numbers')
order by table_name, ordinal_position;

select schemaname, tablename, policyname, cmd, roles, qual, with_check from pg_policies where schemaname='public' order by tablename, policyname;

select p.proname, pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as returns, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='issue_radar_document_number';

select conrelid::regclass as tabel, conname, pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace and contype in ('f','u','c');`;
  function reportJson() {
    const cl = cloud(), d = cl && cl.diag || {}, pi = S.ctx && S.ctx.premiumInfo || null;
    return JSON.stringify({ dibuat: new Date().toISOString(), mapping: cl && cl.mapping, tabelDapatDibaca: d.table, kolomTerbacaDariBaris: d.sampleKeys, kandidatGanda: d.alts, rpcParams: d.rpcParams, rpcTakDikenali: d.rpcUnknown,
      pemeriksaan: d.checks, cloudSiap: !!(cl && cl.ready), premium: pi }, null, 2);
  }
  function resetFor(ctx) {
    const key = [ctx.orgId, ctx.mode, ctx.userId].join('|');
    if (S.key === key) return;
    S.key = key; S.data = Local.load(ctx.orgId); S.draft = S.data.draft; S.viewing = null; S.step = 'isi'; S.errors = [];
    S.history = []; S.loaded = false; S.loading = false; S.cloudErr = ''; S.edit = null;
    S.editId = null; if (ctx.cloud && ctx.cloud.init) ctx.cloud.init().then(() => rerender());
    const t = new Date(), first = new Date(t.getFullYear(), t.getMonth(), 1);
    S.from = todayISO(first); S.to = todayISO(t);
  }
  function loadHistory(force) {
    if (premium() !== true || !cloud() || !cloud().ready || S.loading || (S.loaded && !force)) return;
    S.loading = true; S.cloudErr = '';
    cloud().list().then(l => { S.history = l; }).catch(e => { S.cloudErr = fmtErr(e) || 'Gagal memuat riwayat'; }).then(() => { S.loading = false; S.loaded = true; rerender(); });
  }

  /* ---- render dokumen (preview + cetak) ---- */
  function renderDocument(doc, profile) {
    const t = TYPES[doc.type], c = calc(doc), p = profile || {}, cust = doc.customer || {};
    const items = (doc.items || []).filter(it => !isBlankItem(it));
    const bizName = String(doc.businessName || '').trim() || p.name || (S.ctx && S.ctx.orgName) || 'Nama usaha belum diisi';
    const biz = `<div class="doc-biz"><strong>${esc(bizName)}</strong>${p.address ? `<div>${esc(p.address)}</div>` : ''}${p.phone || p.email ? `<div>${esc([p.phone, p.email].filter(Boolean).join(' · '))}</div>` : ''}</div>`;
    const head = `<header class="doc-head">${biz}<div class="doc-title"><h2>${t.title}</h2><div class="doc-no">${esc(doc.number || 'Belum bernomor')}</div><div>Tanggal terbit: ${fmtDate(doc.date)}</div>${doc.type === 'invoice' && c.status !== 'lunas' ? `<div class="doc-due"><b>Jatuh tempo:</b> ${doc.dueDate ? fmtDate(doc.dueDate) : 'Belum ditentukan'}</div>` : ''}</div></header>`;
    const recipientLabel = doc.type === 'kuitansi' ? 'Diterima dari' : doc.type === 'tanda_terima' ? 'Diserahkan oleh' : 'Ditagihkan kepada';
    const custBlock = `<section class="doc-meta"><div><span>${recipientLabel}</span><strong>${esc(cust.name || 'Pelanggan umum')}</strong>${cust.address ? `<div>${esc(cust.address)}</div>` : ''}${cust.phone ? `<div>${esc(cust.phone)}</div>` : ''}</div>${t.hasPrice && doc.type !== 'kuitansi' ? `<div class="doc-stamp ${c.status}">${STATUS[c.status]}</div>` : ''}</section>`;
    const rows = items.map((it, i) => t.hasPrice
      ? `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td class="r">${esc(it.qty)}</td><td>${esc(it.unit || '—')}</td><td class="r">${fmtRpD(it.price)}</td><td class="r">${fmtRp(Math.round(num(it.qty) * num(it.price)))}</td></tr>`
      : `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td class="r">${esc(it.qty)}</td><td>${esc(it.unit || '—')}</td></tr>`).join('');
    const table = t.hasPrice
      ? `<table class="doc-items"><thead><tr><th>No</th><th>${doc.type === 'kuitansi' ? 'Rincian pembayaran' : 'Barang / jasa'}</th><th class="r">Jumlah</th><th>Satuan</th><th class="r">Harga satuan</th><th class="r">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<table class="doc-items"><thead><tr><th>No</th><th>Barang / dokumen yang diterima</th><th class="r">Jumlah</th><th>Satuan</th></tr></thead><tbody>${rows}</tbody></table>`;
    const totals = !t.hasPrice ? '' : `<table class="doc-totals"><tr><td>Subtotal</td><td class="r">${fmtRp(c.subtotal)}</td></tr>${c.discount ? `<tr><td>Diskon${doc.discount.type === 'percent' ? ' (' + num(doc.discount.value) + '%)' : ''}</td><td class="r">- ${fmtRp(c.discount)}</td></tr>` : ''}${(doc.charges || []).filter(x => num(x.amount) > 0).map(x => `<tr><td>${esc(x.label || 'Biaya tambahan')}</td><td class="r">${fmtRp(x.amount)}</td></tr>`).join('')}<tr class="grand"><td>Total tagihan</td><td class="r">${fmtRp(c.total)}</td></tr>${doc.type !== 'kuitansi' && c.status !== 'belum' ? `<tr><td>Sudah dibayar${doc.method ? ' (' + esc(doc.method) + ')' : ''}</td><td class="r">${fmtRp(c.paid)}</td></tr>` : ''}${doc.type !== 'kuitansi' && c.balance > 0 ? `<tr class="due"><td>Sisa yang harus dibayar</td><td class="r">${fmtRp(c.balance)}</td></tr>` : ''}</table>`;
    const sign = (a, b) => `<div class="doc-sign"><div><span>${a}</span><i></i><b>${esc(p.signer || '')}</b></div><div><span>${b}</span><i></i><b>${doc.type === 'tanda_terima' || doc.type === 'kuitansi' ? esc(cust.name || '') : ''}</b></div></div>`;
    let body;
    if (doc.type === 'kuitansi') {
      const words = terbilang(c.total);
      body = `<div class="doc-kw"><div><span>Telah diterima dari</span><strong>${esc(cust.name || '')}</strong></div><div><span>Uang sejumlah</span><em>${esc(words.charAt(0).toUpperCase() + words.slice(1))}</em></div><div><span>Untuk pembayaran</span><strong>${esc(doc.forPayment || items.map(i => i.name).join(', '))}</strong></div></div>${table}${totals}<div class="doc-amount">${fmtRp(c.total)}</div><div class="doc-notes">Kuitansi ini merupakan bukti penerimaan pembayaran sesuai rincian di atas.</div>${sign('Penerima uang,', 'Pembayar,')}`;
    } else if (doc.type === 'tanda_terima') {
      body = `${table}${doc.notes ? `<div class="doc-notes"><b>Catatan / kondisi barang:</b> ${esc(doc.notes)}</div>` : ''}<div class="doc-notes">Pemberi menyatakan telah menyerahkan dan penerima menyatakan telah menerima barang/dokumen sesuai jumlah dan satuan di atas.</div>${sign('Yang menerima,', 'Yang menyerahkan,')}`;
    } else {
      body = `${table}${totals}${doc.type === 'invoice' && c.status !== 'lunas' ? `<div class="doc-notes"><b>Ketentuan pembayaran:</b> Mohon melakukan pembayaran paling lambat ${doc.dueDate ? fmtDate(doc.dueDate) : 'sesuai kesepakatan'}.</div>` : ''}${doc.notes ? `<div class="doc-notes"><b>Catatan:</b> ${esc(doc.notes)}</div>` : ''}${p.bank ? `<div class="doc-notes"><b>Informasi pembayaran:</b> ${esc(p.bank)}</div>` : ''}${sign('Hormat kami,', 'Penerima,')}`;
    }
    return `<article class="doc">${head}${custBlock}${body}${p.footer ? `<footer class="doc-foot">${esc(p.footer)}</footer>` : ''}</article>`;
  }

  /* ---- cetak / simpan PDF: render ke #nota-print, lalu dialog cetak peramban (pilih "Simpan sebagai PDF") ---- */
  function mountPrint(doc) {
    unmountPrint();
    const el = document.createElement('div'); el.id = 'nota-print'; el.innerHTML = renderDocument(doc, S.data && S.data.profile);
    document.body.appendChild(el); document.body.classList.add('printing'); return el;
  }
  function unmountPrint() { const e = document.getElementById('nota-print'); if (e) e.remove(); document.body.classList.remove('printing'); }
  function printDoc(doc) {
    mountPrint(doc);
    const done = () => { unmountPrint(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { try { window.print(); } catch (e) { done(); } }, 60);
  }

  /* ---- potongan view ---- */
  const lock = (what, why) => `<div class="empty"><div class="picon">${ico('invoice')}</div><h3>${esc(what)} khusus Premium</h3><p>${esc(why)}</p></div>`;
  function premiumBadge() { const p = premium(); return p === true ? '<span class="badge live">Premium aktif</span>' : p === false ? '<span class="badge">Gratis</span>' : '<span class="badge warn">Status Premium belum terbaca</span>'; }
  function cloudGate() { // null jika siap, selain itu HTML penjelasan
    const p = premium();
    if (p === null) return lock('Riwayat dan laporan cloud', 'Status Premium Radar Nota belum dapat dibaca (pemetaan kolom langganan belum diisi atau Anda belum masuk dengan Supabase).');
    if (p === false) return lock('Riwayat cloud, laporan, dan ekspor CSV', 'Fitur ini aktif untuk pengguna Premium. Anda tetap dapat membuat, melihat, dan mencetak dokumen secara gratis.');
    const cl = cloud(); if (cl && !cl.done) return '<div class="notice info">Memeriksa struktur database…</div>';
    if (!cl || !cl.ready) return `<div class="notice warn">Penyimpanan cloud belum aktif karena pemeriksaan database belum lengkap. Buka Pengaturan → Koneksi data untuk detailnya.<br><span class="faint" style="font-size:.8rem">${esc((cl && cl.reason) || 'tidak tersedia')}</span></div>`;
    return null;
  }
  const typeCards = () => Object.keys(TYPES).map(k => `<button class="card ptile" style="text-align:left;cursor:pointer" data-n="start" data-type="${k}"><span class="picon">${ico(k)}</span><div><h3>${TYPES[k].label}</h3><p class="muted" style="font-size:.88rem;margin-top:4px">${TYPES[k].desc}</p></div></button>`).join('');

  function dashView() {
    const gate = cloudGate(); let kpi = '', recent = '';
    if (gate === null) {
      loadHistory();
      const now = todayISO().slice(0, 7), mine = S.history.filter(d => String(d.date).startsWith(now)), rep = buildReport(S.history, {}), mrep = buildReport(mine, {});
      kpi = `<div class="grid g4"><div class="card kpi"><div class="label">Dokumen bulan ini</div><div class="value">${mine.length}</div></div><div class="card kpi"><div class="label">Penjualan bulan ini</div><div class="value">${fmtRp(mrep.sales.total)}</div></div><div class="card kpi"><div class="label">Piutang (belum dibayar)</div><div class="value">${fmtRp(rep.sales.outstanding)}</div></div><div class="card kpi"><div class="label">Total dokumen tersimpan</div><div class="value">${S.history.length}</div></div></div>`;
      recent = `<section class="card"><div class="row between"><h2>Dokumen terbaru</h2><button class="btn ghost sm" data-n="sub" data-s="history">Semua riwayat</button></div>${S.loading ? '<p class="muted" style="margin-top:8px">Memuat…</p>' : S.history.length ? `<div class="stack" style="margin-top:10px">${S.history.slice(0, 5).map(d => `<div class="row between"><span><b>${esc(d.number || '—')}</b> · ${esc((d.customer && d.customer.name) || 'Pelanggan umum')}</span><span class="mono">${fmtRp(calc(d).total)}</span></div>`).join('')}</div>` : '<p class="muted" style="margin-top:8px">Belum ada dokumen tersimpan. Buat dokumen pertama dan simpan ke cloud.</p>'}</section>`;
    } else kpi = gate.replace('class="empty"', 'class="empty" style="padding:22px"');
    const dr = S.draft ? `<div class="notice info row between wrap"><span>Draft ${TYPES[S.draft.type].label} belum selesai.</span><button class="btn sm" data-n="sub" data-s="make">Lanjutkan</button></div>` : '';
    return `<div class="stack" style="gap:14px">${dr}<section><h2 style="margin-bottom:10px">Buat dokumen</h2><div class="grid g4">${typeCards()}</div></section>${kpi}${recent}</div>`;
  }

  const inp = (k, v, o) => { o = o || {}; if (o.t === 'money') { v = moneyToInput(v); o.mode = 'decimal'; } return `<input class="input" ${o.id ? `id="${o.id}"` : ''} data-n="f" data-k="${k}" ${o.t ? `data-t="${o.t}"` : ''} ${o.t === 'money' ? 'data-money="1"' : ''} ${o.list ? `list="${o.list}"` : ''} ${o.look ? 'data-lookup="1"' : ''} ${o.type ? `type="${o.type}"` : 'type="text"'} ${o.mode ? `inputmode="${o.mode}"` : ''} value="${esc(v)}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.al ? `aria-label="${esc(o.al)}"` : ''} autocomplete="off">`; };
  const sel = (k, v, opts, o) => `<select class="select" data-n="f" data-k="${k}" ${o && o.struct ? 'data-struct="1"' : ''} ${o && o.al ? `aria-label="${esc(o.al)}"` : ''}>${opts.map(([val, lab]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
  const field = (label, html, id) => `<div class="field"><label ${id ? `for="${id}"` : ''}>${label}</label>${html}</div>`;
  /** <option> satuan berkelompok. Satuan khusus dari data lama (tidak ada di daftar) tetap ditampilkan dan terpilih, tidak hilang. */
  const unitOptions = v => {
    const current = String(v || ''), known = UNITS.includes(current);
    const o = u => `<option value="${esc(u)}" ${u === current ? 'selected' : ''}>${esc(u)}</option>`;
    return `<option value="" ${current ? '' : 'selected'}>Pilih satuan</option>${current && !known ? `<optgroup label="Satuan tersimpan">${o(current)}</optgroup>` : ''}${UNIT_GROUPS.map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(o).join('')}</optgroup>`).join('')}`;
  };
  const unitSelect = (k, v) => `<select class="select" data-n="f" data-k="${k}" aria-label="Satuan">${unitOptions(v)}</select>`;

  function totalsHtml(d) {
    const c = calc(d), t = TYPES[d.type]; if (!t.hasPrice) return `<div class="muted">Tanda terima tidak memuat harga.</div>`;
    return `<div class="row between"><span class="muted">Subtotal</span><span class="mono">${fmtRp(c.subtotal)}</span></div>${c.discount ? `<div class="row between"><span class="muted">Diskon</span><span class="mono">- ${fmtRp(c.discount)}</span></div>` : ''}${c.extras ? `<div class="row between"><span class="muted">Biaya tambahan</span><span class="mono">${fmtRp(c.extras)}</span></div>` : ''}<div class="row between" style="font-size:1.2rem;font-weight:700"><span>Total</span><span class="mono gradtext">${fmtRp(c.total)}</span></div>${d.type !== 'kuitansi' ? `<div class="row between"><span class="muted">Dibayar</span><span class="mono">${fmtRp(c.paid)}</span></div><div class="row between"><span class="muted">Sisa</span><span class="mono">${fmtRp(c.balance)}</span></div>` : ''}${c.total > 0 ? `<div class="faint" style="font-size:.78rem;margin-top:6px">${esc(terbilang(c.total))}</div>` : ''}`;
  }

  function formView() {
    const d = S.draft, t = TYPES[d.type], c = calc(d), D = S.data;
    const itemRows = d.items.map((it, i) => `<div class="nota-item${t.hasPrice ? '' : ' no-price'}"><div class="field" style="grid-area:n"><label class="sr" for="it-n${i}">Nama barang ${i + 1}</label>${inp(`items.${i}.name`, it.name, { id: 'it-n' + i, list: 'nota-items', look: 1, ph: 'Nama barang / jasa' })}</div>
      <div class="field" style="grid-area:q">${inp(`items.${i}.qty`, it.qty || '', { t: 'dec', mode: 'decimal', al: 'Jumlah', ph: 'Jml' })}</div><div class="field" style="grid-area:u">${unitSelect(`items.${i}.unit`, it.unit)}</div>
      ${t.hasPrice ? `<div class="field" style="grid-area:p">${inp(`items.${i}.price`, it.price || '', { t: 'money', al: 'Harga satuan', ph: 'Harga' })}</div><div class="nota-line mono" style="grid-area:s" data-line="${i}">${fmtRp(c.lines[i] ? c.lines[i].amount : 0)}</div>` : ''}
      <button class="btn ghost danger sm" style="grid-area:x" data-n="rm-item" data-i="${i}" aria-label="Hapus baris ${i + 1}" ${d.items.length < 2 ? 'disabled' : ''}>✕</button></div>`).join('');
    const charges = (d.charges || []).map((ch, i) => `<div class="row" style="gap:8px"><div class="field" style="flex:1">${inp(`charges.${i}.label`, ch.label, { al: 'Nama biaya', ph: 'Mis. ongkir' })}</div><div class="field" style="width:140px">${inp(`charges.${i}.amount`, ch.amount || '', { t: 'money', al: 'Nominal biaya', ph: 'Rp' })}</div><button class="btn ghost danger sm" data-n="rm-charge" data-i="${i}" aria-label="Hapus biaya">✕</button></div>`).join('');
    const pay = t.hasPrice && d.type !== 'kuitansi' ? `<div class="card stack"><h3>Pembayaran</h3><div class="form-row">${field('Status pembayaran', sel('status', d.status, Object.entries(STATUS), { struct: 1 }))}${d.status === 'sebagian' ? field('Jumlah dibayar (Rp)', inp('paid', d.paid || '', { t: 'money' })) : ''}${d.status !== 'belum' ? field('Metode', sel('method', d.method, METHODS.map(m => [m, m]))) : ''}</div></div>` : '';
    const disc = t.hasPrice ? `<div class="card stack"><h3>Diskon dan biaya tambahan</h3><div class="row" style="gap:8px"><div class="field" style="width:150px">${sel('discount.type', d.discount.type, [['amount', 'Diskon (Rp)'], ['percent', 'Diskon (%)']], { struct: 1, al: 'Jenis diskon' })}</div><div class="field" style="flex:1">${inp('discount.value', d.discount.value || '', d.discount.type === 'percent' ? { t: 'dec', mode: 'decimal', al: 'Nilai diskon', ph: '0' } : { t: 'money', al: 'Nilai diskon', ph: '0' })}</div></div>${charges}<button class="btn sm" data-n="add-charge" ${(d.charges || []).length >= 5 ? 'disabled' : ''}>+ Biaya tambahan</button></div>` : '';
    return `<div class="stack" style="gap:14px">
      ${S.errors.length ? `<div class="notice warn" role="alert"><b>Periksa kembali:</b><ul style="margin:6px 0 0;padding-left:18px">${S.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      <div class="card stack"><div class="row between wrap"><h3>${t.label}</h3><span class="badge vio">${S.editId ? 'Mengubah ' : ''}${esc(d.number || 'Nomor terbit saat cetak / simpan')}</span></div>
        <div class="form-row">${d.type !== 'invoice' ? field('Nama / nama usaha', inp('businessName', d.businessName, { id: 'f-bn', ph: 'Nama atau nama usaha penerbit dokumen' }), 'f-bn') : ''}${field('Tanggal', inp('date', d.date, { id: 'f-date', type: 'date' }), 'f-date')}${d.type === 'invoice' ? field('Jatuh tempo', inp('dueDate', d.dueDate, { id: 'f-due', type: 'date' }), 'f-due') : ''}</div></div>
      <div class="card stack"><h3>${d.type === 'kuitansi' || d.type === 'tanda_terima' ? 'Diterima dari' : 'Pelanggan'}</h3>${field('Nama', inp('customer.name', d.customer.name, { id: 'f-cn', list: 'nota-customers', look: 2, ph: d.type === 'nota' ? 'Kosongkan untuk pelanggan umum' : 'Nama pelanggan' }), 'f-cn')}<div class="form-row">${field('Alamat', inp('customer.address', d.customer.address, { id: 'f-ca' }), 'f-ca')}${field('Telepon', inp('customer.phone', d.customer.phone, { id: 'f-cp', mode: 'tel' }), 'f-cp')}</div></div>
      <div class="card stack"><h3>${d.type === 'tanda_terima' ? 'Barang diterima' : d.type === 'kuitansi' ? 'Rincian pembayaran' : 'Barang dan jasa'}</h3>${itemRows}<button class="btn sm" data-n="add-item">+ Tambah baris</button>${d.type === 'kuitansi' ? field('Untuk pembayaran (opsional)', inp('forPayment', d.forPayment, { id: 'f-fp', ph: 'Kosongkan untuk memakai nama barang' }), 'f-fp') : ''}</div>
      ${disc}${pay}
      <div class="card stack">${field('Catatan', `<textarea class="input" style="min-height:70px;padding:10px 14px;color:inherit;font:inherit" data-n="f" data-k="notes" aria-label="Catatan">${esc(d.notes)}</textarea>`)}</div>
      <div class="card" id="nota-totals">${totalsHtml(d)}</div>
      <datalist id="nota-items">${D.items.map(i => `<option value="${esc(i.name)}">`).join('')}</datalist><datalist id="nota-customers">${D.customers.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
      ${actionBar(d)}</div>`;
  }

  function actionBar(d) {
    const p = premium(), canSave = p === true;
    return `<div class="row wrap nota-actions"><button class="btn" data-n="preview">Preview</button><button class="btn" data-n="print">Cetak / Simpan PDF</button>
      <button class="btn primary" data-n="save" ${canSave ? '' : 'disabled'} ${canSave ? '' : 'title="Penyimpanan cloud khusus Premium"'}>Simpan ke cloud</button><button class="btn" data-n="wa">Kirim WhatsApp</button>${S.editId ? '<button class="btn" data-n="save-new" ' + (canSave ? '' : 'disabled') + '>Simpan sebagai dokumen baru</button>' : ''}<button class="btn ghost danger" data-n="discard">Buang draft</button></div>
      <p class="faint" style="font-size:.78rem">WhatsApp membuka pesan berisi ringkasan dokumen. Untuk melampirkan PDF, simpan PDF lalu kirim manual.</p>
      ${canSave ? '' : `<p class="faint" style="font-size:.82rem">${p === false ? 'Penyimpanan cloud aktif untuk Premium. Cetak/PDF tetap gratis.' : 'Status Premium belum terbaca, penyimpanan cloud dinonaktifkan.'}</p>`}${cloud() && cloud().simulated && canSave ? `<p class="faint" style="font-size:.82rem">${esc(cloud().label)}.</p>` : ''}`;
  }

  function makeView() {
    if (S.viewing) {
      const d = S.viewing;
      return `<div class="stack" style="gap:14px"><div class="row wrap nota-actions"><button class="btn ghost" data-n="back">← Kembali</button><button class="btn primary" data-n="print-view">Cetak / Simpan PDF</button><button class="btn" data-n="wa-view">Kirim WhatsApp</button>${premium() === true ? '<button class="btn" data-n="edit-saved">Ubah</button>' : ''}<button class="btn" data-n="dup" data-id="${esc(d.id)}">Duplikat sebagai draft</button></div><div class="paper-wrap">${renderDocument(d, S.data.profile)}</div></div>`;
    }
    if (!S.draft) return `<div class="stack" style="gap:14px"><h2>Pilih jenis dokumen</h2><div class="grid g4">${typeCards()}</div></div>`;
    const tabs = `<div class="tabs" role="tablist"><button role="tab" aria-selected="${S.step === 'isi'}" data-n="step" data-s="isi">Isi dokumen</button><button role="tab" aria-selected="${S.step === 'preview'}" data-n="step" data-s="preview">Preview</button></div>`;
    if (S.step === 'preview') return `${tabs}<div class="stack" style="gap:14px"><div class="row between"><span class="muted" style="font-size:.85rem">Pratinjau dokumen</span><button class="btn ghost sm" data-n="close-preview" aria-label="Tutup preview" title="Tutup preview">✕ Tutup</button></div><div class="paper-wrap">${renderDocument(cleanDoc(S.draft), S.data.profile)}</div>${actionBar(S.draft)}</div>`;
    return tabs + formView();
  }

  function listHtml() {
    const docs = filterDocs(searchDocs(S.history, S.q), { type: S.fType, status: S.fStatus });
    if (!docs.length) return `<div class="empty"><div class="picon">${ico('nota')}</div><h3>${S.history.length ? 'Tidak ada hasil' : 'Belum ada dokumen'}</h3><p>${S.history.length ? 'Ubah kata kunci atau filter.' : 'Dokumen yang disimpan ke cloud akan muncul di sini.'}</p></div>`;
    return `<div class="card"><div class="muted" style="font-size:.82rem;margin-bottom:6px">${docs.length} dokumen</div><table class="t"><thead><tr><th>Dokumen</th><th>Tanggal</th><th>Pelanggan</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${docs.map(d => { const c = calc(d); return `<tr><td class="who"><div><b>${esc(d.number || '—')}</b><div class="muted" style="font-size:.8rem">${TYPES[d.type].label}</div></div></td><td data-label="Tanggal">${fmtDate(d.date)}</td><td data-label="Pelanggan">${esc((d.customer && d.customer.name) || 'Pelanggan umum')}</td><td data-label="Total" class="mono">${fmtRp(c.total)}</td><td data-label="Status">${TYPES[d.type].hasPrice && d.type !== 'kuitansi' ? `<span class="badge ${c.status === 'lunas' ? 'live' : c.status === 'sebagian' ? 'warn' : 'bad'}">${STATUS[c.status]}</span>` : '<span class="badge">—</span>'}</td><td class="actions"><button class="btn sm" data-n="view" data-id="${esc(d.id)}">Lihat</button></td></tr>`; }).join('')}</tbody></table></div>`;
  }
  function historyView() {
    const g = cloudGate(); if (g !== null) return g;
    loadHistory();
    return `<div class="stack" style="gap:14px">${S.cloudErr ? `<div class="notice warn">Gagal memuat riwayat: ${esc(S.cloudErr)} <button class="btn sm" data-n="reload">Coba lagi</button></div>` : ''}
      <div class="card"><div class="form-row" style="grid-template-columns:1fr"><div class="field"><label for="n-q">Cari transaksi</label><input id="n-q" class="input" data-n="q" type="search" placeholder="Nomor, pelanggan, barang, catatan…" value="${esc(S.q)}" autocomplete="off"></div>
      <div class="row wrap" style="gap:8px"><select class="select" style="flex:1;min-width:140px" data-n="ftype" aria-label="Filter jenis"><option value="">Semua jenis</option>${Object.keys(TYPES).map(k => `<option value="${k}" ${S.fType === k ? 'selected' : ''}>${TYPES[k].label}</option>`).join('')}</select><select class="select" style="flex:1;min-width:140px" data-n="fstatus" aria-label="Filter status"><option value="">Semua status</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${S.fStatus === k ? 'selected' : ''}>${v}</option>`).join('')}</select><button class="btn" data-n="csv-list">Ekspor CSV</button></div></div></div>
      ${S.loading ? '<p class="muted">Memuat riwayat…</p>' : ''}<div id="nota-list">${listHtml()}</div></div>`;
  }

  function reportView() {
    const g = cloudGate(); if (g !== null) return g;
    loadHistory(); const r = buildReport(S.history, { from: S.from, to: S.to });
    return `<div class="stack" style="gap:14px"><div class="card"><div class="form-row cols" style="grid-template-columns:1fr 1fr auto"><div class="field"><label for="r-from">Dari</label><input id="r-from" class="input" type="date" data-n="rfrom" value="${esc(S.from)}"></div><div class="field"><label for="r-to">Sampai</label><input id="r-to" class="input" type="date" data-n="rto" value="${esc(S.to)}"></div><button class="btn primary" data-n="csv-report">Ekspor CSV</button></div></div>
      <div class="grid g4"><div class="card kpi"><div class="label">Dokumen</div><div class="value">${r.count}</div></div><div class="card kpi"><div class="label">Penjualan (nota + invoice)</div><div class="value">${fmtRp(r.sales.total)}</div></div><div class="card kpi"><div class="label">Sudah dibayar</div><div class="value">${fmtRp(r.sales.paid)}</div></div><div class="card kpi"><div class="label">Piutang</div><div class="value">${fmtRp(r.sales.outstanding)}</div></div></div>
      <div class="notice">Kuitansi dihitung terpisah (${r.receipts.count} dokumen, ${fmtRp(r.receipts.total)}) agar tidak menggandakan penjualan dari invoice yang sama. Tanda terima tidak bernilai uang.</div>
      <div class="grid g2"><section class="card"><h3>Per bulan</h3>${r.byMonth.length ? `<table class="t" style="margin-top:8px"><thead><tr><th>Bulan</th><th>Dokumen</th><th>Penjualan</th></tr></thead><tbody>${r.byMonth.map(m => `<tr><td>${esc(m.month)}</td><td data-label="Dokumen">${m.count}</td><td data-label="Penjualan" class="mono">${fmtRp(m.total)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin-top:8px">Tidak ada data pada rentang ini.</p>'}</section>
      <section class="card"><h3>Pelanggan teratas</h3>${r.topCustomers.length ? `<table class="t" style="margin-top:8px"><tbody>${r.topCustomers.map(c => `<tr><td>${esc(c.name)}</td><td data-label="Dokumen">${c.count}</td><td data-label="Nilai" class="mono">${fmtRp(c.total)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin-top:8px">Tidak ada data.</p>'}</section></div>
      <section class="card"><h3>Belum lunas</h3>${r.outstandingDocs.length ? `<table class="t" style="margin-top:8px"><thead><tr><th>Dokumen</th><th>Pelanggan</th><th>Sisa</th></tr></thead><tbody>${r.outstandingDocs.slice(0, 10).map(o => `<tr><td>${esc(o.number || '—')}</td><td data-label="Pelanggan">${esc(o.customer)}</td><td data-label="Sisa" class="mono">${fmtRp(o.balance)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted" style="margin-top:8px">Tidak ada tagihan tertunda pada rentang ini.</p>'}</section></div>`;
  }

  function settingsView() {
    const D = S.data, P = D.profile, tabs = [['usaha', 'Identitas usaha'], ['pelanggan', 'Pelanggan'], ['barang', 'Barang dan jasa'], ['db', 'Koneksi data']];
    const tabHtml = `<div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${S.setTab === k}" data-n="settab" data-s="${k}">${l}</button>`).join('')}</div>`;
    const note = '<p class="faint" style="font-size:.8rem">Disimpan di perangkat ini (per organisasi). Belum disinkronkan ke cloud.</p>';
    let body;
    if (S.setTab === 'db') return `${tabHtml}${dbView()}`;
    if (S.setTab === 'usaha') body = `<form class="card stack" data-nform="profile" novalidate>${[['name', 'Nama usaha'], ['address', 'Alamat'], ['phone', 'Telepon'], ['email', 'Email'], ['signer', 'Nama penanda tangan'], ['bank', 'Info pembayaran (rekening / QRIS)'], ['footer', 'Catatan kaki dokumen']].map(([k, l]) => field(l, `<input class="input" id="p-${k}" name="${k}" value="${esc(P[k])}" maxlength="200" autocomplete="off">`, 'p-' + k)).join('')}<button class="btn primary" type="submit">Simpan identitas</button>${note}</form>`;
    else {
      const kind = S.setTab === 'pelanggan' ? 'customers' : 'items', list = D[kind], ed = S.edit && S.edit.kind === kind ? list.find(x => x.id === S.edit.id) : null;
      const f = kind === 'customers' ? [['name', 'Nama'], ['address', 'Alamat'], ['phone', 'Telepon']] : [['name', 'Nama barang / jasa'], ['unit', 'Satuan'], ['price', 'Harga (Rp)']];
      body = `<form class="card stack" data-nform="${kind}" novalidate><h3>${ed ? 'Ubah' : 'Tambah'}</h3>${f.map(([k, l]) => field(l, k === 'unit' ? `<select class="select" id="c-unit" name="unit">${unitOptions(ed ? ed[k] : '')}</select>` : `<input class="input" id="c-${k}" name="${k}" value="${esc(k === 'price' ? moneyToInput(ed ? ed[k] : '') : (ed ? ed[k] : ''))}" ${k === 'price' ? 'inputmode="decimal" data-money="1"' : ''} autocomplete="off">`, 'c-' + k)).join('')}<div class="row"><button class="btn primary" type="submit">${ed ? 'Simpan perubahan' : 'Tambah'}</button>${ed ? '<button class="btn ghost" type="button" data-n="cancel-edit">Batal</button>' : ''}</div></form>
      <div class="card">${list.length ? `<table class="t"><tbody>${list.map(x => `<tr><td class="who"><div><b>${esc(x.name)}</b><div class="muted" style="font-size:.8rem">${kind === 'items' ? esc((x.unit || '') + ' · ' + fmtRpD(x.price)) : esc([x.address, x.phone].filter(Boolean).join(' · '))}</div></div></td><td class="actions"><button class="btn sm" data-n="edit" data-kind="${kind}" data-id="${esc(x.id)}">Ubah</button> <button class="btn sm danger" data-n="del" data-kind="${kind}" data-id="${esc(x.id)}">Hapus</button></td></tr>`).join('')}</tbody></table>` : `<div class="empty" style="border:0"><h3>Belum ada data</h3><p>${kind === 'customers' ? 'Pelanggan yang Anda tambahkan akan muncul sebagai saran saat membuat dokumen.' : 'Barang dan jasa yang Anda tambahkan mengisi harga otomatis saat membuat dokumen.'}</p></div>`}</div>${note}`;
    }
    return `${tabHtml}<div class="stack" style="gap:14px">${body}</div>`;
  }

  function dbView() {
    const cl = cloud(), pi = S.ctx.premiumInfo || null, d = cl && cl.diag;
    if (!cl) return '<div class="notice warn">Tidak ada koneksi database pada sesi ini.</div>';
    const ic = { ok: '✓', gagal: '✕', 'tak-pasti': '?' }, cls = { ok: 'live', gagal: 'warn', 'tak-pasti': 'vio' };
    const head = !cl.done ? '<div class="notice info">Memeriksa struktur database…</div>' : cl.ready
      ? '<div class="notice info"><b>Struktur terbaca lengkap.</b> Penyimpanan cloud diaktifkan untuk akun Premium. Catatan: pembacaan struktur belum membuktikan penulisan berhasil; itu baru teruji saat dokumen pertama disimpan.</div>'
      : '<div class="notice warn"><b>Pemeriksaan belum lengkap, penyimpanan cloud dinonaktifkan.</b> Lihat baris bertanda ✕ atau ? di bawah.</div>';
    const rows = ((d && d.checks) || []).map(c => `<tr><td><span class="badge ${cls[c.status]}">${ic[c.status]}</span></td><td><b>${esc(c.name)}</b><div class="muted" style="font-size:.8rem">${esc(c.detail)}${c.kat ? ' · penyebab: ' + esc(({ koneksi: 'Koneksi', sesi: 'Sesi login', 'struktur-kolom': 'Struktur (kolom/parameter)', 'struktur-tabel': 'Struktur (tabel)', izin: 'Izin akses', rls: 'Kebijakan RLS', lainnya: 'Lainnya' })[c.kat]) : ''}</div></td></tr>`).join('');
    const prem = pi ? `<div class="card stack"><h3>Status Premium (tabel subscriptions)</h3><p class="muted" style="font-size:.88rem">${pi.value === true ? 'Terdeteksi aktif.' : pi.value === false ? 'Tidak ada langganan aktif.' : 'Belum dapat dipastikan.'}${pi.statusColumn ? ' Kolom status: <b>' + esc(pi.statusColumn) + '</b>.' : ''}${pi.endColumn ? ' Kolom akhir masa aktif: <b>' + esc(pi.endColumn) + '</b>.' : ''}${pi.end ? ' Berakhir: ' + esc(fmtDate(pi.end)) + '.' : ''}</p>${(pi.problems || []).map(p => `<div class="notice warn">${esc(p)}</div>`).join('')}<p class="faint" style="font-size:.8rem">Tampilan ini hanya cerminan. Penegakan Premium sebenarnya dilakukan database (RLS) menurut waktu server.</p></div>` : '';
    return `<div class="stack" style="gap:14px">${head}<div class="card"><table class="t"><tbody>${rows || '<tr><td>Belum ada hasil.</td></tr>'}</tbody></table></div>${prem}
      <div class="row wrap"><button class="btn primary" data-n="recheck">Periksa ulang</button><button class="btn" data-n="copy-report">Salin laporan</button><button class="btn" data-n="copy-sql">Salin SQL audit (baca saja)</button></div>
      <p class="faint" style="font-size:.8rem">Semua pemeriksaan hanya SELECT dan pemanggilan uji RPC dengan parameter palsu (tidak menerbitkan nomor). Tidak ada data yang diubah.</p></div>`;
  }

  /* Menu modul: dropdown bersama (RadarNavMenu). Cadangan tab lama dipakai hanya bila komponen bersama tidak termuat. */
  const SUB_ICONS = { dash: 'dashboard', make: 'filePlus', history: 'clock', report: 'chart', settings: 'gear' };
  function subMenu(subs) {
    const NM = typeof window !== 'undefined' && window.RadarNavMenu;
    if (NM) return NM.html({ id: 'nm-nota', label: 'Menu Radar Nota', items: subs.map(([k, l]) => ({ key: k, label: l, icon: SUB_ICONS[k], data: { n: 'sub', s: k }, active: S.sub === k })) });
    return `<nav class="tabs nota-tabs" role="tablist" aria-label="Menu Radar Nota">${subs.map(([k, l]) => `<button role="tab" aria-selected="${S.sub === k}" data-n="sub" data-s="${k}">${l}</button>`).join('')}</nav>`;
  }

  /** Dipanggil app.js. ctx: {orgId, orgName, mode, userId, premium(true|false|null), cloud, rerender, toast} */
  function view(ctx) {
    S.ctx = ctx; resetFor(ctx);
    const subs = [['dash', 'Dashboard'], ['make', 'Buat dokumen'], ['history', 'Riwayat'], ['report', 'Laporan'], ['settings', 'Pengaturan']];
    const body = { dash: dashView, make: makeView, history: historyView, report: reportView, settings: settingsView }[S.sub]();
    return `<div class="page-head"><div><h1>Radar Nota</h1><p>${esc(ctx.orgName)} · nota, invoice, kuitansi, tanda terima</p></div>${premiumBadge()}</div>
      ${subMenu(subs)}${body}`;
  }

  /* ---- penanganan event ---- */
  function setPath(o, path, val) { const ks = path.split('.'); let cur = o; for (let i = 0; i < ks.length - 1; i++) { cur = cur[ks[i]]; if (cur == null) return; } cur[ks[ks.length - 1]] = val; }
  const parseInt10 = v => { const s = String(v).replace(/[^\d]/g, ''); return s ? Number(s) : 0; };
  const parseDec = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  function refreshTotals() {
    const el = document.getElementById('nota-totals'); if (el && S.draft) el.innerHTML = totalsHtml(S.draft);
    const c = calc(S.draft || {}); document.querySelectorAll('[data-line]').forEach(n => { const l = c.lines[+n.dataset.line]; n.textContent = fmtRp(l ? l.amount : 0); });
  }
  function lookup(el) {
    const v = el.value.trim().toLowerCase(); if (!v) return;
    if (el.dataset.lookup === '1') { const m = S.data.items.find(i => i.name.toLowerCase() === v); if (m) { const i = +el.dataset.k.split('.')[1], it = S.draft.items[i]; if (it && !it.price) it.price = m.price; if (it && !it.unit) it.unit = m.unit || ''; persist(); rerender(); } }
    if (el.dataset.lookup === '2') { const m = S.data.customers.find(i => i.name.toLowerCase() === v); if (m) { const c = S.draft.customer; if (!c.address) c.address = m.address || ''; if (!c.phone) c.phone = m.phone || ''; persist(); rerender(); } }
  }
  function onField(el, isChange) {
    if (!S.draft) return; const t = el.dataset.t; let v = el.value;
    if (t === 'int') v = parseInt10(v); else if (t === 'money') v = parseMoney(v); else if (t === 'dec') v = parseDec(v);
    setPath(S.draft, el.dataset.k, v); persist();
    if (isChange && el.dataset.struct) return rerender();
    if (isChange && el.dataset.lookup) return lookup(el);
    refreshTotals();
  }
  /** Format ribuan otomatis saat mengetik; posisi kursor dijaga berdasarkan jumlah digit/koma di kirinya. */
  const MONEY_PREV = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function liveMoney(el, ev) {
    let raw = el.value, pos = el.selectionStart == null ? raw.length : el.selectionStart;
    const type = (ev && ev.inputType) || '', prev = MONEY_PREV ? MONEY_PREV.get(el) : undefined;
    if (/^insertFromPaste|^insertFromDrop/.test(type)) { raw = moneyToInputKeepComma(raw); pos = raw.length; }
    else if (ev && ev.data === '.' && pos > 0 && raw[pos - 1] === '.') { // tombol titik diperlakukan sebagai koma desimal
      raw = raw.slice(0, pos - 1) + (raw.replace(/\./g, '').includes(',') || raw.slice(0, pos - 1).includes(',') ? '' : ',') + raw.slice(pos); if (!raw.includes(',')) pos -= 1;
    }
    const sig = txt => (txt.match(/[\d,]/g) || []).length; let k = sig(raw.slice(0, pos));
    let out = formatMoneyText(raw);
    if (/^deleteContent/.test(type) && prev !== undefined && out === prev && k > 0 && ev) { // yang terhapus hanya titik: hapus digit di sebelahnya
      const digits = raw.replace(/[^\d,]/g, ''), at = type === 'deleteContentForward' ? k : k - 1;
      if (at >= 0 && at < digits.length) { out = formatMoneyText(digits.slice(0, at) + digits.slice(at + 1)); if (type !== 'deleteContentForward') k -= 1; }
    }
    if (out !== el.value) {
      el.value = out; let n = 0, i = 0; if (k > 0) { for (; i < out.length; i++) { if (/[\d,]/.test(out[i])) n++; if (n >= k) { i++; break; } } } else i = 0;
      try { el.setSelectionRange(i, i); } catch (e) { /* tipe input tidak mendukung */ }
    }
    if (MONEY_PREV) MONEY_PREV.set(el, out);
  }
  // Tempelan "1.000,50" / "1000.50" / "Rp 10.000" -> teks kanonik (koma desimal) sebelum diformat.
  function moneyToInputKeepComma(raw) { const n = parseMoney(raw); return String(round2(n)).replace('.', ','); }
  function openWa(doc) { try { window.open(waLink(doc, S.data.profile), '_blank', 'noopener'); } catch (e) { toast('Tidak dapat membuka WhatsApp.', true); } }
  function copyText(t, ok) { const done = () => toast(ok); try { navigator.clipboard.writeText(t).then(done, () => toast('Salin otomatis gagal. Pilih teks lalu salin manual.', true)); } catch (e) { toast('Salin otomatis gagal.', true); } }
  /** Cetak: untuk dokumen tanpa nomor, minta nomor resmi dari RPC global (jika terdeteksi). Gagal -> tetap cetak tanpa nomor. */
  async function doPrint(src) {
    if (src === 'draft' && !checkDraft()) return rerender();
    let doc = src === 'draft' ? cleanDoc(S.draft) : S.viewing; if (!doc) return;
    const cl = cloud();
    if (src === 'draft') { ensureKey(); doc = Object.assign({}, doc, { requestKey: S.draft.requestKey }); }
    if (!doc.number && cl && cl.done && cl.canNumber && S.ctx.mode === 'supabase') {
      try { const n = await cl.issue(doc); doc = Object.assign({}, doc, { number: n }); if (src === 'draft') { S.draft.number = n; persist(); } }
      catch (e) { toast('Nomor resmi belum dapat diterbitkan: ' + fmtErr(e) + '. Dokumen dicetak tanpa nomor.', true); }
    }
    printDoc(doc); rerender();
  }
  /** Draft lama (sebelum ada request_key) diberi kunci; kunci disimpan agar percobaan ulang menghasilkan nomor yang sama. */
  function ensureKey() { if (S.draft && !isUuid(S.draft.requestKey)) { S.draft.requestKey = newUuid(); persist(); } }
  function startDraft(type) { S.editId = null; S.draft = newDoc(type); if (type !== 'invoice') S.draft.businessName = (S.data.profile && S.data.profile.name) || (S.ctx && S.ctx.orgName) || ''; S.viewing = null; S.step = 'isi'; S.errors = []; S.sub = 'make'; persist(); rerender(); }
  function checkDraft() { const e = validateDoc(S.draft); S.errors = e; return e.length === 0; }
  async function saveCloud() {
    if (S.busy) return; if (!checkDraft()) { S.step = 'isi'; return rerender(); }
    if (premium() !== true) return toast('Penyimpanan cloud khusus Premium.', true);
    const cl = cloud(); if (!cl || !cl.ready) return toast(cl && cl.reason || 'Cloud belum siap.', true);
    S.busy = true; ensureKey();
    const meta = { businessName: String(S.draft.businessName || '').trim() || (S.data.profile && S.data.profile.name) || (S.ctx && S.ctx.orgName) || '' };
    try {
      let saved;
      if (S.editId) { saved = await cl.update(S.editId, cleanDoc(S.draft), meta); S.history = S.history.map(x => (x.id === S.editId ? saved : x)); S.editId = null; toast('Perubahan disimpan pada nomor ' + (saved.number || '—')); }
      else { saved = await cl.save(cleanDoc(S.draft), meta); S.history.unshift(saved); toast('Tersimpan dengan nomor ' + (saved.number || '—')); }
      S.loaded = true; S.viewing = saved; S.draft = null; S.errors = []; persist();
    } catch (e) {
      if (e.issuedNumber) { S.draft.number = e.issuedNumber; persist(); }
      const msg = e.message === 'update_not_allowed'
        ? 'Server tidak mengubah baris apa pun: dokumen tidak ditemukan atau kebijakan RLS tidak mengizinkan UPDATE. Gunakan "Simpan sebagai dokumen baru" atau cetak revisi.'
        : 'Gagal menyimpan ke Supabase: ' + fmtErr(e) + (e.issuedNumber ? ` (nomor ${e.issuedNumber} sudah terbit dan akan dipakai ulang saat Anda mencoba lagi)` : '');
      S.errors = [msg]; S.step = 'isi'; toast(msg, true); // juga tampil menetap di kotak peringatan form
    }
    S.busy = false; rerender();
  }
  function download(name, text, mime) {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: mime }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function onClick(el) {
    const a = el.dataset.n, q = k => el.dataset[k];
    const map = {
      sub: () => { S.sub = q('s'); S.viewing = null; rerender(); },
      start: () => startDraft(q('type')),
      step: () => { if (q('s') === 'preview' && !checkDraft()) { S.step = 'isi'; return rerender(); } S.errors = []; S.step = q('s'); rerender(); },
      'close-preview': () => { S.step = 'isi'; rerender(); },
      preview: () => { if (!checkDraft()) return rerender(); S.step = 'preview'; rerender(); },
      print: () => doPrint('draft'),
      'print-view': () => doPrint('view'),
      wa: () => { if (!checkDraft()) return rerender(); openWa(cleanDoc(S.draft)); },
      'wa-view': () => openWa(S.viewing),
      'edit-saved': () => { const d = S.viewing; if (!d) return; S.draft = JSON.parse(JSON.stringify(d)); S.editId = d.id; S.viewing = null; S.step = 'isi'; S.errors = []; persist(); rerender(); },
      'save-new': () => { S.editId = null; if (S.draft) { S.draft.number = ''; S.draft.requestKey = newUuid(); } persist(); saveCloud(); },
      recheck: () => { const cl = cloud(); if (cl && cl.init) { cl.init(true).then(() => rerender()); } toast('Memeriksa ulang…'); rerender(); },
      'copy-report': () => copyText(reportJson(), 'Laporan koneksi disalin'),
      'copy-sql': () => copyText(AUDIT_SQL, 'SQL audit (baca saja) disalin'),
      save: () => saveCloud(),
      discard: () => { S.editId = null; S.draft = null; S.errors = []; persist(); rerender(); },
      'add-item': () => { S.draft.items.push({ name: '', qty: '', unit: '', price: 0 }); persist(); rerender(); },
      'rm-item': () => { S.draft.items.splice(+q('i'), 1); persist(); rerender(); },
      'add-charge': () => { (S.draft.charges = S.draft.charges || []).push({ label: '', amount: 0 }); persist(); rerender(); },
      'rm-charge': () => { S.draft.charges.splice(+q('i'), 1); persist(); rerender(); },
      view: () => { const d = S.history.find(x => x.id === q('id')); if (d) { S.viewing = d; S.sub = 'make'; rerender(); } },
      back: () => { S.viewing = null; S.sub = 'history'; rerender(); },
      dup: () => { const d = (S.viewing && S.viewing.id === q('id') ? S.viewing : S.history.find(x => x.id === q('id'))); if (d) { S.editId = null; S.draft = duplicateDoc(d); S.viewing = null; S.step = 'isi'; persist(); rerender(); } },
      reload: () => { loadHistory(true); rerender(); },
      'csv-list': () => download(`radar-nota-${todayISO()}.csv`, toCSV(filterDocs(searchDocs(S.history, S.q), { type: S.fType, status: S.fStatus })), 'text/csv;charset=utf-8'),
      'csv-report': () => download(`radar-nota-laporan-${S.from}_${S.to}.csv`, toCSV(filterDocs(S.history, { from: S.from, to: S.to })), 'text/csv;charset=utf-8'),
      settab: () => { S.setTab = q('s'); S.edit = null; rerender(); },
      edit: () => { S.edit = { kind: q('kind'), id: q('id') }; rerender(); }, 'cancel-edit': () => { S.edit = null; rerender(); },
      del: () => { S.data[q('kind')] = S.data[q('kind')].filter(x => x.id !== q('id')); Local.save(S.ctx.orgId, S.data); rerender(); }
    };
    if (map[a]) map[a]();
  }
  function onInput(el, isChange) {
    const a = el.dataset.n;
    if (a === 'f') return onField(el, isChange);
    if (a === 'q') { S.q = el.value; const l = document.getElementById('nota-list'); if (l) l.innerHTML = listHtml(); }
    if (isChange && a === 'ftype') { S.fType = el.value; rerender(); }
    if (isChange && a === 'fstatus') { S.fStatus = el.value; rerender(); }
    if (isChange && a === 'rfrom') { S.from = el.value; rerender(); }
    if (isChange && a === 'rto') { S.to = el.value; rerender(); }
  }
  function onSubmit(f) {
    const fd = new FormData(f), g = k => String(fd.get(k) || '').trim(), kind = f.dataset.nform, org = S.ctx.orgId;
    if (kind === 'profile') { ['name', 'address', 'phone', 'email', 'signer', 'bank', 'footer'].forEach(k => { S.data.profile[k] = g(k).slice(0, 200); }); Local.save(org, S.data); return toast('Identitas usaha disimpan'); }
    if (!g('name')) return toast('Nama wajib diisi.', true);
    const rec = kind === 'customers' ? { name: g('name'), address: g('address'), phone: g('phone') } : { name: g('name'), unit: g('unit'), price: Math.max(0, parseMoney(g('price'))) };
    if (S.edit && S.edit.kind === kind) { const x = S.data[kind].find(i => i.id === S.edit.id); if (x) Object.assign(x, rec); S.edit = null; } else S.data[kind].push(Object.assign({ id: uid() }, rec));
    Local.save(org, S.data); rerender();
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', e => { const el = e.target.closest('[data-n]'); if (!el || !S.ctx || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return; onClick(el); });
    document.addEventListener('input', e => { if (e.target.matches && e.target.matches('[data-money]')) liveMoney(e.target, e); const el = e.target.closest('[data-n]'); if (el && S.ctx) onInput(el, false); });
    document.addEventListener('change', e => { if (e.target.matches && e.target.matches('[data-money]')) { const t = e.target; t.value = moneyToInput(parseMoney(t.value)); } const el = e.target.closest('[data-n]'); if (el && S.ctx) onInput(el, true); });
    document.addEventListener('submit', e => { const f = e.target.closest('[data-nform]'); if (f && S.ctx) { e.preventDefault(); onSubmit(f); } });
  }

  return { TYPES, STATUS, UNITS, UNIT_GROUPS, parseMoney, formatMoneyText, moneyToInput, fmtRpD, calc, validateDoc, terbilang, fmtRp, fmtDate, newDoc, duplicateDoc, cleanDoc, searchDocs, filterDocs, buildReport, toCSV,
    waPhone, waText, waLink, classify, fmtErr, newUuid, parseRpcParams, rpcArgBuilder, AUDIT_SQL, Local, DemoCloud, SupabaseCloud, renderDocument, view, mountPrint, unmountPrint, _state: S };
});
