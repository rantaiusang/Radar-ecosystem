/*
 * RADAR — rancangan paket, harga, dan tampilan halaman Langganan (informasi saja).
 *
 * Batasan yang disengaja:
 *  - Hanya menampilkan. Tidak ada pembayaran, tidak ada pembelian/aktivasi paket, tidak ada akses jaringan/database.
 *  - Tidak membaca atau mengubah status Premium Radar Nota; bagian itu tetap dirender app.js dari tabel subscriptions lama.
 *  - Tidak mengubah hak akses produk (packages/entitlements tetap satu-satunya sumber hak akses).
 *  - Cara kerja: app.js merender kartu paket lama (.plan-grid). Modul ini hanya mengganti blok "Bandingkan paket" itu
 *    di DOM dengan tampilan baru, tanpa menyentuh app.js. Bila modul ini gagal, tampilan lama tetap berjalan.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RadarPricing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ANNUAL_DISCOUNT_PCT = 15;

  // Label modul untuk tampilan. Status (live/beta/planned) diambil dari RadarEnt bila tersedia.
  const MODULES = [
    ['nota', 'RADAR Nota'], ['expense', 'RADAR Expense'], ['accounting', 'RADAR Accounting'], ['pos', 'RADAR POS'],
    ['inventory', 'RADAR Inventory'], ['crm', 'RADAR CRM'], ['tax', 'RADAR Tax'], ['hr', 'RADAR HR'],
    ['sign', 'RADAR SIGN'], ['erp', 'RADAR ERP']
  ];
  const FEATURES = [
    ['audit_log', 'Audit log'], ['multi_branch', 'Multi-cabang'], ['approval_workflow', 'Approval workflow'], ['api', 'Akses API'],
    ['multi_entity', 'Multi-entitas'], ['sso', 'Single Sign-On (SSO)'], ['consolidation', 'Laporan konsolidasi']
  ];

  const PRO_MODULES = ['nota', 'expense', 'accounting', 'pos', 'inventory', 'crm', 'tax'];
  const PRO_FEATURES = ['audit_log', 'multi_branch'];

  // null pada limits = berdasarkan kontrak (Enterprise). Harga dalam Rupiah per bulan.
  const PLANS = [
    { key: 'free', name: 'Free', tagline: 'Untuk mencoba RADAR Nota', monthly: 0,
      limits: { users: 1, branches: 1, tx: 50, storageMb: 100 },
      modules: ['nota'], features: [], highlights: ['RADAR Nota'] },
    { key: 'starter', name: 'Starter', tagline: 'Usaha kecil yang mulai mencatat pengeluaran', monthly: 99000,
      limits: { users: 3, branches: 1, tx: 500, storageMb: 1024 },
      modules: ['nota', 'expense'], features: [], highlights: ['RADAR Nota', 'RADAR Expense'] },
    { key: 'professional', name: 'Professional', tagline: 'Operasional lengkap untuk bisnis yang bertumbuh', monthly: 299000, featured: true,
      limits: { users: 10, branches: 2, tx: 5000, storageMb: 5120 },
      modules: PRO_MODULES, features: PRO_FEATURES,
      highlights: ['RADAR Nota', 'RADAR Expense', 'RADAR Accounting', 'RADAR POS', 'RADAR Inventory', 'RADAR CRM', 'RADAR Tax', 'Audit log', 'Multi-cabang'] },
    { key: 'business', name: 'Business', tagline: 'Banyak tim, cabang, dan alur persetujuan', monthly: 799000,
      limits: { users: 50, branches: 10, tx: 50000, storageMb: 51200 },
      modules: PRO_MODULES.concat(['hr', 'sign']), features: PRO_FEATURES.concat(['approval_workflow', 'api']),
      highlights: ['Seluruh modul Professional', 'RADAR HR', 'RADAR SIGN', 'Approval workflow', 'Akses API'] },
    { key: 'enterprise', name: 'Enterprise', tagline: 'Grup perusahaan dengan kebutuhan khusus', startingAt: 2500000, custom: true,
      limits: { users: null, branches: null, tx: null, storageMb: null },
      modules: PRO_MODULES.concat(['hr', 'sign', 'erp']), features: FEATURES.map(f => f[0]),
      highlights: ['Seluruh modul RADAR termasuk ERP', 'Multi-entitas', 'Single Sign-On (SSO)', 'Laporan konsolidasi', 'Dukungan dan implementasi khusus'] }
  ];

  const ADDONS = [
    { key: 'extra_user', name: 'Pengguna tambahan', price: 15000, unit: 'per pengguna per bulan' },
    { key: 'extra_branch', name: 'Cabang tambahan', price: 75000, unit: 'per cabang per bulan' },
    { key: 'extra_storage_10gb', name: 'Tambahan penyimpanan 10 GB', price: 25000, unit: 'per bulan' }
  ];

  /** Format Rupiah Indonesia: Rp1.009.800 (tanpa bergantung pada data locale peramban). */
  function rupiah(n) {
    const s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (n < 0 ? '-Rp' : 'Rp') + s;
  }
  /** Total setahun setelah diskon 15% (aritmatika bilangan bulat, tanpa pecahan floating-point). */
  const annualTotal = monthly => Math.round(monthly * 12 * (100 - ANNUAL_DISCOUNT_PCT) / 100);
  const annualPerMonth = monthly => Math.round(annualTotal(monthly) / 12);
  const annualSaving = monthly => monthly * 12 - annualTotal(monthly);
  const getPlan = k => PLANS.find(p => p.key === k) || null;

  const fmtNum = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fmtStorage = mb => mb >= 1024 ? fmtNum(mb / 1024) + ' GB' : mb + ' MB';
  const CONTRACT = 'Sesuai kontrak';
  const limitText = (plan, k) => {
    const v = plan.limits[k];
    if (v === null) return CONTRACT;
    return k === 'storageMb' ? fmtStorage(v) : fmtNum(v);
  };

  /* ------------------------------------------------------------------ tampilan ------------------------------------------------------------------ */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function priceBlock(p) {
    if (p.custom) {
      return `<div class="pr-price"><span class="pr-amt">Mulai ${rupiah(p.startingAt)}</span><span class="pr-per">/bulan</span></div>
        <p class="pr-year">Harga khusus, ditetapkan sesuai kontrak.</p>`;
    }
    if (p.monthly === 0) {
      return `<div class="pr-price"><span class="pr-amt">${rupiah(0)}</span><span class="pr-per">/bulan</span></div>
        <p class="pr-year">Tanpa biaya.</p>`;
    }
    return `<div class="pr-price"><span class="pr-amt">${rupiah(p.monthly)}</span><span class="pr-per">/bulan</span></div>
      <p class="pr-year"><strong>Tahunan: ${rupiah(annualTotal(p.monthly))}/tahun</strong><br>
      setara ${rupiah(annualPerMonth(p.monthly))}/bulan, hemat ${rupiah(annualSaving(p.monthly))} (diskon ${ANNUAL_DISCOUNT_PCT}%)</p>`;
  }

  function cardHtml(p, currentKey, moduleStatus) {
    const cur = currentKey === p.key;
    const chipOf = h => {
      const m = MODULES.find(x => x[1] === h);
      const planned = m && moduleStatus(m[0]) === 'planned';
      return `<span class="badge${planned ? ' pr-planned' : ''}">${esc(h)}${planned ? ' · segera' : ''}</span>`;
    };
    // Daftar panjang dilipat: 4 pertama selalu terlihat, sisanya lewat "Lihat semua fitur" (hanya bila sisa >= 2).
    const SHOW = 4, rest = p.highlights.length - SHOW >= 2 ? p.highlights.slice(SHOW) : [];
    const chipsHtml = `<div class="plan-chips">${p.highlights.slice(0, rest.length ? SHOW : undefined).map(chipOf).join('')}</div>`
      + (rest.length ? `<details class="pr-more"><summary>Lihat semua fitur (+${rest.length})</summary><div class="plan-chips">${rest.map(chipOf).join('')}</div></details>` : '');
    return `<article class="card pr-card${p.featured ? ' pr-featured' : ''}" data-plan="${p.key}">
      ${p.featured ? '<span class="pr-ribbon">★ Paket Unggulan</span>' : ''}
      <header class="plan-head"><h3>${esc(p.name)}</h3>${cur ? '<span class="badge plan">Paket saat ini</span>' : ''}${p.custom ? '<span class="badge vio">Harga khusus</span>' : ''}</header>
      <p class="muted pr-tag">${esc(p.tagline)}</p>
      ${priceBlock(p)}
      <ul class="plan-limits">
        <li>${p.limits.users === null ? 'Pengguna ' + CONTRACT.toLowerCase() : limitText(p, 'users') + ' pengguna'}</li>
        <li>${p.limits.branches === null ? 'Cabang ' + CONTRACT.toLowerCase() : limitText(p, 'branches') + ' cabang'}</li>
        <li>${p.limits.tx === null ? 'Kapasitas transaksi ' + CONTRACT.toLowerCase() : limitText(p, 'tx') + ' transaksi per bulan'}</li>
        <li>${p.limits.storageMb === null ? 'Penyimpanan ' + CONTRACT.toLowerCase() : limitText(p, 'storageMb') + ' penyimpanan'}</li>
      </ul>
      ${chipsHtml}
      <div class="plan-cta"><button type="button" class="btn sm block" disabled aria-disabled="true">Segera Hadir</button>
        <p class="faint pr-cap">Pembelian belum tersedia</p></div></article>`;
  }

  function tableHtml(moduleStatus, currentKey) {
    const yes = '<span class="pr-yes" aria-label="Termasuk">✓</span>', no = '<span class="pr-no" aria-label="Tidak termasuk">—</span>';
    const head = PLANS.map(p => `<th scope="col"${p.featured ? ' class="pr-col-feat"' : ''}>${esc(p.name)}</th>`).join('');
    const cell = (p, html) => `<td${p.featured ? ' class="pr-col-feat"' : ''}>${html}</td>`;
    const row = (label, fn) => `<tr><th scope="row">${label}</th>${PLANS.map(p => cell(p, fn(p))).join('')}</tr>`;
    const group = t => `<tr class="pr-group"><th colspan="${PLANS.length + 1}" scope="colgroup">${t}</th></tr>`;
    const price = p => p.custom ? 'Mulai ' + rupiah(p.startingAt) : rupiah(p.monthly);
    const yearly = p => p.custom ? 'Sesuai kontrak' : p.monthly === 0 ? rupiah(0) : rupiah(annualTotal(p.monthly));
    const perMonthYearly = p => p.custom ? 'Sesuai kontrak' : p.monthly === 0 ? rupiah(0) : rupiah(annualPerMonth(p.monthly));
    // Mobile: pemilih paket (radio + CSS, tanpa JS/tombol) menampilkan satu kolom paket; desktop tetap tabel lengkap.
    const sel = PLANS.some(p => p.key === currentKey) ? currentKey : (PLANS.find(p => p.featured) || PLANS[0]).key;
    const picker = `<div class="pr-cmp-tabs" role="radiogroup" aria-label="Pilih paket yang ingin dilihat">${PLANS.map(p => `<input type="radio" name="pr-cmp" id="pr-cmp-${p.key}" class="pr-cmp-in"${p.key === sel ? ' checked' : ''}><label for="pr-cmp-${p.key}">${esc(p.name)}${p.key === currentKey ? '<span class="pr-cmp-cur" aria-label="paket saat ini"></span>' : ''}</label>`).join('')}</div>`;
    return `<div class="pr-cmp">${picker}<div class="pr-table-wrap" tabindex="0" role="region" aria-label="Perbandingan paket"><table class="pr-table">
      <thead><tr><th scope="col">Rincian</th>${head}</tr></thead><tbody>
      ${group('Harga')}
      ${row('Per bulan', price)}
      ${row('Per tahun (diskon ' + ANNUAL_DISCOUNT_PCT + '%)', yearly)}
      ${row('Setara per bulan (tahunan)', perMonthYearly)}
      ${group('Batas')}
      ${row('Pengguna', p => limitText(p, 'users'))}
      ${row('Cabang', p => limitText(p, 'branches'))}
      ${row('Transaksi per bulan', p => limitText(p, 'tx'))}
      ${row('Penyimpanan', p => limitText(p, 'storageMb'))}
      ${group('Modul')}
      ${MODULES.map(([k, label]) => row(esc(label) + (moduleStatus(k) === 'planned' ? ' <span class="faint">(segera)</span>' : ''), p => p.modules.includes(k) ? yes : no)).join('')}
      ${group('Fitur')}
      ${FEATURES.map(([k, label]) => row(esc(label), p => p.features.includes(k) ? yes : no)).join('')}
      </tbody></table></div></div>`;
  }

  function addonHtml() {
    return `<section class="stack pr-addons" style="gap:10px"><div class="row between wrap"><h2>Add-on</h2><span class="badge warn">Segera Hadir</span></div>
      <p class="muted" style="font-size:.88rem">Direncanakan sebagai tambahan di atas paket. Hanya informasi; belum dapat dibeli atau diaktifkan.</p>
      <div class="pr-addon-grid">${ADDONS.map(a => `<div class="card pr-addon"><strong>${esc(a.name)}</strong>
        <div class="pr-addon-price">${rupiah(a.price)}</div><div class="muted" style="font-size:.82rem">${esc(a.unit)}</div></div>`).join('')}</div></section>`;
  }

  function sectionHtml(currentKey, moduleStatus) {
    return `<section class="stack pr-wrap" data-pricing="1" style="gap:14px">
      <div class="row between wrap"><h2>Bandingkan paket</h2><span class="badge warn">Rancangan harga · belum aktif</span></div>
      <div class="notice">Harga adalah rancangan RADAR sebagai informasi, bukan transaksi yang sudah aktif. Harga tahunan diskon ${ANNUAL_DISCOUNT_PCT}%.
        Status Premium Radar Nota dibaca <strong>terpisah</strong> dari tabel subscriptions Radar Nota dan tidak otomatis sama dengan Professional atau Business. Pembelian paket belum tersedia.</div>
      <div class="plan-grid pr-grid-live">${PLANS.map(p => cardHtml(p, currentKey, moduleStatus)).join('')}</div>
      <h2 style="margin-top:6px">Perbandingan lengkap</h2>
      ${tableHtml(moduleStatus, currentKey)}
      ${addonHtml()}</section>`;
  }

  /* ------------------------------------------------------------------ pemasangan ke DOM ------------------------------------------------------------------ */
  function enhance(rootEl) {
    const grid = rootEl.querySelector('.plan-grid:not(.pr-grid-live)');
    if (!grid) return false;
    const E = typeof window !== 'undefined' ? window.RadarEnt : null;
    const moduleStatus = k => { const p = E && E.getProduct ? E.getProduct(k) : null; return p ? p.status : 'live'; };
    // Pertahankan penanda "Paket saat ini" yang sudah dihitung app.js (termasuk pengecualian Premium Radar Nota pada Free).
    let currentKey = null;
    grid.querySelectorAll('.plan-card').forEach(c => {
      const h = c.querySelector('h3'), name = h ? h.textContent.trim() : '';
      const plan = PLANS.find(p => p.name === name);
      if (plan && c.querySelector('.badge.plan')) currentKey = plan.key;
    });
    const parent = grid.parentNode, prev = grid.previousElementSibling;
    if (prev && prev.tagName === 'H2' && /Bandingkan paket/i.test(prev.textContent)) prev.remove();
    const holder = document.createElement('div');
    holder.innerHTML = sectionHtml(currentKey, moduleStatus);
    parent.replaceChild(holder.firstElementChild, grid);
    // Teks mode prototipe lama menyebut simulasi pilih paket yang tidak lagi tampil.
    parent.querySelectorAll('.notice.warn').forEach(n => {
      if (/^Mode prototipe: perubahan paket/.test(n.textContent.trim())) n.textContent = 'Mode prototipe: memakai data demo lokal. Pembelian dan perubahan paket belum tersedia.';
    });
    return true;
  }

  function start() {
    const rootEl = document.getElementById('root');
    if (!rootEl || typeof MutationObserver === 'undefined') return;
    const run = () => { try { enhance(rootEl); } catch (e) { if (window.__errs) window.__errs.push('pricing: ' + (e && e.message || e)); } };
    new MutationObserver(run).observe(rootEl, { childList: true, subtree: true });
    run();
  }

  if (typeof document !== 'undefined' && typeof window !== 'undefined') start();

  return { ANNUAL_DISCOUNT_PCT, PLANS, ADDONS, MODULES, FEATURES, rupiah, annualTotal, annualPerMonth, annualSaving, getPlan, enhance, sectionHtml };
});
