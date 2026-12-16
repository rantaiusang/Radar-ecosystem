/**
 * Radar POS - browser ES module
 * Requires an initialized Supabase JS client and an authenticated user.
 * Usage: import { mountRadarPOS } from './pos.js';
 *        mountRadarPOS({ root: document.querySelector('#pos-root'), supabase, orgId });
 */

const esc = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));
const money = (value) => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0
}).format(Number(value || 0));
const makeReceipt = () => `POS-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

function mountRadarPOS({ root, supabase, orgId, onComplete = () => {} }) {
  if (!root || !supabase || !orgId) throw new Error('root, supabase, dan orgId wajib diisi.');

  const state = { user: null, products: [], registers: [], register: null, shift: null,
    cart: new Map(), search: '', discount: 0, tax: 0, busy: false };

  const styles = `
    .radar-pos{font:14px/1.45 system-ui,sans-serif;color:#172033;display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px}
    .radar-pos *{box-sizing:border-box}.rp-panel{background:#fff;border:1px solid #e5e9f0;border-radius:14px;padding:16px;min-width:0}
    .rp-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.rp-title{font-size:20px;font-weight:750;margin:0}
    .rp-muted{color:#687386}.rp-input,.rp-select{width:100%;padding:11px 12px;border:1px solid #d8deea;border-radius:9px;background:#fff;font:inherit}
    .rp-products{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:10px;margin-top:12px}
    .rp-product{border:1px solid #e5e9f0;border-radius:11px;padding:12px;text-align:left;background:#fff;cursor:pointer;min-height:92px}
    .rp-product:hover{border-color:#6477d8;background:#f8f9ff}.rp-product strong{display:block;margin-bottom:5px}.rp-btn{border:0;border-radius:9px;padding:11px 14px;background:#263a8b;color:#fff;font:inherit;font-weight:650;cursor:pointer}
    .rp-btn:disabled{opacity:.5;cursor:not-allowed}.rp-btn.secondary{background:#eef1f7;color:#263047}.rp-row{display:flex;gap:8px;align-items:center}.rp-row>*{min-width:0}.rp-cartline{display:grid;grid-template-columns:1fr auto;gap:8px;padding:11px 0;border-bottom:1px solid #edf0f5}
    .rp-qty{display:flex;align-items:center;gap:7px;margin-top:7px}.rp-qty button{border:1px solid #d8deea;background:#fff;border-radius:7px;width:27px;height:27px;cursor:pointer}
    .rp-total{display:flex;justify-content:space-between;padding:5px 0}.rp-grand{font-size:18px;font-weight:800;border-top:1px solid #e5e9f0;margin-top:8px;padding-top:12px}
    .rp-error{color:#b42318;background:#fff1f0;border-radius:9px;padding:10px;margin:10px 0}.rp-ok{color:#067647;background:#ecfdf3;border-radius:9px;padding:10px;margin:10px 0}
    @media(max-width:760px){.radar-pos{grid-template-columns:1fr}.rp-panel{padding:13px}}
  `;

  const totals = () => {
    const subtotal = [...state.cart.values()].reduce((sum, x) => sum + x.quantity * x.unit_price, 0);
    const discount = Math.min(Math.max(0, Number(state.discount) || 0), subtotal);
    const tax = Math.max(0, Number(state.tax) || 0);
    return { subtotal, discount, tax, total: Math.max(0, subtotal - discount + tax) };
  };

  function render(message = '', kind = '') {
    const { subtotal, discount, tax, total } = totals();
    root.innerHTML = `<style>${styles}</style><div class="radar-pos">
      <section class="rp-panel"><div class="rp-head"><div><p class="rp-muted" style="margin:0">RADAR BUSINESS ECOSYSTEM</p><h2 class="rp-title">Radar POS</h2></div><span class="rp-muted">${state.shift ? 'Shift aktif' : 'Shift belum aktif'}</span></div>
      <div class="rp-row"><input class="rp-input" id="rp-search" placeholder="Cari nama produk atau SKU..." value="${esc(state.search)}"><select class="rp-select" id="rp-register" style="max-width:190px"><option value="">Pilih register</option>${state.registers.map(r => `<option value="${r.id}" ${state.register?.id === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
      ${!state.shift ? `<p class="rp-muted">Pilih register, lalu buka shift kasir.</p><button class="rp-btn" id="rp-open-shift" ${!state.register ? 'disabled' : ''}>Buka shift</button>` : ''}
      <div class="rp-products">${state.products.filter(p => `${p.name} ${p.sku || ''}`.toLowerCase().includes(state.search.toLowerCase())).map(p => `<button class="rp-product" data-product="${p.id}" ${!state.shift ? 'disabled' : ''}><strong>${esc(p.name)}</strong><span class="rp-muted">${esc(p.sku || 'Tanpa SKU')}</span><br><b>${money(p.selling_price)}</b></button>`).join('') || '<p class="rp-muted">Produk tidak ditemukan.</p>'}</div></section>
      <aside class="rp-panel"><h3 style="margin:0 0 12px">Keranjang</h3><div>${[...state.cart.values()].map(x => `<div class="rp-cartline"><div><strong>${esc(x.name)}</strong><div class="rp-muted">${money(x.unit_price)} / unit</div><div class="rp-qty"><button data-minus="${x.id}">−</button><span>${x.quantity}</span><button data-plus="${x.id}">+</button></div></div><strong>${money(x.quantity * x.unit_price)}</strong></div>`).join('') || '<p class="rp-muted">Belum ada produk.</p>'}</div>
      <label class="rp-muted" for="rp-discount">Diskon transaksi (Rp)</label><input class="rp-input" id="rp-discount" type="number" min="0" value="${discount}" style="margin:5px 0 9px">
      <label class="rp-muted" for="rp-tax">Pajak (Rp)</label><input class="rp-input" id="rp-tax" type="number" min="0" value="${tax}" style="margin:5px 0 12px">
      <div class="rp-total"><span>Subtotal</span><b>${money(subtotal)}</b></div><div class="rp-total"><span>Diskon</span><b>− ${money(discount)}</b></div><div class="rp-total"><span>Pajak</span><b>${money(tax)}</b></div><div class="rp-total rp-grand"><span>Total</span><span>${money(total)}</span></div>
      <label class="rp-muted" for="rp-method">Metode pembayaran</label><select class="rp-select" id="rp-method" style="margin:5px 0 10px"><option value="cash">Tunai</option><option value="transfer">Transfer</option><option value="qris">QRIS</option></select>
      <button class="rp-btn" id="rp-checkout" style="width:100%" ${!state.shift || !state.cart.size || state.busy || total <= 0 ? 'disabled' : ''}>${state.busy ? 'Memproses...' : 'Bayar & selesaikan'}</button>
      <button class="rp-btn secondary" id="rp-clear" style="width:100%;margin-top:8px" ${state.busy ? 'disabled' : ''}>Kosongkan keranjang</button>
      ${message ? `<div class="${kind === 'error' ? 'rp-error' : 'rp-ok'}">${esc(message)}</div>` : ''}</aside></div>`;

    root.querySelector('#rp-search').addEventListener('input', e => { state.search = e.target.value; const pos = e.target.selectionStart; render(); const el = root.querySelector('#rp-search'); el.focus(); el.setSelectionRange(pos, pos); });
    root.querySelector('#rp-register').addEventListener('change', e => { state.register = state.registers.find(r => r.id === e.target.value) || null; state.shift = null; render(); });
    root.querySelectorAll('[data-product]').forEach(b => b.addEventListener('click', () => addProduct(b.dataset.product)));
    root.querySelectorAll('[data-plus]').forEach(b => b.addEventListener('click', () => changeQty(b.dataset.plus, 1)));
    root.querySelectorAll('[data-minus]').forEach(b => b.addEventListener('click', () => changeQty(b.dataset.minus, -1)));
    root.querySelector('#rp-discount').addEventListener('change', e => { state.discount = Number(e.target.value || 0); render(); });
    root.querySelector('#rp-tax').addEventListener('change', e => { state.tax = Number(e.target.value || 0); render(); });
    root.querySelector('#rp-clear').addEventListener('click', () => { state.cart.clear(); state.discount = 0; state.tax = 0; render(); });
    root.querySelector('#rp-open-shift')?.addEventListener('click', openShift);
    root.querySelector('#rp-checkout').addEventListener('click', () => checkout(root.querySelector('#rp-method').value));
  }

  function addProduct(id) {
    const p = state.products.find(x => x.id === id); if (!p) return;
    const current = state.cart.get(id);
    state.cart.set(id, { id, name: p.name, sku: p.sku, unit_price: Number(p.selling_price), quantity: (current?.quantity || 0) + 1, inventory_product_id: p.inventory_product_id });
    render();
  }
  function changeQty(id, delta) {
    const item = state.cart.get(id); if (!item) return;
    item.quantity += delta; if (item.quantity <= 0) state.cart.delete(id); else state.cart.set(id, item); render();
  }

  async function load() {
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError; state.user = auth.user;
    if (!state.user) throw new Error('Silakan login terlebih dahulu.');
    const [products, registers] = await Promise.all([
      supabase.schema('eco').from('pos_products').select('id,name,sku,selling_price,inventory_product_id').eq('org_id', orgId).order('name'),
      supabase.schema('eco').from('pos_registers').select('id,name,warehouse_id,active').eq('org_id', orgId).eq('active', true).order('name')
    ]);
    if (products.error) throw products.error; if (registers.error) throw registers.error;
    state.products = products.data || []; state.registers = registers.data || [];
    if (state.registers.length === 1) state.register = state.registers[0];
    if (state.register) await findOpenShift();
    render();
  }

  async function findOpenShift() {
    const { data, error } = await supabase.schema('eco').from('pos_shifts').select('id,register_id,cashier_id,status')
      .eq('org_id', orgId).eq('register_id', state.register.id).eq('cashier_id', state.user.id).eq('status', 'open').maybeSingle();
    if (error) throw error; state.shift = data;
  }

  async function openShift() {
    try {
      const { data, error } = await supabase.schema('eco').from('pos_shifts').insert({
        org_id: orgId, register_id: state.register.id, cashier_id: state.user.id, opening_cash: 0
      }).select('id,register_id,cashier_id,status').single();
      if (error) throw error; state.shift = data; render('Shift kasir berhasil dibuka.');
    } catch (e) { render(e.message, 'error'); }
  }

  async function checkout(method) {
    if (state.busy) return; state.busy = true; render();
    try {
      const t = totals();
      if (!state.shift || !state.cart.size || t.total <= 0) throw new Error('Shift, keranjang, atau total transaksi tidak valid.');
      const receipt = makeReceipt();
      const { data: sale, error: saleError } = await supabase.schema('eco').from('pos_sales').insert({
        org_id: orgId, register_id: state.register.id, shift_id: state.shift.id, cashier_id: state.user.id,
        receipt_number: receipt, subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total, status: 'draft'
      }).select('id').single();
      if (saleError) throw saleError;
      const items = [...state.cart.values()].map(x => ({
        org_id: orgId, sale_id: sale.id, product_id: x.id, inventory_product_id: x.inventory_product_id || null,
        product_name: x.name, sku: x.sku || null, quantity: x.quantity, unit_price: x.unit_price,
        discount: 0, line_total: x.quantity * x.unit_price
      }));
      const { error: itemError } = await supabase.schema('eco').from('pos_sale_items').insert(items);
      if (itemError) throw itemError;
      const { error: rpcError } = await supabase.schema('eco').rpc('pos_complete_sale', {
        p_org: orgId, p_sale: sale.id, p_payment_method: method, p_amount: t.total, p_reference: null
      });
      if (rpcError) throw rpcError;
      state.cart.clear(); state.discount = 0; state.tax = 0; state.busy = false;
      render(`Transaksi berhasil. No. struk: ${receipt}`); onComplete({ saleId: sale.id, receiptNumber: receipt, total: t.total });
    } catch (e) { state.busy = false; render(`Checkout gagal: ${e.message}`, 'error'); }
  }

  load().catch(e => render(`Gagal memuat Radar POS: ${e.message}`, 'error'));
  return { refresh: load, destroy: () => { root.replaceChildren(); } };
}

;window.RadarPOS = Object.freeze({ mount: mountRadarPOS });
