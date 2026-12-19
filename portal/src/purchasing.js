/* RADAR PURCHASING — pengadaan barang (pembelian langsung, penerimaan barang, laporan).
 * Terhubung langsung ke Supabase schema "eco":
 *   purchasing_purchases, purchasing_purchase_items, purchasing_receipts, purchasing_receipt_items
 *   + master: expense_vendors (supplier), inventory_warehouses, inventory_products.
 * RPC (tidak diubah dari frontend): eco.purchasing_confirm_purchase(p_purchase_id), eco.purchasing_post_receipt(p_receipt_id).
 * Stok TIDAK pernah diubah dari sini: stok hanya bertambah lewat RPC posting penerimaan barang.
 * Keputusan akses sebenarnya ada di server (RLS + RPC). Pembatasan di UI hanya tampilan.
 */
(function (root) {
  'use strict';

  /* ---------- helper ---------- */
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => 'Rp ' + Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 });
  const qty = n => Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 3 });
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const fdate = v => v ? new Date(String(v).slice(0, 10) + 'T00:00:00').toLocaleDateString('id-ID', { dateStyle: 'medium' }) : '—';
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const rnd = n => Math.round(num(n) * 100) / 100;
  const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 8);
  const rand = n => Math.random().toString(36).slice(2, 2 + n).toUpperCase();
  const uuid = () => (root.crypto && root.crypto.randomUUID) ? root.crypto.randomUUID() : 'k-' + Date.now() + '-' + rand(8);

  /* ---------- struktur fitur per paket ----------
   * Professional = Purchasing Basic. Business = Advanced. Enterprise = Enterprise.
   * Hanya fitur Basic yang aktif. PR/PO/approval/budget belum punya backend: enabled:false dan TIDAK ada UI-nya. */
  const FEATURES = Object.freeze({
    basic: { direct_purchase: true, supplier_management: true, goods_receipt: true, purchase_reports: true, inventory_integration: true },
    advanced: { purchase_request: false, purchase_order: false, approval_workflow: false },
    enterprise: { budget_control: false, multi_level_approval: false }
  });
  const TIER_BY_PLAN = { professional: 'basic', business: 'advanced', enterprise: 'enterprise' };
  const tierOf = planKey => TIER_BY_PLAN[planKey] || null;
  const featureOn = (tier, key) => !!tier && Object.keys(FEATURES).some(t => FEATURES[t][key] === true && (t === 'basic' || tier === t || tier === 'enterprise'));

  /* ---------- logika murni (diuji di Node) ---------- */
  const NOT_COUNTED = ['draft', 'cancelled', 'canceled', 'void', 'rejected'];
  const counted = p => !NOT_COUNTED.includes(String(p.status || '').toLowerCase());
  function lineCalc(l) {
    const gross = rnd(num(l.quantity) * num(l.unit_price));
    const discount = rnd(num(l.discount_amount)), tax = rnd(num(l.tax_amount));
    return { gross, discount, tax, total: rnd(gross - discount + tax) };
  }
  function totalsOf(lines) {
    return lines.reduce((t, l) => { const c = lineCalc(l); t.subtotal = rnd(t.subtotal + c.gross); t.discount = rnd(t.discount + c.discount); t.tax = rnd(t.tax + c.tax); t.total = rnd(t.total + c.total); return t; }, { subtotal: 0, discount: 0, tax: 0, total: 0 });
  }
  function validateLines(lines) {
    if (!lines.length) return 'Tambahkan minimal satu barang.';
    for (const l of lines) {
      if (!l.product_id) return 'Pilih barang pada setiap baris.';
      if (!(num(l.quantity) > 0)) return 'Kuantitas harus lebih dari 0.';
      if (num(l.unit_price) < 0 || num(l.discount_amount) < 0 || num(l.tax_amount) < 0) return 'Harga, diskon, dan pajak tidak boleh negatif.';
      if (num(l.discount_amount) > num(l.quantity) * num(l.unit_price)) return 'Diskon baris tidak boleh melebihi nilai barang.';
    }
    return '';
  }
  // Sisa yang belum diterima = kuantitas pesanan - total penerimaan berstatus posted.
  function remainingByItem(items, receipts, receiptItems) {
    const posted = new Set(receipts.filter(r => r.status === 'posted').map(r => r.id));
    const got = new Map();
    receiptItems.forEach(ri => { if (posted.has(ri.receipt_id)) got.set(ri.purchase_item_id, (got.get(ri.purchase_item_id) || 0) + num(ri.received_quantity)); });
    return items.map(it => ({ item: it, ordered: num(it.quantity), received: got.get(it.id) || 0, remaining: Math.max(0, rnd(num(it.quantity) - (got.get(it.id) || 0))) }));
  }
  function groupSum(rows, keyFn, valFn) {
    const m = new Map();
    rows.forEach(r => { const k = keyFn(r); const e = m.get(k) || { key: k, count: 0, total: 0 }; e.count += 1; e.total = rnd(e.total + valFn(r)); m.set(k, e); });
    return [...m.values()];
  }
  function dashboardStats(purchases, month) {
    const inMonth = purchases.filter(p => counted(p) && String(p.purchase_date || '').slice(0, 7) === month);
    const sum = fn => rnd(inMonth.filter(fn).reduce((s, p) => s + num(p.total_amount), 0));
    return { total: sum(() => true), count: inMonth.length, cash: sum(p => p.payment_type === 'cash'), credit: sum(p => p.payment_type === 'credit') };
  }
  function monthSeries(purchases, endMonth, n) {
    const [y, m] = endMonth.split('-').map(Number), out = [];
    for (let i = n - 1; i >= 0; i--) { const d = new Date(y, m - 1 - i, 1); out.push({ key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), total: 0 }); }
    purchases.filter(counted).forEach(p => { const e = out.find(x => x.key === String(p.purchase_date || '').slice(0, 7)); if (e) e.total = rnd(e.total + num(p.total_amount)); });
    return out;
  }

  /* ---------- CSS: sama dengan Inventory (awalan pu-) ---------- */
  const CSS = `.pu-tabs{display:flex;gap:6px;overflow:auto;padding:4px;margin:0 0 14px;border-bottom:1px solid var(--line,#e5ebf1)}.pu-tabs button{white-space:nowrap;border:0;background:transparent;padding:10px 13px;color:var(--muted,#64748b);font:inherit;border-bottom:2px solid transparent}.pu-tabs button.active{color:var(--text,#e9ebf5);font-weight:700;border-color:var(--cyan,#3dd9f5)}.pu-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}.pu-kpis .card{padding:16px;display:flex;flex-direction:column;gap:6px}.pu-kpis span,.pu-kpis small{font-size:.8rem;color:var(--muted,#64748b)}.pu-kpis strong{font-size:1.55rem;color:var(--text,#e9ebf5)}.pu-product-form{margin-top:14px;padding:14px;border:1px solid var(--line2,#e5ebf1);border-radius:12px;background:var(--surface2,rgba(255,255,255,.06))}.pu-product-form .input,.pu-product-form .select{color:var(--text,#e9ebf5);background:rgba(255,255,255,.06);border:1px solid var(--line2,#d5dce6)}.pu-product-form .input::placeholder{color:var(--faint,#8a90a8);opacity:1}.pu-product-form label{color:var(--muted,#8a90a8)}.pu-product-form .btn:not(.primary){color:var(--text,#e9ebf5)}.pu-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px}.pu-toolbar{display:flex;gap:10px;margin:14px 0}.pu-toolbar .input{flex:1}.pu-table-wrap{overflow:auto;width:100%;margin-top:14px}.pu-table{width:100%;border-collapse:collapse;font-size:.86rem;min-width:620px}.pu-table th,.pu-table td{text-align:left;padding:11px 12px;border-bottom:1px solid var(--line,#e5ebf1);vertical-align:middle}.pu-table th{font-size:.75rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted,#64748b);background:var(--soft,#f5f8fb)}.pu-table td small{display:block;color:var(--muted,#64748b);font-size:.75rem;margin-top:3px}.pu-status{display:inline-flex;border-radius:20px;padding:4px 8px;font-size:.72rem;font-weight:700;background:#eef4fb;color:#375d86}.pu-status.warn{background:#fff4dc;color:#946200}.pu-status.out{background:#fff0ed;color:#b54732}.pu-status.in{background:#e9f8ef;color:#247044}.pu-empty{padding:24px;text-align:center;color:var(--muted,#64748b);font-size:.9rem}.pu-footnote{font-size:.76rem;color:var(--muted,#64748b);margin:14px 2px}.pu-warehouse-list{display:grid;gap:8px;margin-top:12px}.pu-warehouse{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--line,#e5ebf1);border-radius:12px}.pu-warehouse .picon{width:36px;height:36px;display:grid;place-items:center;background:var(--soft,#f5f8fb);border-radius:10px}.pu-warehouse div{flex:1;min-width:0}.pu-warehouse small{display:block;color:var(--muted,#64748b);font-size:.78rem}.pu-warehouse strong{font-size:.86rem}@media(max-width:760px){.pu-form-grid{grid-template-columns:1fr}.pu-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.pu-toolbar{flex-direction:column}.pu-kpis strong{font-size:1.3rem}}` + `.pu-lines{display:grid;gap:10px;margin:12px 0}.pu-line{display:grid;grid-template-columns:minmax(0,2.4fr) repeat(4,minmax(0,1fr)) auto;gap:8px;align-items:end;padding:12px;border:1px solid var(--line,#e5ebf1);border-radius:12px}.pu-sum{display:grid;gap:6px;margin:12px 0 0 auto;max-width:340px}.pu-sum div{display:flex;justify-content:space-between;gap:12px;font-size:.9rem}.pu-sum .grand{font-size:1.1rem;font-weight:800;border-top:1px solid var(--line,#e5ebf1);padding-top:8px}.pu-bars{display:flex;align-items:flex-end;gap:8px;height:150px;margin-top:14px}.pu-bar{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px;height:100%}.pu-bar i{display:block;width:100%;min-height:2px;border-radius:6px 6px 0 0;background:var(--cyan,#3dd9f5)}.pu-bar small{font-size:.68rem;color:var(--muted,#64748b)}.pu-filters{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:14px 0}.pu-linkbtn{background:none;border:0;padding:0;color:var(--cyan,#3dd9f5);font:inherit;cursor:pointer;text-align:left}.pu-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}@media(max-width:760px){.pu-line{grid-template-columns:1fr 1fr}.pu-line .field:first-child{grid-column:1/-1}.pu-filters{grid-template-columns:1fr}.pu-sum{max-width:none}}`;

  const STATUS = { draft: ['Draft', ''], confirmed: ['Dikonfirmasi', 'in'], posted: ['Diposting', 'in'], cancelled: ['Dibatalkan', 'out'], canceled: ['Dibatalkan', 'out'] };
  const statusBadge = s => { const x = STATUS[String(s || '').toLowerCase()] || [String(s || '—'), 'warn']; return `<span class="pu-status ${x[1]}">${esc(x[0])}</span>`; };
  const PAY = { cash: 'Tunai', credit: 'Kredit' };
  const METHODS = ['Tunai', 'Transfer bank', 'QRIS', 'Kartu debit/kredit', 'Lainnya'];
  const ERR = { forbidden: 'Server menolak akses (peran atau paket organisasi Anda tidak mengizinkan tindakan ini).', not_authenticated: 'Sesi berakhir. Silakan masuk kembali.' };
  const errText = e => { const m = (e && e.message) || String(e || 'Terjadi kesalahan'); if (ERR[m]) return ERR[m]; if (/row-level security|permission denied/i.test(m)) return ERR.forbidden; if (e && ['PGRST202', 'PGRST205', '42P01'].includes(e.code)) return 'Tabel atau fungsi Purchasing tidak ditemukan di database: ' + m; return m; };

  /* ---------- mount ---------- */
  function mount(opts) {
    const { root: host, supabase: sb, orgId, planKey } = opts || {};
    if (!host || !sb || !orgId) throw new Error('root, supabase, dan orgId wajib diisi.');
    const tier = opts.tier || tierOf(planKey) || (opts.isMasterAdmin ? 'basic' : null);
    const canWrite = opts.canWrite !== false;
    const toast = opts.toast || (() => {});
    const eco = () => sb.schema('eco');
    const S = { tab: 'dashboard', loading: true, error: '', busy: false, user: null, d: null, sel: null, form: null, rform: null, filter: { from: '', to: '', vendor: '', status: '', ptype: '', q: '' }, rep: { kind: 'monthly', from: today().slice(0, 4) + '-01-01', to: today(), product: '' }, supForm: false };
    let alive = true;

    const ok = r => { if (r && r.error) { const e = new Error(r.error.message || 'Kesalahan database'); e.code = r.error.code; throw e; } return r ? r.data : null; };
    async function all(table, cols, order, asc) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = ok(await eco().from(table).select(cols).eq('org_id', orgId).order(order, { ascending: asc !== false }).range(from, from + 999)) || [];
        out.push(...rows); if (rows.length < 1000) return out;
      }
    }
    async function load() {
      S.loading = true; S.error = ''; draw();
      try {
        const u = await sb.auth.getUser(); S.user = u && u.data && u.data.user; if (!S.user) throw new Error('not_authenticated');
        const [vendors, warehouses, products, purchases, items, receipts, rItems] = await Promise.all([
          all('expense_vendors', 'id,name,contact_name,notes,is_active', 'name'),
          all('inventory_warehouses', 'id,name,code,active', 'name'),
          all('inventory_products', 'id,sku,name,unit,unit_cost,active', 'name'),
          all('purchasing_purchases', 'id,purchase_number,vendor_id,warehouse_id,purchase_date,due_date,payment_type,payment_method,status,subtotal,discount_amount,tax_amount,total_amount,notes,created_by,created_at,updated_at', 'purchase_date', false),
          all('purchasing_purchase_items', 'id,purchase_id,product_id,product_name,sku,unit,quantity,unit_price,discount_amount,tax_amount,line_total,notes,created_at', 'created_at'),
          all('purchasing_receipts', 'id,purchase_id,receipt_number,receipt_date,warehouse_id,status,notes,created_by,posted_at,created_at', 'created_at', false),
          all('purchasing_receipt_items', 'id,receipt_id,purchase_item_id,product_id,product_name,sku,unit,received_quantity,unit_cost,notes,movement_id,created_at', 'created_at')
        ]);
        S.d = { vendors, warehouses, products, purchases, items, receipts, rItems };
      } catch (e) { S.error = errText(e); }
      S.loading = false; if (alive) draw();
    }
    const vName = id => ((S.d.vendors.find(v => v.id === id)) || {}).name || '—';
    const wName = id => ((S.d.warehouses.find(w => w.id === id)) || {}).name || '—';
    const itemsOf = pid => S.d.items.filter(i => i.purchase_id === pid);
    const receiptsOf = pid => S.d.receipts.filter(r => r.purchase_id === pid);

    /* ---------- tampilan ---------- */
    const tabs = [['dashboard', 'Ringkasan'], ['list', 'Pembelian'], ['new', 'Buat pembelian'], ['receipts', 'Penerimaan barang'], ['suppliers', 'Supplier'], ['reports', 'Laporan']];
    const TAB_ICONS = { dashboard: 'dashboard', list: 'cart', new: 'plusCircle', receipts: 'inbox', suppliers: 'store', reports: 'chart' };
    function draw() {
      if (!alive) return;
      let body;
      if (S.loading && !S.d) body = '<section class="card">Memuat data Purchasing…</section>';
      else if (S.error && !S.d) body = `<section class="card stack"><div class="notice warn">${esc(S.error)}</div><div><button class="btn primary" data-pu="reload">Coba lagi</button></div></section>`;
      else body = ({ dashboard, list, new: newView, detail, receipts, receiptForm, suppliers, reports }[S.tab] || dashboard)();
      const isActive = k => S.tab === k || (S.tab === 'detail' && k === 'list') || (S.tab === 'receiptForm' && k === 'receipts');
      const NM = typeof window !== 'undefined' && window.RadarNavMenu;
      const bar = NM ? NM.html({ id: 'nm-purchasing', label: 'Menu RADAR Purchasing', items: tabs.map(([k, l]) => ({ key: k, label: l, icon: TAB_ICONS[k], data: { pu: 'tab', tab: k }, active: isActive(k) })) })
        : `<div class="pu-tabs">${tabs.map(([k, l]) => `<button type="button" data-pu="tab" data-tab="${k}" class="${isActive(k) ? 'active' : ''}">${l}</button>`).join('')}</div>`;
      host.innerHTML = `<style>${CSS}</style>${bar}${S.error && S.d ? `<div class="notice warn" style="margin-bottom:12px">${esc(S.error)}</div>` : ''}${body}`;
    }
    const empty = t => `<div class="pu-empty">${esc(t)}</div>`;
    const opt = (rows, sel, label, ph) => `<option value="">${esc(ph)}</option>` + rows.map(r => `<option value="${esc(r.id)}" ${r.id === sel ? 'selected' : ''}>${esc(label(r))}</option>`).join('');
    const kpi = (l, v, s) => `<article class="card"><span>${esc(l)}</span><strong>${v}</strong><small>${esc(s)}</small></article>`;

    function dashboard() {
      const p = S.d.purchases, month = today().slice(0, 7), st = dashboardStats(p, month);
      const series = monthSeries(p, month, 12), max = Math.max(1, ...series.map(x => x.total));
      const byStatus = groupSum(p, x => x.status || '—', () => 0);
      const recent = p.slice(0, 6);
      return `<div class="pu-kpis">${kpi('Pembelian bulan ini', money(st.total), 'Tidak termasuk draft')}${kpi('Jumlah transaksi', st.count, 'Bulan ini')}${kpi('Pembelian tunai', money(st.cash), 'Bulan ini')}${kpi('Pembelian kredit', money(st.credit), 'Bulan ini')}</div>
      <div class="notice info" style="margin-bottom:14px">Total utang supplier belum ditampilkan: modul Utang (AP) belum tersedia, sehingga tidak ada data pelunasan yang valid. Nilai “Pembelian kredit” adalah nilai transaksi, bukan saldo utang.</div>
      <div class="grid g2" style="align-items:start"><section class="card"><h2>Pembelian 12 bulan terakhir</h2>${series.some(x => x.total) ? `<div class="pu-bars">${series.map(x => `<div class="pu-bar" title="${esc(x.key + ': ' + money(x.total))}"><i style="height:${Math.round(x.total / max * 100)}%"></i><small>${esc(x.key.slice(5))}</small></div>`).join('')}</div>` : empty('Belum ada pembelian yang dikonfirmasi.')}</section>
      <section class="card"><h2>Status pembelian</h2>${byStatus.length ? `<div class="stack" style="margin-top:12px">${byStatus.map(x => `<div class="row between">${statusBadge(x.key)}<b>${x.count}</b></div>`).join('')}</div>` : empty('Belum ada pembelian.')}</section></div>
      <section class="card" style="margin-top:14px"><div class="row between wrap"><h2>Pembelian terbaru</h2><button class="btn sm" data-pu="tab" data-tab="list">Lihat semua</button></div>${recent.length ? purchaseTable(recent) : empty('Belum ada pembelian. Buat pembelian pertama dari tab “Buat pembelian”.')}</section>`;
    }
    function purchaseTable(rows) {
      return `<div class="pu-table-wrap"><table class="pu-table"><thead><tr><th>Nomor</th><th>Tanggal</th><th>Supplier</th><th>Total</th><th>Pembayaran</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(p => `<tr><td><b>${esc(p.purchase_number)}</b></td><td>${fdate(p.purchase_date)}</td><td>${esc(vName(p.vendor_id))}</td><td>${money(p.total_amount)}</td><td>${esc(PAY[p.payment_type] || p.payment_type || '—')}<small>${esc(p.payment_method || '')}</small></td><td>${statusBadge(p.status)}</td><td><button class="btn sm" data-pu="detail" data-id="${esc(p.id)}">Detail</button></td></tr>`).join('')}</tbody></table></div>`;
    }
    function filtered() {
      const f = S.filter, q = f.q.trim().toLowerCase();
      return S.d.purchases.filter(p => (!f.from || p.purchase_date >= f.from) && (!f.to || p.purchase_date <= f.to) && (!f.vendor || p.vendor_id === f.vendor) && (!f.status || p.status === f.status) && (!f.ptype || p.payment_type === f.ptype) && (!q || String(p.purchase_number).toLowerCase().includes(q)));
    }
    function list() {
      const f = S.filter, rows = filtered(), statuses = [...new Set(S.d.purchases.map(p => p.status).filter(Boolean))];
      return `<section class="card"><div class="row between wrap"><div><h2>Daftar pembelian</h2><p class="muted" style="font-size:.86rem">Pembelian langsung dari supplier.</p></div>${canWrite ? '<button class="btn primary" data-pu="new">+ Buat pembelian</button>' : ''}</div>
      <div class="pu-filters"><div class="field"><label>Dari tanggal</label><input class="input" type="date" data-pf="from" value="${esc(f.from)}"></div><div class="field"><label>Sampai tanggal</label><input class="input" type="date" data-pf="to" value="${esc(f.to)}"></div>
      <div class="field"><label>Supplier</label><select class="select" data-pf="vendor">${opt(S.d.vendors, f.vendor, v => v.name, 'Semua supplier')}</select></div>
      <div class="field"><label>Status</label><select class="select" data-pf="status"><option value="">Semua status</option>${statuses.map(s => `<option value="${esc(s)}" ${f.status === s ? 'selected' : ''}>${esc((STATUS[s] || [s])[0])}</option>`).join('')}</select></div>
      <div class="field"><label>Tunai / kredit</label><select class="select" data-pf="ptype"><option value="">Semua</option><option value="cash" ${f.ptype === 'cash' ? 'selected' : ''}>Tunai</option><option value="credit" ${f.ptype === 'credit' ? 'selected' : ''}>Kredit</option></select></div></div>
      <div class="pu-toolbar"><input class="input" data-pf="q" placeholder="Cari nomor pembelian…" value="${esc(f.q)}"></div>
      ${rows.length ? purchaseTable(rows) : empty(S.d.purchases.length ? 'Tidak ada pembelian yang cocok dengan filter.' : 'Belum ada pembelian.')}</section>`;
    }

    /* --- form pembelian --- */
    const blankLine = () => ({ product_id: '', product_name: '', sku: '', unit: 'pcs', quantity: 1, unit_price: 0, discount_amount: 0, tax_amount: 0, notes: '' });
    function newForm(p) {
      return p ? { id: p.id, vendor_id: p.vendor_id || '', warehouse_id: p.warehouse_id || '', purchase_date: p.purchase_date || today(), due_date: p.due_date || '', payment_type: p.payment_type || 'cash', payment_method: p.payment_method || 'Tunai', notes: p.notes || '', lines: itemsOf(p.id).map(i => ({ product_id: i.product_id, product_name: i.product_name, sku: i.sku, unit: i.unit, quantity: num(i.quantity), unit_price: num(i.unit_price), discount_amount: num(i.discount_amount), tax_amount: num(i.tax_amount), notes: i.notes || '' })) }
        : { id: null, vendor_id: '', warehouse_id: '', purchase_date: today(), due_date: '', payment_type: 'cash', payment_method: 'Tunai', notes: '', lines: [blankLine()] };
    }
    function newView() {
      if (!canWrite) return `<section class="card"><div class="notice warn">Peran Anda tidak memiliki izin membuat pembelian.</div></section>`;
      const f = S.form || (S.form = newForm(null)), t = totalsOf(f.lines), prods = S.d.products.filter(p => p.active !== false);
      const vendors = S.d.vendors.filter(v => v.is_active !== false), whs = S.d.warehouses.filter(w => w.active !== false);
      const warn = !vendors.length ? 'Belum ada supplier. Tambahkan dulu di tab Supplier.' : !whs.length ? 'Belum ada gudang. Tambahkan dulu di RADAR Inventory.' : !prods.length ? 'Belum ada barang. Tambahkan dulu di RADAR Inventory.' : '';
      return `<section class="card"><h2>${f.id ? 'Edit draft pembelian' : 'Buat pembelian'}</h2><p class="muted" style="font-size:.86rem">Disimpan sebagai draft. Stok tidak berubah sampai penerimaan barang diposting.</p>${warn ? `<div class="notice warn" style="margin-top:12px">${esc(warn)}</div>` : ''}
      <form data-pform="purchase" class="pu-product-form"><div class="pu-form-grid">
        <div class="field"><label>Supplier *</label><select class="select" name="vendor_id" data-pv="vendor_id" required>${opt(vendors, f.vendor_id, v => v.name, 'Pilih supplier')}</select></div>
        <div class="field"><label>Gudang tujuan *</label><select class="select" name="warehouse_id" data-pv="warehouse_id" required>${opt(whs, f.warehouse_id, w => w.name + (w.code ? ' (' + w.code + ')' : ''), 'Pilih gudang')}</select></div>
        <div class="field"><label>Tanggal pembelian *</label><input class="input" type="date" data-pv="purchase_date" value="${esc(f.purchase_date)}" required></div>
        <div class="field"><label>Jenis pembayaran *</label><select class="select" data-pv="payment_type" data-rerender="1"><option value="cash" ${f.payment_type === 'cash' ? 'selected' : ''}>Tunai</option><option value="credit" ${f.payment_type === 'credit' ? 'selected' : ''}>Kredit</option></select></div>
        ${f.payment_type === 'credit' ? `<div class="field"><label>Jatuh tempo *</label><input class="input" type="date" data-pv="due_date" value="${esc(f.due_date)}" required></div>` : ''}
        <div class="field"><label>Metode pembayaran</label><select class="select" data-pv="payment_method">${METHODS.map(m => `<option ${f.payment_method === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
        <div class="field" style="grid-column:1/-1"><label>Catatan</label><input class="input" data-pv="notes" maxlength="500" value="${esc(f.notes)}"></div></div>
      <h3>Barang</h3><div class="pu-lines">${f.lines.map((l, i) => `<div class="pu-line" data-i="${i}">
        <div class="field"><label>Barang *</label><select class="select" data-pl="product_id" data-i="${i}" data-rerender="1">${opt(prods, l.product_id, p => p.name + ' · ' + p.sku, 'Pilih barang')}</select></div>
        <div class="field"><label>Qty${l.unit ? ' (' + esc(l.unit) + ')' : ''}</label><input class="input" type="number" min="0" step="0.001" inputmode="decimal" data-pl="quantity" data-i="${i}" value="${esc(l.quantity)}"></div>
        <div class="field"><label>Harga beli (Rp)</label><input class="input" type="number" min="0" step="1" inputmode="numeric" data-pl="unit_price" data-i="${i}" value="${esc(l.unit_price)}"></div>
        <div class="field"><label>Diskon (Rp)</label><input class="input" type="number" min="0" step="1" inputmode="numeric" data-pl="discount_amount" data-i="${i}" value="${esc(l.discount_amount)}"></div>
        <div class="field"><label>Pajak (Rp)</label><input class="input" type="number" min="0" step="1" inputmode="numeric" data-pl="tax_amount" data-i="${i}" value="${esc(l.tax_amount)}"></div>
        <div class="field"><label>&nbsp;</label><button class="btn sm" type="button" data-pu="rm-line" data-i="${i}" ${f.lines.length < 2 ? 'disabled' : ''} aria-label="Hapus baris">✕</button></div></div>`).join('')}</div>
      <button class="btn" type="button" data-pu="add-line">+ Tambah barang</button>
      <div class="pu-sum" id="pu-sum">${sumHtml(t)}</div>
      <div class="pu-actions"><button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>Simpan draft</button><button class="btn" type="button" data-pu="cancel-form">Batal</button></div></form></section>`;
    }
    const sumHtml = t => `<div><span>Subtotal</span><b>${money(t.subtotal)}</b></div><div><span>Diskon</span><b>− ${money(t.discount)}</b></div><div><span>Pajak</span><b>${money(t.tax)}</b></div><div class="grand"><span>Total</span><span>${money(t.total)}</span></div>`;

    /* --- detail --- */
    function detail() {
      const p = S.d.purchases.find(x => x.id === S.sel); if (!p) return `<section class="card">${empty('Pembelian tidak ditemukan.')}</section>`;
      const items = itemsOf(p.id), recs = receiptsOf(p.id), rem = remainingByItem(items, S.d.receipts, S.d.rItems), vendor = S.d.vendors.find(v => v.id === p.vendor_id);
      const canRecv = String(p.status).toLowerCase() === 'confirmed' && rem.some(r => r.remaining > 0);
      return `<section class="card"><div class="row between wrap"><div><button class="pu-linkbtn" data-pu="tab" data-tab="list">← Kembali ke daftar</button><h2 style="margin-top:6px">${esc(p.purchase_number)} ${statusBadge(p.status)}</h2></div></div>
      <div class="pu-form-grid" style="margin-top:14px"><div><small class="muted">Supplier</small><br><b>${esc(vName(p.vendor_id))}</b>${vendor && vendor.contact_name ? `<br><small class="muted">${esc(vendor.contact_name)}</small>` : ''}</div><div><small class="muted">Gudang tujuan</small><br><b>${esc(wName(p.warehouse_id))}</b></div><div><small class="muted">Tanggal / jatuh tempo</small><br><b>${fdate(p.purchase_date)}${p.due_date ? ' · jatuh tempo ' + fdate(p.due_date) : ''}</b></div><div><small class="muted">Pembayaran</small><br><b>${esc(PAY[p.payment_type] || p.payment_type || '—')}</b> ${esc(p.payment_method || '')}</div>${p.notes ? `<div style="grid-column:1/-1"><small class="muted">Catatan</small><br>${esc(p.notes)}</div>` : ''}</div>
      <div class="pu-table-wrap"><table class="pu-table"><thead><tr><th>Barang</th><th>Qty</th><th>Harga</th><th>Diskon</th><th>Pajak</th><th>Total</th><th>Diterima</th></tr></thead><tbody>${rem.map(r => `<tr><td><b>${esc(r.item.product_name)}</b><small>${esc(r.item.sku || '')}</small></td><td>${qty(r.ordered)} ${esc(r.item.unit)}</td><td>${money(r.item.unit_price)}</td><td>${money(r.item.discount_amount)}</td><td>${money(r.item.tax_amount)}</td><td>${money(r.item.line_total)}</td><td>${qty(r.received)} / ${qty(r.ordered)}</td></tr>`).join('') || `<tr><td colspan="7">${empty('Tidak ada item.')}</td></tr>`}</tbody></table></div>
      <div class="pu-sum">${sumHtml({ subtotal: num(p.subtotal), discount: num(p.discount_amount), tax: num(p.tax_amount), total: num(p.total_amount) })}</div>
      <div class="pu-actions">${canWrite && p.status === 'draft' ? `<button class="btn" data-pu="edit" data-id="${esc(p.id)}">Edit draft</button><button class="btn primary" data-pu="confirm" data-id="${esc(p.id)}" ${S.busy ? 'disabled' : ''}>Konfirmasi pembelian</button>` : ''}${canWrite && canRecv ? `<button class="btn primary" data-pu="new-receipt" data-id="${esc(p.id)}">Buat penerimaan barang</button>` : ''}</div>
      ${p.status !== 'draft' ? '<p class="pu-footnote">Pembelian yang sudah dikonfirmasi tidak dapat diedit.</p>' : ''}</section>
      <section class="card" style="margin-top:14px"><h2>Riwayat penerimaan</h2>${recs.length ? receiptTable(recs) : empty('Belum ada penerimaan barang.')}</section>`;
    }

    /* --- penerimaan --- */
    function receiptTable(rows) {
      return `<div class="pu-table-wrap"><table class="pu-table"><thead><tr><th>Nomor</th><th>Tanggal</th><th>Pembelian</th><th>Gudang</th><th>Item</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(r => { const p = S.d.purchases.find(x => x.id === r.purchase_id), its = S.d.rItems.filter(i => i.receipt_id === r.id); return `<tr><td><b>${esc(r.receipt_number)}</b>${r.notes ? `<small>${esc(r.notes)}</small>` : ''}</td><td>${fdate(r.receipt_date)}</td><td>${p ? `<button class="pu-linkbtn" data-pu="detail" data-id="${esc(p.id)}">${esc(p.purchase_number)}</button>` : '—'}</td><td>${esc(wName(r.warehouse_id))}</td><td>${its.map(i => `${esc(i.product_name)}: ${qty(i.received_quantity)} ${esc(i.unit)}`).join('<br>') || '—'}</td><td>${statusBadge(r.status)}</td><td>${canWrite && r.status === 'draft' ? `<button class="btn sm primary" data-pu="post" data-id="${esc(r.id)}" ${S.busy ? 'disabled' : ''}>Posting</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
    }
    function receipts() {
      return `<section class="card"><h2>Penerimaan barang</h2><p class="muted" style="font-size:.86rem">Stok bertambah hanya setelah penerimaan diposting. Buat penerimaan dari detail pembelian yang sudah dikonfirmasi.</p>${S.d.receipts.length ? receiptTable(S.d.receipts) : empty('Belum ada penerimaan barang.')}</section>`;
    }
    function receiptForm() {
      const f = S.rform, p = f && S.d.purchases.find(x => x.id === f.purchase_id); if (!p) return `<section class="card">${empty('Pilih pembelian terlebih dahulu.')}</section>`;
      return `<section class="card"><button class="pu-linkbtn" data-pu="detail" data-id="${esc(p.id)}">← Kembali ke ${esc(p.purchase_number)}</button><h2 style="margin-top:6px">Penerimaan barang · ${esc(p.purchase_number)}</h2><p class="muted" style="font-size:.86rem">Supplier: ${esc(vName(p.vendor_id))}. Penerimaan parsial didukung: isi kuantitas yang benar-benar diterima, 0 untuk melewati item.</p>
      <form data-pform="receipt" class="pu-product-form"><div class="pu-form-grid"><div class="field"><label>Tanggal penerimaan *</label><input class="input" type="date" data-pr="receipt_date" value="${esc(f.receipt_date)}" required></div>
      <div class="field"><label>Gudang *</label><select class="select" data-pr="warehouse_id" required>${opt(S.d.warehouses.filter(w => w.active !== false), f.warehouse_id, w => w.name, 'Pilih gudang')}</select></div>
      <div class="field" style="grid-column:1/-1"><label>Catatan kondisi barang</label><input class="input" data-pr="notes" maxlength="500" value="${esc(f.notes)}" placeholder="Contoh: 2 dus penyok"></div></div>
      <div class="pu-table-wrap"><table class="pu-table"><thead><tr><th>Barang</th><th>Dipesan</th><th>Sudah diterima</th><th>Sisa</th><th>Diterima sekarang</th></tr></thead><tbody>${f.rows.map((r, i) => `<tr><td><b>${esc(r.item.product_name)}</b><small>${esc(r.item.sku || '')}</small></td><td>${qty(r.ordered)} ${esc(r.item.unit)}</td><td>${qty(r.received)}</td><td>${qty(r.remaining)}</td><td><input class="input" style="min-width:110px" type="number" min="0" max="${esc(r.remaining)}" step="0.001" inputmode="decimal" data-pri="${i}" value="${esc(r.qty)}" ${r.remaining <= 0 ? 'disabled' : ''}></td></tr>`).join('')}</tbody></table></div>
      <div class="pu-actions"><button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>Simpan draft penerimaan</button><button class="btn" type="button" data-pu="detail" data-id="${esc(p.id)}">Batal</button></div></form></section>`;
    }

    /* --- supplier --- */
    function suppliers() {
      const rows = S.d.vendors.map(v => { const ps = S.d.purchases.filter(p => p.vendor_id === v.id && counted(p)); return { v, n: ps.length, total: rnd(ps.reduce((s, p) => s + num(p.total_amount), 0)) }; });
      return `<section class="card"><div class="row between wrap"><div><h2>Supplier</h2><p class="muted" style="font-size:.86rem">Memakai master vendor yang sama dengan RADAR Expense.</p></div>${canWrite ? '<button class="btn primary" data-pu="add-supplier">+ Tambah supplier</button>' : ''}</div>
      ${S.supForm ? `<form data-pform="supplier" class="pu-product-form"><div class="pu-form-grid"><div class="field"><label>Nama supplier *</label><input class="input" name="name" required maxlength="160"></div><div class="field"><label>Kontak</label><input class="input" name="contact" maxlength="160"></div><div class="field" style="grid-column:1/-1"><label>Catatan</label><input class="input" name="notes" maxlength="500"></div></div><div class="row wrap"><button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>Simpan supplier</button><button class="btn" type="button" data-pu="cancel-supplier">Batal</button></div></form>` : ''}
      ${rows.length ? `<div class="pu-table-wrap"><table class="pu-table"><thead><tr><th>Supplier</th><th>Kontak</th><th>Transaksi</th><th>Total pembelian</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.v.name)}</b>${r.v.is_active === false ? '<small>Nonaktif</small>' : ''}</td><td>${esc(r.v.contact_name || '—')}</td><td>${r.n}</td><td>${money(r.total)}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada supplier.')}</section>`;
    }

    /* --- laporan --- */
    function reports() {
      const r = S.rep, kinds = [['daily', 'Harian'], ['monthly', 'Bulanan'], ['yearly', 'Tahunan'], ['supplier', 'Per supplier'], ['product', 'Per produk'], ['payment', 'Tunai vs kredit'], ['price', 'Riwayat harga beli'], ['status', 'Status pembelian']];
      const ps = S.d.purchases.filter(p => (!r.from || p.purchase_date >= r.from) && (!r.to || p.purchase_date <= r.to));
      const cps = ps.filter(counted), ids = new Set(cps.map(p => p.id)), its = S.d.items.filter(i => ids.has(i.purchase_id));
      const tbl = (head, rows) => rows.length ? `<div class="pu-table-wrap"><table class="pu-table"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(c => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : empty('Tidak ada data pada rentang ini.');
      const byKey = (kf) => groupSum(cps, kf, p => num(p.total_amount)).sort((a, b) => a.key < b.key ? -1 : 1).map(x => [esc(x.key), x.count, money(x.total)]);
      let out;
      if (r.kind === 'daily') out = tbl(['Tanggal', 'Transaksi', 'Total'], byKey(p => p.purchase_date).map(c => [fdate(c[0]), c[1], c[2]]));
      else if (r.kind === 'monthly') out = tbl(['Bulan', 'Transaksi', 'Total'], byKey(p => String(p.purchase_date).slice(0, 7)));
      else if (r.kind === 'yearly') out = tbl(['Tahun', 'Transaksi', 'Total'], byKey(p => String(p.purchase_date).slice(0, 4)));
      else if (r.kind === 'supplier') out = tbl(['Supplier', 'Transaksi', 'Total'], groupSum(cps, p => vName(p.vendor_id), p => num(p.total_amount)).sort((a, b) => b.total - a.total).map(x => [esc(x.key), x.count, money(x.total)]));
      else if (r.kind === 'product') { const pm = new Map(); its.forEach(i => { const k = i.product_name + '|' + i.unit; const e = pm.get(k) || { name: i.product_name, unit: i.unit, q: 0, t: 0 }; e.q = rnd(e.q + num(i.quantity)); e.t = rnd(e.t + num(i.line_total)); pm.set(k, e); }); out = tbl(['Produk', 'Kuantitas', 'Total'], [...pm.values()].sort((a, b) => b.t - a.t).map(e => [esc(e.name), qty(e.q) + ' ' + esc(e.unit), money(e.t)])); }
      else if (r.kind === 'payment') out = tbl(['Jenis', 'Transaksi', 'Total'], groupSum(cps, p => PAY[p.payment_type] || p.payment_type || '—', p => num(p.total_amount)).map(x => [esc(x.key), x.count, money(x.total)]));
      else if (r.kind === 'status') out = tbl(['Status', 'Transaksi', 'Total'], groupSum(ps, p => (STATUS[p.status] || [p.status])[0], p => num(p.total_amount)).map(x => [esc(x.key), x.count, money(x.total)]));
      else { const pid = r.product, rows = its.filter(i => i.product_id === pid).map(i => ({ i, p: S.d.purchases.find(x => x.id === i.purchase_id) })).sort((a, b) => a.p.purchase_date < b.p.purchase_date ? 1 : -1); out = `<div class="field" style="max-width:420px;margin-top:14px"><label>Produk</label><select class="select" data-pr2="product">${opt(S.d.products, pid, p => p.name + ' · ' + p.sku, 'Pilih produk')}</select></div>` + (pid ? tbl(['Tanggal', 'Supplier', 'Pembelian', 'Qty', 'Harga beli'], rows.map(x => [fdate(x.p.purchase_date), esc(vName(x.p.vendor_id)), esc(x.p.purchase_number), qty(x.i.quantity) + ' ' + esc(x.i.unit), money(x.i.unit_price)])) : empty('Pilih produk untuk melihat riwayat harga beli.')); }
      return `<section class="card"><h2>Laporan pembelian</h2><p class="muted" style="font-size:.86rem">Hanya pembelian organisasi aktif. Draft dan pembelian batal tidak dihitung (kecuali laporan Status).</p>
      <div class="pu-filters" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="field"><label>Laporan</label><select class="select" data-pr2="kind">${kinds.map(([k, l]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div class="field"><label>Dari</label><input class="input" type="date" data-pr2="from" value="${esc(r.from)}"></div><div class="field"><label>Sampai</label><input class="input" type="date" data-pr2="to" value="${esc(r.to)}"></div></div>${out}</section>`;
    }

    /* ---------- aksi ---------- */
    function syncTotals() { const el = host.querySelector('#pu-sum'); if (el && S.form) el.innerHTML = sumHtml(totalsOf(S.form.lines)); }
    async function guarded(fn) {
      if (S.busy) return; S.busy = true; draw();
      try { await fn(); } catch (e) { toast(errText(e), true); S.error = ''; }
      S.busy = false; if (alive) draw();
    }
    async function insertWithNumber(table, row, prefix) {
      for (let a = 0; a < 3; a++) {
        const r = await eco().from(table).insert(Object.assign({}, row, { [prefix.col]: prefix.p + '-' + stamp() + '-' + rand(5) })).select('id').single();
        if (r.error && r.error.code === '23505' && /number/i.test(r.error.message || '') && a < 2) continue;
        return ok(r);
      }
    }
    async function saveDraft() {
      const f = S.form, err = validateLines(f.lines);
      if (!f.vendor_id) throw new Error('Pilih supplier.'); if (!f.warehouse_id) throw new Error('Pilih gudang.'); if (!f.purchase_date) throw new Error('Isi tanggal pembelian.');
      if (f.payment_type === 'credit' && (!f.due_date || f.due_date < f.purchase_date)) throw new Error('Jatuh tempo wajib diisi dan tidak boleh sebelum tanggal pembelian.');
      if (err) throw new Error(err);
      const t = totalsOf(f.lines);
      const head = { org_id: orgId, vendor_id: f.vendor_id, warehouse_id: f.warehouse_id, purchase_date: f.purchase_date, due_date: f.payment_type === 'credit' ? f.due_date : null, payment_type: f.payment_type, payment_method: f.payment_method || null, status: 'draft', subtotal: t.subtotal, discount_amount: t.discount, tax_amount: t.tax, total_amount: t.total, notes: f.notes || null };
      const rows = pid => f.lines.map(l => { const c = lineCalc(l), p = S.d.products.find(x => x.id === l.product_id) || {}; return { org_id: orgId, purchase_id: pid, product_id: l.product_id, product_name: p.name || l.product_name, sku: p.sku || l.sku || null, unit: p.unit || l.unit || 'pcs', quantity: num(l.quantity), unit_price: num(l.unit_price), discount_amount: c.discount, tax_amount: c.tax, line_total: c.total, notes: l.notes || null }; });
      let id = f.id;
      if (id) {
        const cur = S.d.purchases.find(x => x.id === id); if (!cur || cur.status !== 'draft') throw new Error('Hanya draft yang dapat diedit.');
        ok(await eco().from('purchasing_purchases').update(Object.assign({}, head, { status: undefined, org_id: undefined })).eq('org_id', orgId).eq('id', id).eq('status', 'draft'));
        ok(await eco().from('purchasing_purchase_items').delete().eq('org_id', orgId).eq('purchase_id', id));
        ok(await eco().from('purchasing_purchase_items').insert(rows(id)));
      } else {
        const created = await insertWithNumber('purchasing_purchases', Object.assign({ created_by: S.user.id }, head), { col: 'purchase_number', p: 'PUR' }); id = created.id;
        try { ok(await eco().from('purchasing_purchase_items').insert(rows(id))); }
        catch (e) { await eco().from('purchasing_purchases').delete().eq('org_id', orgId).eq('id', id).eq('status', 'draft'); throw e; }
      }
      toast('Draft pembelian disimpan.'); S.form = null; await load(); S.sel = id; S.tab = 'detail';
    }
    async function saveReceipt() {
      const f = S.rform; if (!f.warehouse_id) throw new Error('Pilih gudang.'); if (!f.receipt_date) throw new Error('Isi tanggal penerimaan.');
      const picked = f.rows.filter(r => num(r.qty) > 0);
      if (!picked.length) throw new Error('Isi kuantitas diterima minimal pada satu item.');
      for (const r of picked) if (num(r.qty) > r.remaining) throw new Error('Kuantitas diterima melebihi sisa untuk ' + r.item.product_name + '.');
      let rec;
      for (let a = 0; a < 3; a++) {
        const r = await eco().from('purchasing_receipts').insert({ org_id: orgId, purchase_id: f.purchase_id, receipt_number: 'GR-' + stamp() + '-' + rand(5), receipt_date: f.receipt_date, warehouse_id: f.warehouse_id, status: 'draft', notes: f.notes || null, idempotency_key: f.key, created_by: S.user.id }).select('id').single();
        if (r.error && r.error.code === '23505') {
          if (/idempotency/i.test(r.error.message || '')) { const ex = ok(await eco().from('purchasing_receipts').select('id').eq('org_id', orgId).eq('idempotency_key', f.key).maybeSingle()); if (ex) { rec = ex; break; } }
          if (a < 2) continue;
        }
        rec = ok(r); break;
      }
      const have = ok(await eco().from('purchasing_receipt_items').select('id').eq('org_id', orgId).eq('receipt_id', rec.id).limit(1)) || [];
      if (!have.length) ok(await eco().from('purchasing_receipt_items').insert(picked.map(r => ({ org_id: orgId, receipt_id: rec.id, purchase_item_id: r.item.id, product_id: r.item.product_id, product_name: r.item.product_name, sku: r.item.sku || null, unit: r.item.unit, received_quantity: num(r.qty), unit_cost: num(r.item.unit_price), notes: null }))));
      toast('Draft penerimaan disimpan. Stok belum bertambah sampai diposting.'); const pid = f.purchase_id; S.rform = null; await load(); S.sel = pid; S.tab = 'detail';
    }

    function onClick(ev) {
      const el = ev.target.closest('[data-pu]'); if (!el || !host.contains(el)) return;
      const a = el.dataset.pu, id = el.dataset.id;
      if (a === 'tab') { S.tab = el.dataset.tab; S.error = ''; if (S.tab === 'new' && !S.form) S.form = newForm(null); return draw(); }
      if (a === 'reload') return load();
      if (a === 'new') { S.form = newForm(null); S.tab = 'new'; return draw(); }
      if (a === 'detail') { S.sel = id; S.tab = 'detail'; return draw(); }
      if (a === 'edit') { const p = S.d.purchases.find(x => x.id === id); if (p && p.status === 'draft') { S.form = newForm(p); S.tab = 'new'; draw(); } return; }
      if (a === 'add-line') { S.form.lines.push(blankLine()); return draw(); }
      if (a === 'rm-line') { S.form.lines.splice(Number(el.dataset.i), 1); return draw(); }
      if (a === 'cancel-form') { S.form = null; S.tab = 'list'; return draw(); }
      if (a === 'add-supplier') { S.supForm = true; return draw(); }
      if (a === 'cancel-supplier') { S.supForm = false; return draw(); }
      if (!canWrite) return;
      if (a === 'confirm') return guarded(async () => {
        ok(await eco().rpc('purchasing_confirm_purchase', { p_purchase_id: id }));
        toast('Pembelian dikonfirmasi. Stok belum berubah sampai barang diterima dan diposting.'); await load();
      });
      if (a === 'post') return guarded(async () => {
        ok(await eco().rpc('purchasing_post_receipt', { p_receipt_id: id }));
        toast('Penerimaan diposting. Stok tercatat di Inventory.'); await load();
      });
      if (a === 'new-receipt') {
        const p = S.d.purchases.find(x => x.id === id); if (!p) return;
        const rem = remainingByItem(itemsOf(id), S.d.receipts, S.d.rItems);
        S.rform = { purchase_id: id, receipt_date: today(), warehouse_id: p.warehouse_id || '', notes: '', key: uuid(), rows: rem.map(r => Object.assign({}, r, { qty: r.remaining })) };
        S.tab = 'receiptForm'; return draw();
      }
    }
    function onInput(ev) {
      const t = ev.target;
      if (t.dataset.pv && S.form) { S.form[t.dataset.pv] = t.value; if (t.dataset.rerender && ev.type === 'change') draw(); return; }
      if (t.dataset.pl && S.form) {
        const l = S.form.lines[Number(t.dataset.i)]; if (!l) return;
        if (t.dataset.pl === 'product_id') { if (ev.type !== 'change') return; const p = S.d.products.find(x => x.id === t.value); l.product_id = t.value; if (p) { l.product_name = p.name; l.sku = p.sku; l.unit = p.unit; l.unit_price = num(p.unit_cost); } return draw(); }
        l[t.dataset.pl] = t.value; return syncTotals();
      }
      if (t.dataset.pr && S.rform) { S.rform[t.dataset.pr] = t.value; return; }
      if (t.dataset.pri !== undefined && S.rform) { S.rform.rows[Number(t.dataset.pri)].qty = t.value; return; }
      if (t.dataset.pf !== undefined && ev.type === (t.tagName === 'INPUT' && t.type === 'text' ? 'input' : 'change')) { S.filter[t.dataset.pf] = t.value; const pos = t.selectionStart; draw(); const n = host.querySelector(`[data-pf="${t.dataset.pf}"]`); if (n && t.tagName === 'INPUT' && t.type === 'text') { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) {} } return; }
      if (t.dataset.pr2 !== undefined && ev.type === 'change') { S.rep[t.dataset.pr2] = t.value; draw(); }
    }
    function onSubmit(ev) {
      const f = ev.target.closest('[data-pform]'); if (!f || !host.contains(f)) return; ev.preventDefault();
      if (!canWrite) return;
      const k = f.dataset.pform;
      if (k === 'purchase') return guarded(saveDraft);
      if (k === 'receipt') return guarded(saveReceipt);
      if (k === 'supplier') return guarded(async () => {
        const v = n => (f.querySelector(`[name="${n}"]`) || {}).value || '', name = v('name').trim(); if (!name) throw new Error('Nama supplier wajib diisi.');
        ok(await eco().from('expense_vendors').insert({ org_id: orgId, name, contact_name: v('contact').trim() || null, notes: v('notes').trim() || null, created_by: S.user.id }));
        S.supForm = false; toast('Supplier disimpan.'); await load();
      });
    }
    host.addEventListener('click', onClick); host.addEventListener('input', onInput); host.addEventListener('change', onInput); host.addEventListener('submit', onSubmit);
    load();
    return { refresh: load, destroy() { alive = false; host.removeEventListener('click', onClick); host.removeEventListener('input', onInput); host.removeEventListener('change', onInput); host.removeEventListener('submit', onSubmit); host.replaceChildren(); } };
  }

  root.RadarPurchasing = Object.freeze({ mount, FEATURES, tierOf, featureOn, _pure: { lineCalc, totalsOf, validateLines, remainingByItem, groupSum, dashboardStats, monthSeries, counted } });
})(typeof self !== 'undefined' ? self : globalThis);
