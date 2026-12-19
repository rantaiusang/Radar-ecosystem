/*
 * RADAR — tampilan halaman Langganan (informasi saja).
 *
 * Sumber data: katalog paket yang dimuat packages/entitlements (produksi: eco.plans + eco.products; mock: katalog demo).
 * Modul ini TIDAK menyimpan harga, kuota, atau hak modul. Yang ada di sini hanya teks pemasaran per paket (COPY),
 * label tampilan, dan add-on rancangan yang HANYA tampil pada katalog demo.
 *
 * Batasan yang disengaja:
 *  - Hanya menampilkan. Tidak ada pembayaran, tidak ada pembelian/aktivasi paket, tidak ada akses jaringan/database.
 *  - Hanya paket aktif (is_active) yang ditampilkan. Paket nonaktif (mis. Premium) tidak pernah ditawarkan.
 *  - Paket kontrak khusus (Enterprise) ditampilkan sebagai "Harga sesuai kontrak", bukan Rp0.
 *  - Katalog belum siap / gagal: tidak ada kartu dan tidak ada tombol; tampilan lama dari app.js dibiarkan.
 *  - Cara kerja: app.js merender kartu paket (.plan-grid). Modul ini mengganti blok itu di DOM dengan tampilan baru.
 *    Bila modul ini gagal, tampilan dari app.js tetap berjalan.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RadarPricing = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Teks pemasaran per paket (presentasi saja, bukan data produk/harga/kuota).
  const COPY = {
    free: { tagline: 'Untuk mencoba RADAR Nota' },
    starter: { tagline: 'Usaha kecil yang mulai mencatat pengeluaran' },
    professional: { tagline: 'Operasional lengkap untuk bisnis yang bertumbuh', featured: true },
    business: { tagline: 'Banyak tim, cabang, dan alur persetujuan' },
    enterprise: { tagline: 'Grup perusahaan dengan kebutuhan khusus' }
  };
  const FEATURE_LABELS = {
    audit_log: 'Audit log', multi_branch: 'Multi-cabang', approval_workflow: 'Approval workflow', api: 'Akses API',
    multi_entity: 'Multi-entitas', sso: 'Single Sign-On (SSO)', consolidation: 'Laporan konsolidasi'
  };
  // Add-on rancangan: BUKAN data produksi. Hanya tampil pada katalog demo.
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
  const fmtNum = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const globalEnt = () => (typeof window !== 'undefined' && window.RadarEnt) || null;

  /**
   * Model tampilan paket dari katalog. Hanya paket aktif. Harga tahunan dibaca dari database; selisih/hemat
   * dihitung dari harga bulanan dan tahunan yang ada, tidak memakai persentase diskon tetap.
   */
  function viewPlans(E) {
    return E.offeredPlans().map(p => {
      const copy = COPY[p.key] || {};
      const m = p.price_monthly, y = p.price_yearly;
      const hasYear = !p.custom_contract && m > 0 && y > 0;
      return {
        key: p.key, name: p.name, tagline: copy.tagline || '', featured: !!copy.featured, custom: !!p.custom_contract,
        monthly: m, yearly: hasYear ? y : null, yearlyPerMonth: hasYear ? Math.round(y / 12) : null,
        yearlySaving: hasYear ? m * 12 - y : null, yearlyMissing: !p.custom_contract && m > 0 && !hasYear,
        trialDays: p.trial_days, limits: p.limits, products: p.products, features: p.features
      };
    });
  }

  /* ------------------------------------------------------------------ tampilan ------------------------------------------------------------------ */
  const UNKNOWN = 'Belum terbaca', UNLIMITED = 'Tanpa batas', CONTRACT = 'Sesuai kontrak';
  const limitText = (p, k, unit) => {
    if (p.custom) return CONTRACT;
    const v = p.limits[k];
    if (v === undefined) return UNKNOWN;
    if (v === null) return UNLIMITED;
    return fmtNum(v) + (unit ? ' ' + unit : '');
  };

  function priceBlock(p) {
    if (p.custom) {
      return `<div class="pr-price"><span class="pr-amt">Harga sesuai kontrak</span></div>
        <p class="pr-year">Ditetapkan lewat penawaran khusus. Bukan paket gratis.</p>`;
    }
    if (p.monthly === null) return '<div class="pr-price"><span class="pr-amt">Harga belum tersedia</span></div>';
    if (p.monthly === 0) {
      return `<div class="pr-price"><span class="pr-amt">${rupiah(0)}</span><span class="pr-per">/bulan</span></div><p class="pr-year">Tanpa biaya.</p>`;
    }
    const trial = p.trialDays > 0 ? `<br>Uji coba ${p.trialDays} hari` : '';
    const year = p.yearly !== null
      ? `<strong>Tahunan: ${rupiah(p.yearly)}/tahun</strong><br>setara ${rupiah(p.yearlyPerMonth)}/bulan, hemat ${rupiah(p.yearlySaving)}`
      : 'Harga tahunan belum tersedia.';
    return `<div class="pr-price"><span class="pr-amt">${rupiah(p.monthly)}</span><span class="pr-per">/bulan</span></div><p class="pr-year">${year}${trial}</p>`;
  }

  function cta(p, contactUrl) {
    if (p.custom) {
      return contactUrl
        ? `<div class="plan-cta"><a class="btn sm block" href="${esc(contactUrl)}" rel="noopener">Minta penawaran</a><p class="faint pr-cap">Paket kontrak khusus</p></div>`
        : '<div class="plan-cta"><p class="faint pr-cap">Hubungi tim RADAR untuk penawaran kontrak.</p></div>';
    }
    return `<div class="plan-cta"><button type="button" class="btn sm block" disabled aria-disabled="true">Segera Hadir</button>
        <p class="faint pr-cap">Pembelian belum tersedia</p></div>`;
  }

  function cardHtml(p, currentKey, E, contactUrl) {
    const cur = currentKey === p.key;
    const chips = [];
    p.products.forEach(k => { const pr = E.getProduct(k); if (pr) chips.push({ label: pr.name.replace(/^radar\s+/i, 'RADAR '), planned: pr.status === 'planned' }); });
    p.features.forEach(f => chips.push({ label: FEATURE_LABELS[f] || f, planned: false }));
    const chipOf = c => `<span class="badge${c.planned ? ' pr-planned' : ''}">${esc(c.label)}${c.planned ? ' · segera' : ''}</span>`;
    // Daftar panjang dilipat: 4 pertama selalu terlihat, sisanya lewat "Lihat semua fitur" (hanya bila sisa >= 2).
    const SHOW = 4, rest = chips.length - SHOW >= 2 ? chips.slice(SHOW) : [];
    const chipsHtml = `<div class="plan-chips">${chips.slice(0, rest.length ? SHOW : undefined).map(chipOf).join('')}</div>`
      + (rest.length ? `<details class="pr-more"><summary>Lihat semua fitur (+${rest.length})</summary><div class="plan-chips">${rest.map(chipOf).join('')}</div></details>` : '');
    const L = p.limits;
    const storage = p.custom ? 'Penyimpanan ' + CONTRACT.toLowerCase() : L.storage_gb === undefined ? 'Penyimpanan: ' + UNKNOWN : L.storage_gb === null ? 'Penyimpanan ' + UNLIMITED.toLowerCase() : fmtNum(L.storage_gb) + ' GB penyimpanan';
    const retention = p.custom ? 'Retensi data ' + CONTRACT.toLowerCase() : L.retention_days === undefined ? 'Retensi data: ' + UNKNOWN : L.retention_days === null ? 'Retensi data ' + UNLIMITED.toLowerCase() : 'Retensi data ' + fmtNum(L.retention_days) + ' hari';
    const lim = (k, label) => p.custom ? `<li>${label} ${CONTRACT.toLowerCase()}</li>` : (L[k] === undefined ? `<li>${label}: ${UNKNOWN}</li>` : L[k] === null ? `<li>${label} ${UNLIMITED.toLowerCase()}</li>` : `<li>${fmtNum(L[k])} ${label.toLowerCase()}</li>`);
    return `<article class="card pr-card${p.featured ? ' pr-featured' : ''}" data-plan="${p.key}">
      ${p.featured ? '<span class="pr-ribbon">★ Paket Unggulan</span>' : ''}
      <header class="plan-head"><h3>${esc(p.name)}</h3>${cur ? '<span class="badge plan">Paket saat ini</span>' : ''}${p.custom ? '<span class="badge vio">Kontrak khusus</span>' : ''}</header>
      <p class="muted pr-tag">${esc(p.tagline)}</p>
      ${priceBlock(p)}
      <ul class="plan-limits">
        ${lim('users', 'Pengguna')}${lim('branches', 'Cabang')}${lim('departments', 'Departemen')}${lim('organizations', 'Organisasi')}
        <li>${p.custom ? 'Transaksi ' + CONTRACT.toLowerCase() : L.tx_per_month === undefined ? 'Transaksi: ' + UNKNOWN : L.tx_per_month === null ? 'Transaksi ' + UNLIMITED.toLowerCase() : fmtNum(L.tx_per_month) + ' transaksi per bulan'}</li>
        <li>${storage}</li><li>${retention}</li>
      </ul>
      ${chipsHtml}
      ${cta(p, contactUrl)}</article>`;
  }

  function tableHtml(plans, currentKey, E) {
    const yes = '<span class="pr-yes" aria-label="Termasuk">✓</span>', no = '<span class="pr-no" aria-label="Tidak termasuk">—</span>';
    const head = plans.map(p => `<th scope="col"${p.featured ? ' class="pr-col-feat"' : ''}>${esc(p.name)}</th>`).join('');
    const cell = (p, html) => `<td${p.featured ? ' class="pr-col-feat"' : ''}>${html}</td>`;
    const row = (label, fn) => `<tr><th scope="row">${label}</th>${plans.map(p => cell(p, fn(p))).join('')}</tr>`;
    const group = t => `<tr class="pr-group"><th colspan="${plans.length + 1}" scope="colgroup">${t}</th></tr>`;
    const price = p => p.custom ? 'Sesuai kontrak' : p.monthly === null ? 'Belum tersedia' : rupiah(p.monthly);
    const yearly = p => p.custom ? 'Sesuai kontrak' : p.monthly === 0 ? rupiah(0) : p.yearly !== null ? rupiah(p.yearly) : 'Belum tersedia';
    const perMonthYearly = p => p.custom ? 'Sesuai kontrak' : p.monthly === 0 ? rupiah(0) : p.yearlyPerMonth !== null ? rupiah(p.yearlyPerMonth) : 'Belum tersedia';
    const storage = p => p.custom ? CONTRACT : p.limits.storage_gb === undefined ? UNKNOWN : p.limits.storage_gb === null ? UNLIMITED : fmtNum(p.limits.storage_gb) + ' GB';
    const retention = p => p.custom ? CONTRACT : p.limits.retention_days === undefined ? UNKNOWN : p.limits.retention_days === null ? UNLIMITED : fmtNum(p.limits.retention_days) + ' hari';
    const featureKeys = Object.keys(FEATURE_LABELS).filter(k => plans.some(p => p.features.includes(k)));
    // Mobile: pemilih paket (radio + CSS, tanpa JS/tombol) menampilkan satu kolom paket; desktop tetap tabel lengkap.
    const sel = plans.some(p => p.key === currentKey) ? currentKey : (plans.find(p => p.featured) || plans[0]).key;
    const picker = `<div class="pr-cmp-tabs" role="radiogroup" aria-label="Pilih paket yang ingin dilihat">${plans.map(p => `<input type="radio" name="pr-cmp" id="pr-cmp-${p.key}" class="pr-cmp-in"${p.key === sel ? ' checked' : ''}><label for="pr-cmp-${p.key}" class="pr-cmp-lab">${esc(p.name)}</label>`).join('')}</div>`;
    return `<div class="pr-cmp">${picker}<div class="pr-table-wrap" tabindex="0" role="region" aria-label="Perbandingan paket"><table class="pr-table">
      <thead><tr><th scope="col">Rincian</th>${head}</tr></thead><tbody>
      ${group('Harga')}
      ${row('Per bulan', price)}
      ${row('Per tahun', yearly)}
      ${row('Setara per bulan (tahunan)', perMonthYearly)}
      ${group('Batas')}
      ${row('Pengguna', p => limitText(p, 'users'))}
      ${row('Cabang', p => limitText(p, 'branches'))}
      ${row('Departemen', p => limitText(p, 'departments'))}
      ${row('Organisasi', p => limitText(p, 'organizations'))}
      ${row('Transaksi per bulan', p => limitText(p, 'tx_per_month'))}
      ${row('Penyimpanan', storage)}
      ${row('Retensi data', retention)}
      ${group('Modul')}
      ${E.PRODUCTS.map(pr => row(esc(pr.name.replace(/^radar\s+/i, 'RADAR ')) + (pr.status === 'planned' ? ' <span class="faint">(segera)</span>' : ''), p => p.products.includes(pr.key) ? yes : no)).join('')}
      ${group('Fitur')}
      ${featureKeys.map(k => row(esc(FEATURE_LABELS[k]), p => p.features.includes(k) ? yes : no)).join('')}
      </tbody></table></div></div>`;
  }

  function addonHtml() {
    return `<section class="stack pr-addons" style="gap:10px"><div class="row between wrap"><h2>Add-on</h2><span class="badge warn">Segera Hadir</span></div>
      <p class="muted" style="font-size:.88rem">Contoh rancangan (mode demo). Hanya informasi; belum dapat dibeli atau diaktifkan.</p>
      <div class="pr-addon-grid">${ADDONS.map(a => `<div class="card pr-addon"><strong>${esc(a.name)}</strong>
        <div class="pr-addon-price">${rupiah(a.price)}</div><div class="muted" style="font-size:.82rem">${esc(a.unit)}</div></div>`).join('')}</div></section>`;
  }

  /** E opsional (tes memberi E sendiri); contactUrl opsional (config.contactUrl). Katalog belum siap -> '' (tanpa kartu/tombol). */
  function sectionHtml(currentKey, E, contactUrl) {
    E = E || globalEnt();
    if (!E || E.catalogState().status !== 'ready') return '';
    const plans = viewPlans(E);
    if (!plans.length) return '';
    const demo = E.catalogState().source === 'demo';
    return `<section class="stack pr-wrap" data-pricing="1" style="gap:14px">
      <div class="row between wrap"><h2>Bandingkan paket</h2><span class="badge warn">${demo ? 'Data demo' : 'Pembelian belum tersedia'}</span></div>
      <div class="notice">${demo ? 'Mode demo: harga dan kuota di bawah adalah data contoh.' : 'Harga, kuota, dan modul dibaca dari katalog paket resmi.'}
        Status Premium Radar Nota dibaca <strong>terpisah</strong> dari tabel subscriptions Radar Nota dan tidak otomatis sama dengan Professional atau Business. Pembelian paket belum tersedia.</div>
      <div class="plan-grid pr-grid-live">${plans.map(p => cardHtml(p, currentKey, E, contactUrl)).join('')}</div>
      <h2 style="margin-top:6px">Perbandingan lengkap</h2>
      ${tableHtml(plans, currentKey, E)}
      ${demo ? addonHtml() : ''}</section>`;
  }

  /* ------------------------------------------------------------------ pemasangan ke DOM ------------------------------------------------------------------ */
  function enhance(rootEl) {
    const grid = rootEl.querySelector('.plan-grid:not(.pr-grid-live)');
    if (!grid) return false;
    const E = globalEnt();
    if (!E || E.catalogState().status !== 'ready') return false;
    // Pertahankan penanda "Paket saat ini" yang sudah dihitung app.js (termasuk pengecualian Premium Radar Nota pada Free).
    let currentKey = null;
    const names = viewPlans(E);
    grid.querySelectorAll('.plan-card').forEach(c => {
      const h = c.querySelector('h3'), name = h ? h.textContent.trim() : '';
      const plan = names.find(p => p.name === name);
      if (plan && c.querySelector('.badge.plan')) currentKey = plan.key;
    });
    const html = sectionHtml(currentKey, E, (window.RADAR_CONFIG && window.RADAR_CONFIG.contactUrl) || '');
    if (!html) return false;
    const parent = grid.parentNode, prev = grid.previousElementSibling;
    if (prev && prev.tagName === 'H2' && /Bandingkan paket/i.test(prev.textContent)) prev.remove();
    const holder = document.createElement('div');
    holder.innerHTML = html;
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

  return { COPY, ADDONS, FEATURE_LABELS, rupiah, viewPlans, enhance, sectionHtml };
});
