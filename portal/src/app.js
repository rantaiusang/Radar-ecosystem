(function () {
  'use strict';
  const E = window.RadarEnt; let D = window.RadarData; const I = window.RadarInventory; const N = window.RadarNota; const T = window.RadarTax; const A = window.RadarAccounting; const X = window.RadarExpense; const P = window.RadarPOS; const SG = window.RadarSign; const PU = window.RadarPurchasing;
  let posInstance = null; let purInstance = null; let mountedModule = '';
  const MODULE_PAGES = ['nota', 'accounting', 'expense', 'pos', 'purchasing', 'inventory', 'tax', 'sign'];
  // Radar Nota berjalan sebagai modul internal di portal ini.
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = n => n === undefined ? 'Belum terbaca' : n === null ? 'Tanpa batas' : Number(n).toLocaleString('id-ID');
  const fmtMB = n => n === undefined ? 'Belum terbaca' : n === null ? 'Tanpa batas' : (n >= 1024 ? (n / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' GB' : n + ' MB');
  const fmtDate = d => d ? new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const initials = n => String(n || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  const ERR = {
    forbidden: 'Anda tidak memiliki izin untuk tindakan ini.', user_limit_reached: 'Batas pengguna paket tercapai. Upgrade paket atau tambah add-on.',
    belum_diimplementasikan: 'Daftar tunggu produk belum tersedia.',
    branch_limit_reached: 'Batas cabang paket tercapai. Upgrade paket untuk menambah cabang.', last_owner: 'Organisasi harus memiliki minimal satu Owner aktif.',
    only_owner_can_change_owner: 'Hanya Owner yang dapat mengubah atau mengeluarkan Owner.', only_owner_can_grant_owner: 'Hanya Owner yang dapat mengangkat Owner.',
    invalid_email: 'Format email tidak valid.', invalid_name: 'Nama minimal 2 karakter.', invalid_segment: 'Segmen tidak dikenal.', already_member: 'Pengguna ini sudah menjadi anggota.',
    invalid_credentials: 'Email atau kata sandi salah.', email_not_confirmed: 'Email belum dikonfirmasi. Periksa kotak masuk Anda.',
    legacy_mode: 'Fondasi organisasi (schema eco) belum diaktifkan di Supabase. Fitur ini belum tersedia.', belum_diimplementasikan: 'Fitur ini belum tersedia pada mode Supabase.', dinonaktifkan_di_produksi: 'Perubahan paket hanya lewat pembayaran terverifikasi server; belum tersedia.',
    invalid_role: 'Role tidak dikenal.', member_not_found: 'Anggota tidak ditemukan.', organization_quota_reached: 'Batas jumlah organisasi per akun tercapai.', product_not_in_plan: 'Paket organisasi belum mencakup RADAR Inventory.'
  };

  const IC = {
    home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    org: 'M3 21V8l7-4v17M10 21V4l11 5v12M14 12h3M14 16h3M6 11v.01M6 15v.01', card: 'M3 6h18v12H3zM3 10h18M7 15h3',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', bell: 'M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 20a2 2 0 0 0 4 0',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
    nota: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', accounting: 'M4 19V9M10 19V5M16 19v-8M22 19H2',
    expense: 'M12 3v18M16 7h-5a3 3 0 0 0 0 6h2a3 3 0 0 1 0 6H8', pos: 'M5 4h14v6H5zM7 14h10l1 6H6z', purchasing: 'M3 4h2l2.4 11h10.2L20 7H6M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
    inventory: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10', crm: 'M16 8a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM3 20c0-3 4-5 9-5s9 2 9 5',
    hr: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a7 7 0 0 1 14 0M17 5a3 3 0 0 1 0 6M22 20a6 6 0 0 0-4-5.6',
    tax: 'M5 20L19 4M7 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', sign: 'M3 21h18M5 17l9-9 3 3-9 9H5zM14 8l2-2 3 3-2 2',
    erp: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5'
  };
  const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[k] || IC.grid}"/></svg>`;

  const st = { user: null, orgs: [], orgId: null, org: null, ent: null, page: 'catalog', orgLoadError: null, orgTab: 'members', catFilter: 'all',
    overlay: null, toast: null, onbDismissed: false, notaPreview: null, authMode: 'login', authBusy: false };
  try { st.onbDismissed = localStorage.getItem('radar.onb.dismiss') === '1'; } catch (e) { /* abaikan */ }

  const can = p => {
    if (!st.org) return false;
    // Master Admin: akses lintas role organisasi. Perubahan paket pelanggan tetap tidak dilakukan dari portal.
    if (st.user && st.user.isMasterAdmin) return p !== 'billing.manage';
    return E.can(st.org.role, p) && !(st.org.legacy_only && p !== 'org.read');
  };

  /* ---------- Master Admin ----------
     Identitas berasal dari adapter (public.admin_roles lewat RLS, berdasarkan auth.uid()), bukan dari email/localStorage.
     Master Admin melihat SELURUH katalog, tetapi status produk tetap dihormati:
     produk planned tetap planned (belum tersedia), beta tetap beta. Pelanggan biasa tetap mengikuti paket. */
  const isMasterAdmin = () => !!(st.user && st.user.isMasterAdmin);
  // Sign: pengecualian paket untuk Master Admin HANYA di organisasi tempat ia anggota aktif (st.org.is_member dari org_members)
  // dan hanya bila produk live/beta. Ini tampilan; server menegakkan aturan yang sama (policy RESTRICTIVE + trigger, migration 20261219000100).
  const MEMBER_ONLY_EXCEPTION = ['sign'];
  const productState = key => {
    const p = E.getProduct(key);
    if (isMasterAdmin() && p && MEMBER_ONLY_EXCEPTION.includes(key)) {
      const base = E.productState(st.ent, key);
      if (base === 'available') return base;                         // hak paket/add-on normal
      if (!(st.org && st.org.is_member === true)) return base;        // bukan anggota aktif: tetap mengikuti paket
      return p.status === 'planned' ? 'planned' : (p.status === 'live' || p.status === 'beta') ? 'available' : base;
    }
    if (isMasterAdmin() && p) return p.status === 'planned' ? 'planned' : 'available';
    return E.productState(st.ent, key);
  };
  // Master Admin melewati batas fitur dan kuota paket (tampilan). Penegakan sebenarnya tetap di server (RLS).
  const hasFeature = key => isMasterAdmin() || E.hasFeature(st.ent, key);
  const planLimit = key => isMasterAdmin() ? null : st.ent.limits[key];
  const orgRoleLabel = o => isMasterAdmin() ? 'Master Admin' : roleName(o && o.role);

  /* ---------- label paket: satu sumber untuk semua halaman ---------- */
  const STATUS_TEXT = { active: 'Aktif', trialing: 'Masa uji coba', past_due: 'Pembayaran tertunda', canceled: 'Dibatalkan', expired: 'Kedaluwarsa' };
  const PREMIUM_TEXT = { active: 'aktif', expired: 'kedaluwarsa', canceled: 'dibatalkan', inactive: 'tidak aktif', none: 'tidak ada data', unknown: 'belum dapat dibaca' };
  const roleName = k => (E.getRole(k) || { name: k || 'Tidak diketahui' }).name;
  const planNameOf = k => (E.getPlan(k) || { name: k || 'Belum terbaca' }).name;
  function planLabel() {
    const o = st.org, ent = st.ent;
    if (ent.unknown) return o.sub && o.sub.plan_key ? 'Paket "' + o.sub.plan_key + '"' : 'Belum terbaca';
    if (ent.plan_key === 'free') {
      if (o.legacy_premium === true) return 'Premium Radar Nota';
      if (o.legacy_premium_status === 'unknown') return 'Belum terbaca';
    }
    return planNameOf(ent.plan_key);
  }
  function statusText() {
    const sub = st.org.sub;
    if (!sub) return 'Belum dapat dibaca';
    if (st.ent.downgraded && (sub.status === 'active' || sub.status === 'trialing')) return 'Kedaluwarsa';
    if (sub.status === 'trialing' && !st.ent.period_known) return 'Masa uji coba (tanggal akhir belum diketahui)';
    return STATUS_TEXT[sub.status] || sub.status || 'Belum dapat dibaca';
  }
  const lockedReason = name => st.catalogError
    ? 'Katalog paket gagal dimuat, sehingga akses ' + name + ' belum dibuka.'
    : st.ent.unknown
    ? 'Status paket organisasi belum dapat dibaca, sehingga akses ' + name + ' belum dibuka.'
    : 'Modul ' + name + ' belum termasuk paket organisasi ini.';
  const usedUsers = () => st.org.members.length;
  const isUmkm = () => st.org.segment === 'umkm';

  /* ---------- data ---------- */
  // Organisasi, langganan, dan entitlement diganti sekaligus; tidak pernah setengah terisi.
  let loadSeq = 0;
  // Katalog paket: mode mock memakai katalog demo; mode Supabase membaca eco.plans/eco.products dan TIDAK jatuh ke data demo bila gagal.
  async function loadCatalog() {
    if (E.catalogState().status === 'ready' && st.catalogLoadedFor === D.mode) return;
    try { E.applyCatalog(await D.loadCatalog(), D.mode === 'mock' ? 'demo' : 'db'); st.catalogError = null; st.catalogLoadedFor = D.mode; }
    catch (e) { E.setCatalogError(e); st.catalogError = (e && e.message) || String(e); st.catalogLoadedFor = null; }
  }
  const catalogNotice = () => st.catalogError ? `<div class="notice warn">Katalog paket gagal dimuat (${esc(st.catalogError)}). Harga dan hak akses berbayar tidak ditampilkan, dan pembelian dinonaktifkan sampai data resmi berhasil dibaca. <button class="link-btn" type="button" data-act="retry-org-load">Coba lagi</button></div>` : '';
  const needPlanText = o => { const k = E.minPlanFor(o); return k ? 'mulai paket ' + planNameOf(k) : 'pada paket tertentu (belum ditentukan di katalog)'; };
  async function refresh() {
    const seq = ++loadSeq;
    try {
      await loadCatalog();
      const orgs = await D.listOrgs();
      let org = null, ent = null, id = null;
      if (orgs.length) {
        let saved = null; try { saved = localStorage.getItem('radar.org'); } catch (e) { /* abaikan */ }
        id = orgs.some(o => o.id === st.orgId) ? st.orgId : orgs.some(o => o.id === saved) ? saved : orgs[0].id;
        org = await D.getOrg(id);
        ent = org.sub ? E.resolve(org.sub, org.addons) : E.unknownEntitlements(null, org.addons);
      }
      if (seq !== loadSeq) return;
      Object.assign(st, { orgs, org, ent, orgId: id, orgLoadError: null });
    } catch (e) {
      if (seq !== loadSeq) return;
      Object.assign(st, { org: null, ent: null, orgLoadError: (e && e.message) || String(e) });
    }
  }
  async function act(fn, okMsg) {
    try { await fn(); await refresh(); if (okMsg) toast(okMsg); } catch (e) { toast(ERR[e.message] || ('Gagal: ' + e.message), true); await refresh(); }
    render();
  }
  let toastTimer;
  function toast(msg, err) { st.toast = { msg, err }; clearTimeout(toastTimer); toastTimer = setTimeout(() => { st.toast = null; render(); }, 4200); }

  /* ---------- notifikasi (dihitung dari data nyata di state) ---------- */
  function premiumLine() {
    const o = st.org;
    if (!o) return '';
    if (o.legacy_premium_status) return 'Premium Radar Nota: ' + PREMIUM_TEXT[o.legacy_premium_status];
    const v = o.legacy_premium;
    if (v === undefined) return '';
    return v === true ? 'Premium Radar Nota: aktif' : v === false ? 'Premium Radar Nota: tidak aktif' : 'Status Premium Radar Nota belum dapat dibaca';
  }
  function notifications() {
    const n = [], o = st.org, ent = st.ent;
    if (!o || !ent) return n;
    const sub = o.sub || {}, left = E.daysLeft(o.sub);
    if (st.catalogError) n.push({ lvl: 'bad', t: 'Katalog paket gagal dimuat', d: 'Harga dan hak akses berbayar tidak ditampilkan sampai katalog resmi berhasil dibaca.' });
    else if (ent.unknown) n.push({ lvl: 'warn', t: 'Status paket belum terbaca', d: 'Data langganan organisasi tidak ditemukan atau paketnya tidak dikenali. Hubungi admin sebelum membeli ulang.' });
    else if (ent.downgraded) n.push({ lvl: 'bad', t: 'Langganan tidak aktif', d: `Hak akses diturunkan ke paket Free karena langganan ${planNameOf(sub.plan_key)} berstatus ${statusText().toLowerCase()}.` });
    else if (sub.status === 'past_due') n.push({ lvl: 'warn', t: 'Pembayaran tertunda', d: (sub.grace_period_end ? `Masa tenggang sampai ${fmtDate(sub.grace_period_end)}.` : ent.period_known ? `Masa tenggang ${E.GRACE_DAYS} hari berjalan.` : 'Tanggal masa tenggang belum diketahui.') + ' Selesaikan pembayaran agar paket tidak turun ke Free.' });
    else if (sub.status === 'trialing' && !ent.period_known) n.push({ lvl: 'warn', t: 'Masa uji coba: tanggal akhir belum diketahui', d: 'Data langganan tidak memuat tanggal berakhir, sehingga sisa masa uji coba tidak dapat dihitung.' });
    else if (left !== null && left <= 14 && left >= 0) n.push({ lvl: 'warn', t: sub.status === 'trialing' ? 'Masa uji coba segera berakhir' : 'Langganan segera berakhir', d: `Berakhir ${left === 0 ? 'hari ini' : 'dalam ' + left + ' hari'} (${fmtDate(sub.current_period_end)}).` });
    const lim = planLimit('users');
    if (typeof lim === 'number' && usedUsers() / lim >= .8) n.push({ lvl: 'warn', t: usedUsers() >= lim ? 'Batas pengguna tercapai' : 'Batas pengguna hampir tercapai', d: `${usedUsers()} dari ${lim} pengguna terpakai.` });
    const inv = o.members.filter(m => m.status === 'invited').length;
    if (inv) n.push({ lvl: 'info', t: `${inv} undangan belum diterima`, d: 'Anggota akan aktif setelah menerima undangan.' });
    return n;
  }

  /* ---------- tampilan ---------- */
  const NAV = () => [
    ['dashboard', 'Beranda', 'home'], ['catalog', 'Produk', 'grid'],
    ['org', st.org && isUmkm() ? 'Organisasi' : 'Organisasi', 'org'],
    ['billing', 'Langganan', 'card'], ['account', 'Akun', 'user']
  ];

  function clearSession() {
    if (I && I.reset) I.reset();
    Object.assign(st, { user: null, orgs: [], org: null, ent: null, orgId: null, orgLoadError: null, overlay: null, recovery: false });
    mountedModule = '';
  }

  function render() {
    const root = $('#root');
    if (st.recovery) { root.innerHTML = recoveryView() + (st.toast ? `<div class="toast ${st.toast.err ? 'err' : ''}" role="alert" style="bottom:24px">${esc(st.toast.msg)}</div>` : ''); return; }
    if (!st.user) { root.innerHTML = loginView() + (st.toast ? `<div class="toast ${st.toast.err ? 'err' : ''}" role="alert" style="bottom:24px">${esc(st.toast.msg)}</div>` : ''); return bindAfter(); }
    if (st.orgLoadError) { root.innerHTML = shell(orgLoadErrorView()); return bindAfter(); }
    if (!st.org) { root.innerHTML = shell(emptyOrgView()); return bindAfter(); }
    const pages = { dashboard: dashboardView, nota: notaView, accounting: accountingView, expense: expenseView, pos: posView, purchasing: purchasingView, inventory: inventoryView, tax: taxView, sign: signView, catalog: catalogView, org: orgView, billing: billingView, account: settingsView };
    // Modul (Accounting, Expense, Tax, POS) mengisi elemennya sendiri. Simpan elemen itu agar
    // render ulang (toast, notifikasi, pencarian) tidak mengosongkannya.
    const moduleRootId = 'radar-' + st.page + '-root';
    const keep = mountedModule === st.page + ':' + st.orgId ? document.getElementById(moduleRootId) : null;
    let content;
    try { content = (pages[st.page] || dashboardView)(); }
    catch (e) { console.error(e); content = moduleUnavailable('Halaman gagal ditampilkan', (e && e.message) || String(e)); }
    root.innerHTML = shell(content) + overlayView() + (st.toast ? `<div class="toast ${st.toast.err ? 'err' : ''}" role="status">${esc(st.toast.msg)}</div>` : '');
    const fresh = keep && document.getElementById(moduleRootId);
    if (fresh) fresh.replaceWith(keep);
    bindAfter();
    mountActiveModule();
  }

  // Query admin_roles gagal ≠ bukan Master Admin. Beri tahu jelas, jangan diam-diam turun ke akun biasa.
  function adminCheckBanner() {
    if (!st.user || !st.user.masterAdminError) return '';
    return `<div class="notice warn" role="alert" style="margin-bottom:14px"><strong>Status Master Admin belum dapat diperiksa.</strong> Untuk sementara akun diperlakukan sebagai pengguna biasa. Penyebab: ${esc(st.user.masterAdminError)} <button class="btn sm" data-act="retry-admin" style="margin-left:8px">Periksa ulang</button></div>`;
  }

  function shell(content) {
    const nav = NAV(), n = st.org ? notifications().length : 0;
    const side = nav.map(([k, l, i]) => `<button class="nav" data-act="nav" data-page="${k}" ${st.page === k ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`).join('');
    const bot = nav.map(([k, l, i]) => `<button data-act="nav" data-page="${k}" ${st.page === k ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`).join('');
    const orgSel = st.orgs.length ? `<label class="sr" for="orgsel">Organisasi aktif</label><select id="orgsel" class="orgsel" data-act="switch-org">${st.orgs.map(o => `<option value="${esc(o.id)}" ${o.id === st.orgId ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>` : '';
    const inModule = MODULE_PAGES.includes(st.page);
    const back = inModule ? `<button class="btn ghost sm back-home" data-act="back-home">← Kembali ke Produk</button>` : '';
    return `<div class="app ${inModule ? 'module-mode' : ''}">
      <aside class="side"><div class="brand"><span class="logo"></span>RADAR</div>${side}<div class="grow"></div>
        <div class="me"><div class="row"><span class="avatar">${esc(initials(st.user.name))}</span><div style="min-width:0"><div style="font-weight:600">${esc(st.user.name)}</div><div class="muted" style="font-size:.8rem;overflow:hidden;text-overflow:ellipsis">${esc(st.user.email)}</div></div></div></div></aside>
      <div><div class="main">
        <header class="top"><div class="brand" style="display:${'flex'}"><span class="logo"></span><span class="hide-d">RADAR</span></div><div class="spacer"></div>
          ${back}
          ${orgSel}
          <button class="iconbtn" data-act="open-search" aria-label="Cari (Ctrl+K)">${icon('search')}</button>
          <button class="iconbtn" data-act="open-notif" aria-label="Notifikasi${n ? ', ' + n + ' baru' : ''}">${icon('bell')}${n ? '<span class="dot"></span>' : ''}</button>
        </header>
        <main id="page" tabindex="-1">${adminCheckBanner()}${content}</main></div></div>
      <nav class="bottom" aria-label="Navigasi utama">${bot}</nav></div>`;
  }

  function loginView() {
    const live = D.mode === 'supabase';
    const mode = live ? st.authMode : 'login';
    const title = mode === 'register' ? 'Buat akun RADAR' : mode === 'forgot' ? 'Atur ulang kata sandi' : 'Silahkan Login';
    const description = mode === 'register' ? 'Daftar menggunakan email aktif. Konfirmasi email mungkin diperlukan sebelum masuk.' : mode === 'forgot' ? 'Kami akan mengirim tautan pemulihan ke email Anda.' : 'Masuk menggunakan akun Anda untuk mengakses seluruh layanan ';
    const submit = mode === 'register' ? 'Daftar' : mode === 'forgot' ? 'Kirim tautan pemulihan' : (live ? 'Masuk' : 'Masuk ke mode demo');
    return `<div class="login"><div class="box">
      <div class="brand" style="margin-bottom:26px"><span class="logo"></span>RADAR BUSINESS ECOSYSTEM</div>
      <h1 style="font-size:2rem">One Ecosystem.<br><span class="gradtext">Every Business Operation.</span></h1>
      <p class="hero-sub">Satu akun untuk Purchasing, Inventory, POS, Nota, Expense, Accounting, CRM, HR, Tax, dan ERP, dari UMKM sampai korporasi.</p>
      <form class="card stack" data-form="${mode}" novalidate>
        <h2>${title}</h2><p class="muted">${description}</p>
        ${mode === 'register' ? '<div class="field"><label for="full-name">Nama lengkap</label><input id="full-name" class="input" type="text" autocomplete="name" minlength="2" required></div>' : ''}
        <div class="field"><label for="em">Email</label><input id="em" class="input" type="email" inputmode="email" autocomplete="email" required></div>
        ${mode !== 'forgot' ? '<div class="field"><label for="pw">Kata sandi</label><input id="pw" class="input" type="password" autocomplete="' + (mode === 'register' ? 'new-password' : 'current-password') + '" minlength="8" required></div>' : ''}
        <button class="btn primary block" type="submit" ${st.authBusy ? 'disabled' : ''}>${st.authBusy ? 'Memproses…' : submit}</button>
        ${live ? `<div class="row wrap" style="justify-content:space-between;font-size:.88rem">
          ${mode === 'login' ? '<button class="link-btn" type="button" data-act="auth-mode" data-mode="register">Daftar akun</button><button class="link-btn" type="button" data-act="auth-mode" data-mode="forgot">Lupa password?</button>' : '<button class="link-btn" type="button" data-act="auth-mode" data-mode="login">← Kembali ke Masuk</button>'}
        </div>` : '<div class="notice info">Mode demo: data contoh yang tersimpan di browser ini. Tidak terhubung ke Supabase, Radar Nota, maupun pembayaran.</div>'}
        ${window.__bootError ? `<div class="notice warn">Koneksi Supabase gagal (${esc(window.__bootError)}). Portal memakai mode demo.</div>` : ''}
      </form>
      <div class="chips"><span class="badge">UMKM</span><span class="badge">Business</span><span class="badge">Corporate</span></div>
    </div></div>`;
  }

  function recoveryView() {
    return `<div class="login"><div class="box"><form class="card stack" data-form="new-password" novalidate><h2>Buat kata sandi baru</h2>
      <div class="field"><label for="pw">Kata sandi baru (minimal 8 karakter)</label><input id="pw" class="input" type="password" autocomplete="new-password" minlength="8" required></div>
      <button class="btn primary block" type="submit">Simpan kata sandi</button></form></div></div>`;
  }

  function emptyOrgView() {
    return `<div class="page-head"><div><h1>Selamat datang</h1><p>Akun ini belum memiliki organisasi aktif.</p></div></div>${isMasterAdmin() ? '<div class="notice info" style="margin-bottom:14px">Akun Anda Master Admin, tetapi belum ada organisasi yang terlihat (daftar organisasi berhasil dibaca dan kosong).</div>' : ''}${createOrgForm()}`;
  }

  function orgLoadErrorView() {
    return `<section class="card stack"><span class="badge warn">GAGAL MEMUAT ORGANISASI</span><h1>Homepage belum dapat dibuka</h1><p class="muted">Data organisasi gagal dibaca dari Supabase. Ini bukan berarti Anda belum memiliki organisasi. Jangan membuat organisasi baru sebelum koneksi berhasil.</p><p class="faint" style="font-size:.82rem">${esc(st.orgLoadError || 'Kesalahan koneksi atau izin baca.')}</p><button class="btn primary" data-act="retry-org-load">Coba muat ulang</button></section>`;
  }

  function productTile(p, opts) {
    // Dua status saja: Aktif / Tidak aktif. Tata letak sama dengan kartu Radar Nota:
    // ikon + status di atas, nama + deskripsi, lalu label akses di kiri dan Detail di kanan bawah.
    const s = productState(p.key), planned = s === 'planned', active = s === 'available';
    const offBadge = 'style="color:#a3aab8;border-color:#343844;background:#252832"';
    const status = active ? '<span class="badge live">Aktif</span>' : `<span class="badge off" ${offBadge}>Tidak aktif</span>`;
    let access = '';
    if (isMasterAdmin() && !(p.key === 'sign' && E.productState(st.ent, 'sign') === 'available')) access = active ? '<span class="badge vio">Akses Master Admin</span>' : '';
    else if (s === 'locked') access = `<span class="badge warn">${st.ent.unknown ? 'Paket belum terbaca' : 'Perlu paket ' + esc(planNameOf(E.minPlanFor({ product: p.key })))}</span>`;
    else if (active) access = '<span class="badge plan">Termasuk paket Anda</span>';
    let act;
    if (planned) act = isMasterAdmin() ? '' : `data-act="open-product" data-key="${p.key}"`;
    else if (active) {
      if (p.key === 'nota') act = 'data-act="open-nota"';
      else if (p.key === 'inventory') act = 'data-act="open-inventory"';
      else if (p.key === 'sign') act = 'data-act="nav" data-page="sign"';
      else if (['accounting', 'expense', 'pos', 'purchasing', 'tax'].includes(p.key)) act = `data-act="nav" data-page="${p.key}"`;
      else act = `data-act="open-product" data-key="${p.key}"`;
    } else act = 'data-act="nav" data-page="billing"';
    const dis = planned && isMasterAdmin();
    const btnStyle = 'margin-left:auto' + (active ? '' : ';background:#252832;color:#a3aab8;border:1px solid #343844');
    const cta = `<button class="btn sm ${active ? 'primary' : 'detail-off'}" style="${btnStyle}" ${act} ${dis ? 'disabled aria-disabled="true"' : ''}>Detail</button>`;
    return `<article class="card ptile" style="display:flex;flex-direction:column;gap:12px;height:100%"><div class="row between"><span class="picon">${icon(p.key)}</span>${status}</div>
      <div><h3>${esc(p.name)}</h3><p class="muted" style="font-size:.9rem;margin-top:4px">${esc(p.tagline)}</p></div>
      <div class="tag row wrap between" style="gap:8px;margin-top:auto">${opts && opts.hideAccess ? '' : access}${cta}</div></article>`;
  }

  function dashboardView() {
    const o = st.org, ent = st.ent, sub = o.sub || {}, left = E.daysLeft(o.sub);
    const mine = E.PRODUCTS.filter(p => productState(p.key) !== 'locked');
    const avail = mine.filter(p => p.status !== 'planned').length;
    const meters = [['Pengguna', usedUsers(), planLimit('users'), fmtN],
      ['Transaksi bulan ini', o.usage.tx, planLimit('tx_per_month'), fmtN], ['Penyimpanan', o.usage.storage_mb, planLimit('storage_mb'), fmtMB]];
    if (hasFeature('multi_branch')) meters.push(['Cabang', Math.max(o.branches.length, 0), planLimit('branches'), fmtN]);
    const meterHtml = meters.map(([l, u, lim, f]) => {
      // Produksi belum menghitung transaksi dan penyimpanan: jangan tampilkan angka 0 seolah hasil hitung.
      if (D.mode !== 'mock' && (l === 'Transaksi bulan ini' || l === 'Penyimpanan')) return `<div class="row between"><span>${l}</span><span class="muted">Belum dihitung</span></div>`;
      if (lim === undefined) return `<div class="row between"><span>${l}</span><span class="badge warn">Belum terbaca</span></div>`;
      const pct = lim === null ? 8 : Math.min(100, Math.round(u / lim * 100));
      return `<div><div class="row between"><span>${l}</span><span class="muted mono">${f(u)} / ${lim === null ? '∞' : f(lim)}</span></div><div class="meter ${pct >= 85 ? 'hot' : ''}" role="img" aria-label="${l} ${pct}%"><i style="width:${pct}%"></i></div></div>`; }).join('');
    const onb = [['Buat organisasi', true], ['Undang anggota tim', o.members.length > 1], ['Pilih produk yang Anda minati', o.waitlist.length > 0]];
    const onbHtml = !st.onbDismissed && onb.some(x => !x[1]) ? `<section class="card glow"><div class="row between"><h2>Mulai dengan 3 langkah</h2><button class="btn ghost sm" data-act="dismiss-onb">Sembunyikan</button></div><div class="stack" style="margin-top:12px">${onb.map(([t, d]) => `<div class="check ${d ? 'done' : ''}"><i>${d ? '✓' : ''}</i><span>${t}</span></div>`).join('')}</div>
      <div class="row wrap" style="margin-top:14px"><button class="btn sm" data-act="nav" data-page="org">${isUmkm() ? 'Kelola tim' : 'Kelola organisasi'}</button><button class="btn sm" data-act="nav" data-page="catalog">Lihat produk</button></div></section>` : '';
    const audit = (hasFeature('audit_log') && can('audit.read')) ? `<section class="card"><h2>Aktivitas terbaru</h2>${o.audit.length ? `<div class="stack" style="margin-top:10px">${o.audit.slice(0, 5).map(a => `<div class="row between" style="font-size:.88rem"><span>${esc(a.actor)} · <span class="mono">${esc(a.action)}</span></span><span class="faint">${fmtDate(a.at)}</span></div>`).join('')}</div>` : '<p class="muted" style="margin-top:8px">Belum ada aktivitas tercatat. Tambah anggota atau ubah role untuk melihatnya di sini.</p>'}</section>` : '';
    return `<div class="page-head"><div><h1>Halo, ${esc(st.user.name.split(' ')[0])}</h1><p>${esc(o.name)} <span class="badge vio">${E.SEGMENTS[o.segment]}</span> <span class="badge">Anda: ${esc(orgRoleLabel(o))}</span></p></div></div>
    <div class="stack" style="gap:14px">
    ${catalogNotice()}
    ${ent.unknown && !st.catalogError ? '<div class="notice warn">Status paket organisasi belum dapat dibaca. Ini bukan berarti paket Anda Free. <a href="#billing">Lihat langganan</a></div>' : ''}
    ${ent.downgraded ? `<div class="notice warn">Langganan ${esc(planNameOf(sub.plan_key))} tidak aktif. Hak akses saat ini mengikuti paket Free. <a href="#billing">Lihat langganan</a></div>` : ''}
    ${onbHtml}
    <div class="grid g4">
      <div class="card kpi"><div class="label">Paket</div><div class="value gradtext">${esc(planLabel())}</div><div class="sub">Langganan: ${esc(statusText())}${premiumLine() ? '<br>' + esc(premiumLine()) : ''}</div></div>
      <div class="card kpi"><div class="label">Masa aktif</div><div class="value">${!o.sub ? '—' : left === null ? (ent.period_known ? '∞' : 'Belum diketahui') : Math.max(left, 0) + ' hari'}</div><div class="sub">${!o.sub ? 'Belum dapat dibaca' : sub.current_period_end ? 'sampai ' + fmtDate(sub.current_period_end) : ent.period_known ? 'Tanpa tanggal berakhir' : 'Tanggal berakhir tidak ada di data langganan'}</div></div>
      <div class="card kpi"><div class="label">Produk siap pakai</div><div class="value">${avail}<span class="muted" style="font-size:1rem"> / ${E.PRODUCTS.length}</span></div><div class="sub">${mine.length - avail} dalam paket Anda sedang dikembangkan</div></div>
      <div class="card kpi"><div class="label">Anggota</div><div class="value">${usedUsers()}</div><div class="sub">batas ${isMasterAdmin() ? 'tanpa batas' : ent.unknown ? 'belum terbaca' : fmtN(ent.limits.users)}</div></div>
    </div>
    <section><div class="row between" style="margin-bottom:10px"><h2>${isMasterAdmin() ? 'Seluruh produk RADAR' : 'Produk dalam paket Anda'}</h2><button class="btn ghost sm" data-act="nav" data-page="catalog">Semua produk</button></div>
      <div class="grid g3">${mine.map(p => productTile(p, { hideAccess: true })).join('')}</div></section>
    <div class="grid g2"><section class="card"><h2 style="margin-bottom:12px">Penggunaan</h2><div class="stack" style="gap:16px">${meterHtml}</div><p class="faint" style="font-size:.78rem;margin-top:12px">${D.mode === 'mock' ? 'Angka transaksi dan penyimpanan adalah data contoh.' : 'Pemakaian transaksi dan penyimpanan belum dihitung oleh sistem.'}</p></section>${audit}</div>
    </div>`;
  }

  function moduleUnavailable(name, detail) {
    return `<section class="card stack"><span class="badge warn">MODUL BELUM SIAP</span><h2>${esc(name)}</h2><p class="muted">${esc(detail)}</p></section>`;
  }

  function accountingView() {
    if (productState('accounting') === 'locked') return `<section class="card stack"><h2>RADAR Accounting</h2><p class="muted">${esc(lockedReason('Accounting'))}</p><button class="btn primary" data-act="nav" data-page="billing">Lihat paket</button></section>`;
    if (!A) return moduleUnavailable('RADAR Accounting', 'File modul accounting.js belum dimuat oleh build.');
    return `<div class="page-head"><div><span class="badge">RADAR ACCOUNTING · PRATINJAU</span><h1>Accounting</h1><p>${esc(st.org.name)} · Buku besar, jurnal, akun, dan periode akuntansi.</p><p class="faint" style="font-size:.8rem">Modul tersedia untuk pengujian internal; validasi alur dan kebijakan akses Supabase tetap diperlukan sebelum produksi.</p></div></div><div id="radar-accounting-root"><section class="card">Memuat Accounting…</section></div>`;
  }

  function expenseView() {
    if (productState('expense') === 'locked') return `<section class="card stack"><h2>RADAR Expense</h2><p class="muted">${esc(lockedReason('Pengeluaran'))}</p><button class="btn primary" data-act="nav" data-page="billing">Lihat paket</button></section>`;
    if (!X) return moduleUnavailable('RADAR Expense', 'File modul expense.js belum dimuat oleh build.');
    return `<div class="page-head"><div><span class="badge">RADAR EXPENSE</span><h1>Pengeluaran</h1><p>Kelola dan pantau pengeluaran operasional.</p></div></div>${D.mode === 'supabase' ? '' : '<div class="notice warn" style="margin-bottom:14px">Mode demo: data tersimpan di browser perangkat ini.</div>'}<div id="radar-expense-root"></div>`;
  }

  function posView() {
    if (productState('pos') === 'locked') return `<section class="card stack"><h2>RADAR POS</h2><p class="muted">${esc(lockedReason('POS'))}</p><button class="btn primary" data-act="nav" data-page="billing">Lihat paket</button></section>`;
    if (productState('pos') !== 'available') return moduleUnavailable('RADAR POS', 'Modul POS masih berstatus pengembangan pada katalog produk. Menu disiapkan, tetapi transaksi belum dibuka untuk penggunaan umum.');
    if (D.mode !== 'supabase' || !window.RadarSupabaseClient) return moduleUnavailable('RADAR POS', 'POS membutuhkan koneksi Supabase aktif. Mode demo tidak dapat memproses transaksi.');
    if (!P) return moduleUnavailable('RADAR POS', 'Modul POS belum berhasil dimuat. Periksa portal/src/pos.js dan build.js.');
    return `<div class="page-head"><div><span class="badge live">RADAR POS</span><h1>Kasir</h1><p>${esc(st.org.name)} · Penjualan dan stok Inventory.</p></div></div><div id="radar-pos-root"><section class="card">Memuat Radar POS…</section></div>`;
  }

  function moduleMountError(key, error) {
    const target = document.getElementById('radar-' + key + '-root');
    if (target) target.innerHTML = `<div class="notice warn">Modul gagal dibuka: ${esc(error && error.message || error)}</div>`;
  }

  function mountActiveModule() {
    const moduleKey = st.page + ':' + st.orgId;
    if (mountedModule === moduleKey) return;
    if (posInstance) { try { posInstance.destroy(); } catch (_) {} posInstance = null; }
    if (purInstance) { try { purInstance.destroy(); } catch (_) {} purInstance = null; }
    mountedModule = moduleKey;
    try {
      if (st.page === 'accounting' && A) Promise.resolve(A.mount(document.getElementById('radar-accounting-root'), st.orgId)).catch(e => moduleMountError('accounting', e));
      if (st.page === 'expense' && X) X.mount(document.getElementById('radar-expense-root'), D.mode === 'supabase' ? { adapter: D, orgId: st.orgId } : null);
      if (st.page === 'tax' && T) Promise.resolve(T.mount(st.orgId)).catch(e => moduleMountError('tax', e));
      if (st.page === 'sign' && SG && productState('sign') === 'available') Promise.resolve(SG.mount(st.orgId)).catch(e => moduleMountError('sign', e));
      if (st.page === 'purchasing' && PU && productState('purchasing') === 'available' && D.mode === 'supabase' && window.RadarSupabaseClient) {
        const target = document.getElementById('radar-purchasing-root');
        if (target) purInstance = PU.mount({ root: target, supabase: window.RadarSupabaseClient, orgId: st.orgId, planKey: st.ent && st.ent.plan_key,
          isMasterAdmin: isMasterAdmin(), canWrite: can('org.manage') || isMasterAdmin(), toast });
      }
      if (st.page === 'pos' && P) {
        const target = document.getElementById('radar-pos-root');
        if (target) posInstance = P.mount({ root: target, supabase: window.RadarSupabaseClient, orgId: st.orgId,
          onComplete: () => toast('Transaksi POS berhasil disimpan.') });
      }
    } catch (e) {
      const key = st.page === 'accounting' ? 'accounting' : st.page === 'expense' ? 'expense' : st.page;
      const target = document.getElementById('radar-' + key + '-root');
      if (target) target.innerHTML = `<div class="notice warn">Modul gagal dibuka: ${esc(e.message || e)}</div>`;
      else toast('Modul gagal dibuka: ' + (e.message || e), true);
    }
  }

  function signView() {
    // Master Admin lolos lewat productState (MASTER_OPEN). Pengguna biasa tetap mengikuti paket/status produk.
    if (productState('sign') !== 'available') return `<div class="page-head"><div><span class="badge">RADAR SIGN</span><h1>Radar Sign</h1><p>Dokumen digital dan alur persetujuan.</p></div></div><section class="card stack"><h2>RADAR Sign belum tersedia</h2><p class="muted">${esc(productState('sign') === 'planned' ? 'Produk ini belum tersedia untuk organisasi ini.' : (isMasterAdmin() && !(st.org && st.org.is_member === true)) ? 'Akses uji Master Admin untuk RADAR Sign hanya berlaku di organisasi tempat Anda menjadi anggota aktif.' : lockedReason('RADAR Sign'))}</p><button class="btn primary" data-act="nav" data-page="billing">Lihat paket</button></section>`;
    if (!SG) return moduleUnavailable('RADAR Sign belum termuat', 'Muat ulang portal.');
    return `<div id="radar-sign-root"><section class="card">Memuat RADAR Sign…</section></div>`;
  }

  function taxView() {
    if (productState('tax') === 'locked') return `<div class="page-head"><div><span class="badge">RADAR TAX</span><h1>Manajemen Pajak</h1><p>Modul pajak organisasi.</p></div></div><section class="card stack"><h2>Aktifkan Radar Tax</h2><p class="muted">${esc(lockedReason('Radar Tax'))}</p><button class="btn primary" data-act="nav" data-page="billing">Lihat paket</button></section>`;
    return `<div id="radar-tax-root"><section class="card"><h1>Radar Tax</h1><p class="muted">Memuat pencatatan pajak…</p></section></div>`;
  }

  function catalogView() {
    const f = st.catFilter;
    const list = E.PRODUCTS.filter(p => { const s = productState(p.key); if (f === 'all') return true; if (isMasterAdmin()) return f === 'mine' ? s === 'available' : s === 'planned'; return f === 'mine' ? s !== 'locked' : s === 'locked'; });
    const tabs = (isMasterAdmin() ? [['all', 'Semua'], ['mine', 'Siap dibuka'], ['locked', 'Belum tersedia']] : [['all', 'Semua'], ['mine', 'Di paket Anda'], ['locked', 'Perlu upgrade']]).map(([k, l]) => `<button role="tab" aria-selected="${f === k}" data-act="cat-filter" data-f="${k}">${l}</button>`).join('');
    return `<div class="page-head"><div><h1>Katalog produk</h1><p>Satu akun untuk seluruh ekosistem RADAR. Produk yang sudah termasuk paket dapat dibuka melalui Detail; produk di luar paket akan mengarahkan Anda ke pilihan langganan.</p></div></div>
    ${catalogNotice()}
    <div class="tabs" role="tablist">${tabs}</div>
    ${list.length ? `<div class="grid g3">${list.map(p => productTile(p)).join('')}</div>` : `<div class="empty"><div class="picon">${icon('grid')}</div><h3>Tidak ada produk</h3><p>Ganti filter untuk melihat produk lain.</p></div>`}`;
  }

  function productSheet(key) {
    const p = E.getProduct(key), s = productState(key), need = E.minPlanFor({ product: key });
    let body;
    if (s === 'locked') {
      body = `<p class="muted">Produk ini belum termasuk dalam paket organisasi Anda. Pilih paket yang sesuai untuk membuka akses.</p><button class="btn block catalog-locked-detail" style="background:#252832;color:#a3aab8;border:1px solid #343844" data-act="nav" data-page="billing" style="margin-top:14px">Lihat paket</button>`;
    }
    else if (p.key === 'accounting') body = `<p class="muted">RADAR Accounting untuk akun, periode, jurnal, dan buku besar.</p><button class="btn primary block" data-act="nav" data-page="accounting" style="margin-top:14px">Buka Accounting</button>`;
    else if (p.key === 'expense') body = `<p class="muted">RADAR Expense untuk pencatatan pengeluaran operasional. Versi ini masih lokal.</p><button class="btn primary block" data-act="nav" data-page="expense" style="margin-top:14px">Buka Pengeluaran</button>`;
    else if (p.key === 'pos') body = `<p class="muted">RADAR POS untuk kasir, register, shift, pembayaran, dan integrasi stok.</p><button class="btn primary block" data-act="nav" data-page="pos" style="margin-top:14px">Buka Radar POS</button>`;
    else if (p.key === 'purchasing') body = `<p class="muted">RADAR Purchasing untuk pembelian dari supplier, penerimaan barang, dan laporan pembelian. Stok bertambah lewat penerimaan barang di Inventory.</p><button class="btn primary block" data-act="nav" data-page="purchasing" style="margin-top:14px">Buka Radar Purchasing</button>`;
    else if (p.key === 'inventory') body = `<p class="muted">RADAR Inventory sudah memiliki modul operasional untuk master barang, stok, gudang, dan kartu stok.</p><button class="btn primary block" data-act="open-inventory" style="margin-top:14px">Buka RADAR Inventory</button>`;
    else if (p.key === 'nota') body = `<p class="muted">Radar Nota tersedia sebagai modul internal Radar Business Ecosystem. Anda tetap berada di portal yang sama.</p>
      <button class="btn primary block" data-act="open-nota" style="margin-top:14px">Buka modul Radar Nota</button>
      <div class="notice info" style="margin-top:10px">Tahap awal menyediakan pembuatan dokumen dan pratinjau cetak. Penyimpanan cloud, riwayat, Premium, serta nomor dokumen resmi akan diaktifkan setelah integrasi aman dengan tabel Radar Nota lama selesai.</div>`;
    else if (p.key === 'sign' && s === 'available') body = `<p class="muted">RADAR Sign untuk dokumen digital dan alur persetujuan (status produk: ${esc(p.status)}).</p><button class="btn primary block" data-act="nav" data-page="sign" style="margin-top:14px">Buka RADAR Sign</button>`;
    else body = `<p class="muted">${esc(p.tagline)}. Produk ini masih direncanakan dan belum dapat dipakai.</p>`;
    return `<div class="row"><span class="picon">${icon(key)}</span><div><h2>${esc(p.name)}</h2><span class="badge ${E.productState(st.ent, key) === 'available' && s !== 'planned' ? 'live' : 'off'}">${E.productState(st.ent, key) === 'available' && s !== 'planned' ? 'Aktif' : 'Tidak aktif'}</span></div><button class="btn ghost sm x" data-act="close" aria-label="Tutup">✕</button></div>
      <div style="margin-top:16px">${body}</div>
      <p class="muted" style="margin-top:14px;font-size:.88rem">Paket minimum: <strong>${esc(planNameOf(need))}</strong>. ${isMasterAdmin() ? (s === 'planned' ? 'Akses Master Admin tidak membuka produk yang belum tersedia.' : 'Dibuka melalui akses Master Admin; ' + (E.productState(st.ent, key) === 'locked' ? 'organisasi ini sendiri belum memilikinya.' : 'termasuk dalam paket organisasi ini.')) : s === 'locked' ? 'Organisasi ini belum memilikinya.' : 'Termasuk dalam paket organisasi ini.'}</p>`;
  }

  function purchasingView() {
    const head = '<div class="page-head"><div><span class="badge live">RADAR PURCHASING</span><h1>Purchasing</h1><p>' + esc(st.org.name) + ' · Pembelian, penerimaan barang, dan supplier.</p></div></div>';
    if (productState('purchasing') === 'locked') return head + `<section class="card stack"><h2>RADAR Purchasing</h2><p class="muted">${esc(lockedReason('RADAR Purchasing'))} Data modul tidak dihapus saat paket berubah.</p><button class="btn primary" data-act="nav" data-page="billing">Lihat paket</button></section>`;
    if (productState('purchasing') !== 'available') return moduleUnavailable('RADAR Purchasing', 'Modul Purchasing belum tersedia pada katalog produk.');
    if (D.mode !== 'supabase' || !window.RadarSupabaseClient) return moduleUnavailable('RADAR Purchasing', 'Purchasing membutuhkan koneksi Supabase aktif. Mode demo tidak dapat memproses pembelian.');
    if (!PU) return moduleUnavailable('RADAR Purchasing', 'Modul Purchasing belum berhasil dimuat. Periksa portal/src/purchasing.js dan build.js.');
    return head + '<div id="radar-purchasing-root"><section class="card">Memuat Radar Purchasing…</section></div>';
  }

  function inventoryView() {
    if (productState('inventory') === 'locked') return `<div class="page-head"><div><span class="badge">RADAR INVENTORY</span><h1>Inventory</h1><p>Modul ini tersedia mulai paket Professional.</p></div></div><section class="card stack"><h2>Upgrade paket organisasi</h2><p class="muted">${esc(lockedReason('RADAR Inventory'))} Data modul tidak dihapus saat paket berubah.</p><button class="btn primary" data-act="nav" data-page="billing">Lihat paket</button></section>`;
    return I.view({D,orgId:st.orgId,org:st.org,render,toast});
  }

  /* ---------- Radar Nota: modul internal tahap awal ---------- */
  function notaView() {
    if (!N) return '<section class="card notice warn">Modul Radar Nota belum termuat. Muat ulang portal.</section>';
    const cloud = D.mode === 'supabase' ? D.notaCloud(st.user.id, st.orgId) : N.DemoCloud(st.orgId);
    return N.view({ orgId: st.orgId, orgName: st.org.name, userId: st.user.id, mode: D.mode,
      premium: isMasterAdmin() ? true : (D.mode === 'mock' ? true : st.org.legacy_premium),
      premiumInfo: { status: st.org.legacy_premium, source: D.mode === 'mock' ? 'demo' : 'subscriptions' },
      cloud, rerender: render, toast });
  }

  /* ================= Organisasi: satu halaman, delapan bagian =================
     Ringkasan, Anggota, Role & Akses, Cabang, Departemen, Aktivitas, Pengaturan, Keamanan.
     Hanya menampilkan data dari adapter. Yang belum didukung backend ditandai "Belum tersedia";
     tidak ada nama, email, aktivitas, atau kuota yang dikarang. Kunci tab 'structure' = Cabang. */
  const ORG_TABS = [['overview', 'Ringkasan'], ['members', 'Anggota'], ['roles', 'Role & Akses'], ['structure', 'Cabang'],
    ['departments', 'Departemen'], ['activity', 'Aktivitas'], ['settings', 'Pengaturan'], ['security', 'Keamanan']];
  const ORG_STATUS = { active: { t: 'Aktif', c: 'live' }, invited: { t: 'Diundang', c: 'warn' }, suspended: { t: 'Ditangguhkan', c: 'bad' } };
  const ORG_ACTION = { 'org.create': 'Organisasi dibuat', 'member.add': 'Anggota ditambahkan', 'member.role': 'Role anggota diubah',
    'member.remove': 'Anggota dikeluarkan', 'branch.add': 'Cabang ditambahkan', 'branch.remove': 'Cabang dihapus',
    'department.add': 'Departemen ditambahkan', 'department.remove': 'Departemen dihapus', 'subscription.simulated': 'Paket disimulasikan (demo)' };
  const orgUi = { orgId: null, q: '', role: '', status: '' };
  const orgWhen = d => { const t = d ? new Date(d) : null; return t && !isNaN(t) ? t.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; };
  const orgMatch = (search, role, status) => {
    const q = orgUi.q.trim().toLowerCase();
    return (!q || search.includes(q)) && (!orgUi.role || role === orgUi.role) && (!orgUi.status || status === orgUi.status);
  };
  const orgIsFree = () => !isMasterAdmin() && !st.ent.unknown && st.ent.plan_key === 'free';

  // Kuota: paket yang gagal dibaca TIDAK boleh tampil sebagai Free atau "Tanpa batas".
  function orgQuota(key, used) {
    if (isMasterAdmin()) return { known: true, limit: null, used, over: false };
    if (st.ent.unknown) return { known: false, limit: null, used, over: false };
    const limit = planLimit(key);
    if (limit === undefined) return { known: false, limit: null, used, over: false };   // kuota tidak ada di katalog: bukan tanpa batas
    return { known: true, limit, used, over: limit !== null && used > limit };
  }
  function orgMeter(label, q) {
    if (!q.known) return `<div class="org-quota"><div class="row between"><span>${label}</span><span class="badge warn">Belum terbaca</span></div><p class="faint org-small">Kuota tidak ditampilkan karena status paket belum terbaca. Ini bukan berarti paket Free.</p></div>`;
    const pct = q.limit === null ? 0 : q.limit === 0 ? 100 : Math.min(100, Math.round(q.used / q.limit * 100));
    return `<div class="org-quota"><div class="row between"><span>${label}</span><span class="mono muted">${fmtN(q.used)} / ${q.limit === null ? '∞' : fmtN(q.limit)}</span></div>${q.limit === null ? '' : `<div class="meter ${pct >= 85 ? 'hot' : ''}" role="img" aria-label="${label} ${pct}%"><i style="width:${pct}%"></i></div>`}${q.over ? '<p class="org-small org-warn">Melebihi kuota paket saat ini. Tidak ada data yang dihapus; penambahan baru dikunci.</p>' : ''}</div>`;
  }
  // Nama/email anggota lain belum disediakan adapter Supabase: jangan tampilkan potongan ID sebagai nama.
  function orgMember(m) {
    const sid = String(m.user_id || '').slice(0, 8);
    const noName = !m.name || (!m.email && String(m.name) === sid);
    return { name: noName ? 'Nama belum tersedia' : m.name, email: m.email || '', noName, sid,
      removeName: noName ? 'anggota ' + sid : m.name };
  }
  const orgSoon = (title, items) => `<div class="card org-soon"><h3>${title}</h3><ul class="org-soonlist">${items.map(t => `<li><span>${t}</span><span class="badge off">Belum tersedia</span></li>`).join('')}</ul><p class="faint org-small">Menunggu dukungan backend. Tampilan ini tidak membuat data sendiri.</p></div>`;

  function orgStrip() {
    const o = st.org, um = orgQuota('users', usedUsers());
    const chip = (l, q) => `<span class="org-chip"><span class="muted">${l}</span> <b class="mono">${!q.known ? 'belum terbaca' : fmtN(q.used) + ' / ' + (q.limit === null ? '∞' : fmtN(q.limit))}</b></span>`;
    return `<div class="org-strip" aria-label="Paket dan kuota"><span class="badge plan">${esc(planLabel())}</span>${chip('Anggota', um)}${isUmkm() ? '' : chip('Cabang', orgQuota('branches', o.branches.length))}</div>`;
  }

  function orgView() {
    const o = st.org;
    const tabs = isUmkm() ? [['members', 'Anggota tim']] : ORG_TABS;
    if (!tabs.some(t => t[0] === st.orgTab)) st.orgTab = 'members';
    if (orgUi.orgId !== st.orgId) Object.assign(orgUi, { orgId: st.orgId, q: '', role: '', status: '' });
    const tabHtml = tabs.length > 1 ? `<div class="tabs org-tabs" role="tablist" aria-label="Bagian organisasi">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${st.orgTab === k}" data-act="org-tab" data-tab="${k}">${esc(l)}</button>`).join('')}</div>` : '';
    const bodies = { overview: overviewTab, members: membersTab, roles: rolesTab, structure: structureTab, departments: departmentsTab, activity: activityTab, settings: settingsTab, security: securityTab };
    const body = (bodies[st.orgTab] || membersTab)();
    return `<div class="page-head"><div><h1>${isUmkm() ? 'Tim' : 'Organisasi'}</h1><p>${esc(o.name)} · ${E.SEGMENTS[o.segment]} · ${usedUsers()} anggota</p></div></div>${o.legacy_only ? '<div class="notice warn" style="margin-bottom:14px">Fondasi organisasi (schema eco) belum diaktifkan di Supabase. Anggota tim, cabang, dan role belum tersedia; saat ini hanya akun Anda yang tampil.</div>' : ''}${tabHtml}${st.orgTab === 'overview' ? '' : orgStrip()}<div class="org-body" role="tabpanel">${body}</div>`;
  }

  function overviewTab() {
    const o = st.org, ent = st.ent;
    const um = orgQuota('users', usedUsers()), br = orgQuota('branches', o.branches.length);
    const by = s => o.members.filter(m => m.status === s).length;
    const owners = o.members.filter(m => m.role_key === 'owner' && m.status === 'active').length;
    const subOk = o.sub && !ent.downgraded && (o.sub.status === 'active' || o.sub.status === 'trialing');
    const stCls = ent.unknown || !o.sub ? 'warn' : subOk ? 'live' : 'bad';
    const notes = (ent.unknown ? `<div class="notice warn">Status paket organisasi belum dapat dibaca, sehingga kuota dan fasilitas tidak ditampilkan. Organisasi ini tidak dianggap Free. Hubungi admin sebelum membeli ulang.</div>` : '')
      + (orgIsFree() ? `<div class="notice info">Paket Free untuk penggunaan individu: hanya Owner dan tanpa undangan anggota. Pengelolaan tim tersedia mulai paket Starter.</div>` : '');
    const go = (k, l) => `<button class="btn ghost sm" data-org-goto="${k}">${l}</button>`;
    return `<div class="stack" style="gap:14px">${notes}
      <div class="card org-plan"><div class="row between wrap"><div><div class="muted org-small">Paket organisasi</div><h2>${esc(planLabel())}</h2></div><span class="badge ${stCls}">${esc(statusText())}</span></div>
        <p class="muted org-small" style="margin-top:6px">Paket menentukan fasilitas dan kuota. Role menentukan hak akses.</p>
        <div class="org-quotas">${orgMeter('Anggota', um)}${orgMeter('Cabang', br)}${orgMeter('Departemen', orgQuota('departments', o.departments.length))}</div>
        <div class="row wrap" style="margin-top:14px"><a class="btn sm" href="#billing">Lihat paket</a></div></div>
      <div class="grid g3 org-cards">
        <section class="card"><h3>Tim</h3><div class="org-facts"><div><b>${fmtN(by('active'))}</b><span class="muted">aktif</span></div><div><b>${fmtN(by('invited'))}</b><span class="muted">diundang</span></div><div><b>${fmtN(owners)}</b><span class="muted">Owner aktif</span></div></div><div class="row wrap">${go('members', 'Lihat anggota')}</div></section>
        <section class="card"><h3>Struktur</h3><div class="org-facts"><div><b>${fmtN(o.branches.length)}</b><span class="muted">cabang</span></div><div><b>${fmtN(o.departments.length)}</b><span class="muted">departemen</span></div></div><div class="row wrap">${go('structure', 'Cabang')}${go('departments', 'Departemen')}</div></section>
        <section class="card"><h3>Akses Anda</h3><div class="org-facts"><div><b>${esc(orgRoleLabel(o))}</b><span class="muted">role Anda</span></div></div><div class="row wrap">${go('roles', 'Role & Akses')}${go('security', 'Keamanan')}</div></section>
      </div></div>`;
  }

  function membersTab() {
    const o = st.org, ent = st.ent, lim = planLimit('users'), manage = can('members.manage'), rolesOk = can('roles.manage');
    const isOwner = isMasterAdmin() || o.role === 'owner';
    const roleOpts = sel => E.ROLES.filter(r => r.key !== 'owner' || isOwner || sel === 'owner').map(r => `<option value="${r.key}" ${r.key === sel ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    const full = lim !== null && usedUsers() >= lim;
    const over = lim !== null && usedUsers() > lim;
    const form = manage ? `<form class="card" data-form="add-member" novalidate><h3 style="margin-bottom:10px">Tambah anggota</h3>
      <div class="form-row cols"><div class="field"><label for="am-e">Email</label><input id="am-e" class="input" type="email" inputmode="email" placeholder="nama@perusahaan.id" ${full ? 'disabled' : ''} required></div>
      <div class="field"><label for="am-r">Role</label><select id="am-r" class="select" ${full ? 'disabled' : ''}>${roleOpts('employee')}</select></div>
      <button class="btn primary" type="submit" ${full ? 'disabled' : ''}>Undang</button></div>
      ${full ? `<div class="notice warn" style="margin-top:10px">${orgIsFree() ? 'Paket Free hanya untuk individu dan tidak dapat mengundang anggota. ' : ''}Batas ${lim} pengguna paket ${esc(planLabel())} tercapai. <a href="#billing">Upgrade paket</a></div>` : `<p class="faint" style="font-size:.8rem;margin-top:8px">${ent.unknown && !isMasterAdmin() ? `${usedUsers()} pengguna terdaftar. Kuota belum terbaca karena status paket belum terbaca.` : lim === null ? `${usedUsers()} pengguna terpakai (tanpa batas).` : `${usedUsers()} dari ${fmtN(lim)} pengguna terpakai.`}</p>`}</form>`
      : `<div class="notice">Role Anda (${esc(roleName(o.role))}) tidak dapat mengelola anggota. Hubungi Owner atau Organization Admin.</div>`;
    const overNote = over ? `<div class="notice warn">Jumlah anggota (${fmtN(usedUsers())}) melebihi kuota paket saat ini (${fmtN(lim)}). Tidak ada anggota yang dihapus; undangan baru dikunci sampai jumlahnya sesuai kuota.</div>` : '';
    const invited = o.members.filter(m => m.status === 'invited').length;
    const inviteNote = invited ? `<div class="notice info">${fmtN(invited)} anggota berstatus Diundang. Status undangan hanya ditampilkan; pembatalan dan kirim ulang undangan belum tersedia di backend.</div>` : '';
    let shown = 0;
    const rows = o.members.map(m => {
      const v = orgMember(m);
      const self = m.user_id === st.user.id || m.user_id === 'u_me';
      const roleCell = rolesOk && (m.role_key !== 'owner' || isOwner) ? `<select class="select" style="min-height:38px" data-act="role-change" data-user="${esc(m.user_id)}" aria-label="Role ${esc(v.name)}">${roleOpts(m.role_key)}</select>` : `<span class="badge vio">${esc(roleName(m.role_key))}</span>`;
      const rm = manage && !self && (m.role_key !== 'owner' || isOwner) ? `<button class="btn danger sm" data-act="ask-remove" data-user="${esc(m.user_id)}" data-name="${esc(v.removeName)}">Keluarkan</button>` : '';
      const s = ORG_STATUS[m.status] || { t: m.status || 'Tidak diketahui', c: 'warn' };
      const search = [v.noName ? '' : v.name, v.email, v.sid, roleName(m.role_key)].join(' ').toLowerCase();
      const vis = orgMatch(search, m.role_key, m.status); if (vis) shown++;
      const sub = v.email ? `<div class="muted" style="font-size:.82rem;overflow-wrap:anywhere">${esc(v.email)}</div>` : `<div class="faint" style="font-size:.82rem">Email belum tersedia · ID ${esc(v.sid)}</div>`;
      return `<tr data-org-row data-search="${esc(search)}" data-role="${esc(m.role_key)}" data-status="${esc(m.status)}" class="${vis ? '' : 'hidden'}"><td class="who"><div class="row"><span class="avatar">${esc(v.noName ? '?' : initials(v.name))}</span><div style="min-width:0"><div style="font-weight:600">${v.noName ? `<span class="muted">${esc(v.name)}</span>` : esc(v.name)}${self ? ' <span class="faint">(Anda)</span>' : ''}</div>${sub}</div></div></td>
        <td data-label="Role">${roleCell}</td><td data-label="Status"><span class="badge ${s.c}">${esc(s.t)}</span></td><td class="actions">${rm}</td></tr>`;
    }).join('');
    const roleFilter = `<option value="">Semua role</option>` + E.ROLES.map(r => `<option value="${r.key}" ${orgUi.role === r.key ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    const statFilter = `<option value="">Semua status</option>` + Object.keys(ORG_STATUS).map(k => `<option value="${k}" ${orgUi.status === k ? 'selected' : ''}>${ORG_STATUS[k].t}</option>`).join('');
    const toolbar = `<div class="org-toolbar"><div class="field"><label class="sr" for="org-q">Cari anggota</label><input id="org-q" class="input" type="search" placeholder="Cari nama, email, atau role" value="${esc(orgUi.q)}" data-org-filter="q" autocomplete="off"></div>
      <div class="field"><label class="sr" for="org-fr">Filter role</label><select id="org-fr" class="select" data-org-filter="role">${roleFilter}</select></div>
      <div class="field"><label class="sr" for="org-fs">Filter status</label><select id="org-fs" class="select" data-org-filter="status">${statFilter}</select></div></div>
      <p class="faint org-small" id="org-count" aria-live="polite">${shown} dari ${o.members.length} anggota</p>`;
    return `<div class="stack" style="gap:14px">${form}${overNote}${inviteNote}<div class="card">${toolbar}<table class="t"><thead><tr><th>Anggota</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <div class="empty ${shown || !o.members.length ? 'hidden' : ''}" id="org-nomatch"><h3>Tidak ada anggota yang cocok</h3><p>Ubah kata kunci atau filter.</p></div></div></div>`;
  }

  function rolesTab() {
    const o = st.org, counts = {};
    o.members.forEach(m => { counts[m.role_key] = (counts[m.role_key] || 0) + 1; });
    const cards = E.ROLES.map(r => `<div class="org-role"><div class="row between"><b>${esc(r.name)}</b><span class="badge ${counts[r.key] ? 'vio' : ''}">${counts[r.key] || 0} anggota</span></div><p class="muted org-small">${esc(r.desc)}</p><p class="faint org-small">${r.perms.length} dari ${E.PERMISSIONS.length} permission</p></div>`).join('');
    const head = E.ROLES.map(r => `<th title="${esc(r.desc)}">${esc(r.name)}</th>`).join('');
    const body = E.PERMISSIONS.map(p => `<tr><td>${esc(p.description)}<div class="faint mono" style="font-size:.72rem">${p.key}</div></td>${E.ROLES.map(r => `<td class="${r.perms.includes(p.key) ? 'y' : 'n'}" aria-label="${r.perms.includes(p.key) ? 'ya' : 'tidak'}">${r.perms.includes(p.key) ? '●' : '–'}</td>`).join('')}</tr>`).join('');
    return `<div class="stack" style="gap:12px"><div class="notice info">Paket menentukan fasilitas dan kuota. Role menentukan hak akses. Matriks ini adalah role dasar. Permission yang dapat dikonfigurasi per organisasi disiapkan pada tahap berikutnya; saat ini role bersifat tetap dan dicek di server melalui RLS.</div><div class="org-roles">${cards}</div><div class="card matrix"><table><thead><tr><th>Permission</th>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`;
  }

  // Daftar cabang/departemen: tombol Hapus tetap memakai handler rm-struct yang sudah ada.
  function orgList(arr, kind, manage) {
    return arr.length ? `<div class="stack org-list" style="margin-top:10px">${arr.map(x => `<div class="row between org-item"><span>${esc(x.name)}</span>${manage ? `<button class="btn ghost danger sm" data-act="rm-struct" data-kind="${kind}" data-id="${esc(x.id)}" aria-label="Hapus ${esc(x.name)}">Hapus</button>` : ''}</div>`).join('')}</div>` : '';
  }

  function structureTab() {
    const o = st.org, ent = st.ent, multi = hasFeature('multi_branch'), manage = can('org.manage');
    const lim = planLimit('branches'), full = lim !== null && o.branches.length >= lim;
    const q = orgQuota('branches', o.branches.length);
    const viewOnly = manage ? '' : '<div class="notice">Role Anda hanya dapat melihat struktur organisasi.</div>';
    if (!multi) {
      return `<div class="stack" style="gap:14px">${viewOnly}<div class="empty"><div class="picon">${icon('org')}</div><h3>${ent.unknown ? 'Status paket belum terbaca' : 'Multi-cabang belum tersedia di paket ' + esc(planLabel())}</h3><p>${ent.unknown ? 'Fitur cabang belum dibuka karena status paket organisasi belum dapat dibaca.' : 'Fitur ini tersedia ' + esc(needPlanText({ feature: 'multi_branch' })) + '.'}</p>${o.branches.length ? `<p class="faint org-small" style="margin-top:6px">${fmtN(o.branches.length)} cabang tercatat.</p>` : ''}<p style="margin-top:12px"><button class="btn sm" data-act="nav" data-page="billing">Lihat paket</button></p></div></div>`;
    }
    const card = `<div class="card"><div class="row between"><h3>Cabang</h3><span class="mono muted">${!q.known ? 'Belum terbaca' : o.branches.length + ' / ' + (lim === null ? '∞' : lim)}</span></div>${orgList(o.branches, 'branch', manage) || '<p class="muted" style="margin-top:8px">Belum ada cabang.</p>'}
        ${manage ? `<form data-form="add-branch" class="row" style="margin-top:12px" novalidate><div class="field" style="flex:1"><label class="sr" for="br">Nama cabang</label><input id="br" class="input" placeholder="Nama cabang" ${full ? 'disabled' : ''}></div><button class="btn primary" ${full ? 'disabled' : ''}>Tambah</button></form>${full ? `<p class="faint" style="font-size:.8rem;margin-top:8px">Batas cabang tercapai.</p>` : ''}` : ''}${q.over ? '<p class="org-small org-warn" style="margin-top:8px">Jumlah cabang melebihi kuota paket saat ini. Tidak ada cabang yang dihapus.</p>' : ''}</div>`;
    return `<div class="stack" style="gap:14px">${viewOnly}<div class="grid g2">${card}${orgSoon('Pengelolaan cabang lanjutan', ['Ubah nama cabang', 'Tempatkan anggota ke cabang'])}</div></div>`;
  }

  function departmentsTab() {
    const o = st.org, manage = can('org.manage');
    const dq = orgQuota('departments', o.departments.length), dfull = dq.known && dq.limit !== null && o.departments.length >= dq.limit;
    const card = `<div class="card"><div class="row between"><h3>Departemen</h3><span class="mono muted">${!dq.known ? 'Belum terbaca' : o.departments.length + ' / ' + (dq.limit === null ? '∞' : dq.limit)}</span></div>${orgList(o.departments, 'department', manage) || '<p class="muted" style="margin-top:8px">Belum ada departemen.</p>'}
      ${manage ? `<form data-form="add-dept" class="row" style="margin-top:12px" novalidate><div class="field" style="flex:1"><label class="sr" for="dp">Nama departemen</label><input id="dp" class="input" placeholder="Nama departemen" ${dfull ? 'disabled' : ''}></div><button class="btn primary" ${dfull ? 'disabled' : ''}>Tambah</button></form>${dfull ? '<p class="faint" style="font-size:.8rem;margin-top:8px">Batas departemen paket ini tercapai.</p>' : ''}` : ''}
      <p class="faint org-small" style="margin-top:10px">Batas departemen mengikuti paket. Saat ini batas hanya diterapkan pada tampilan; penegakan di server belum dilakukan.</p></div>`;
    return `<div class="stack" style="gap:14px">${manage ? '' : '<div class="notice">Role Anda hanya dapat melihat struktur organisasi.</div>'}<div class="grid g2">${card}${orgSoon('Pengelolaan departemen lanjutan', ['Ubah nama departemen', 'Tempatkan anggota ke departemen'])}</div></div>`;
  }

  function activityTab() {
    const o = st.org;
    if (!hasFeature('audit_log')) {
      return `<div class="empty"><div class="picon">${icon('org')}</div><h3>${st.ent.unknown ? 'Status paket belum terbaca' : 'Aktivitas belum termasuk paket ' + esc(planLabel())}</h3><p>${st.ent.unknown ? 'Riwayat aktivitas belum dibuka karena status paket organisasi belum dapat dibaca.' : 'Riwayat aktivitas tersedia ' + esc(needPlanText({ feature: 'audit_log' })) + '.'}</p></div>`;
    }
    if (!can('audit.read')) return '<div class="notice">Role Anda tidak memiliki izin untuk melihat aktivitas organisasi.</div>';
    const list = o.audit || [];
    if (!list.length) {
      return D.mode === 'mock'
        ? '<div class="empty"><h3>Belum ada aktivitas tercatat</h3><p>Tambah anggota atau ubah role untuk melihat riwayatnya di sini.</p></div>'
        : '<div class="empty"><h3>Riwayat aktivitas belum tersedia</h3><p>Server belum menyediakan data aktivitas untuk portal ini, sehingga tidak ada yang ditampilkan.</p></div>';
    }
    return `<div class="card"><div class="row between"><h3>Aktivitas terbaru</h3><span class="mono muted">${list.length}</span></div><div class="stack org-log" style="margin-top:10px">${list.map(a => `<div class="org-logrow"><div><div style="font-weight:600">${esc(ORG_ACTION[a.action] || a.action)}</div><div class="muted org-small">${esc(a.actor || '—')} · <span class="mono">${esc(a.action)}</span></div></div><span class="faint org-small">${orgWhen(a.at)}</span></div>`).join('')}</div></div>`;
  }

  function settingsTab() {
    const o = st.org;
    const f = (l, v) => `<div class="org-fact"><dt class="muted">${l}</dt><dd>${v}</dd></div>`;
    return `<div class="stack" style="gap:14px"><div class="grid g2"><div class="card"><h3>Profil organisasi</h3><dl class="org-dl">${f('Nama', esc(o.name))}${f('Segmen', esc(E.SEGMENTS[o.segment] || '—'))}${f('Role Anda', esc(orgRoleLabel(o)))}${f('Organisasi pada akun ini', fmtN(st.orgs.length))}${f('Paket', esc(planLabel()))}</dl><p class="faint org-small" style="margin-top:10px">Paket dikelola di halaman <a href="#billing">Langganan</a>.</p></div>
      ${orgSoon('Ubah pengaturan', ['Ubah nama organisasi', 'Ubah profil organisasi'])}</div></div>`;
  }

  function securityTab() {
    const o = st.org, legacy = !!o.legacy_only, demo = D.mode === 'mock';
    const owners = o.members.filter(m => m.role_key === 'owner' && m.status === 'active').length;
    const on = '<span class="badge live">Berlaku</span>', na = '<span class="badge warn">Belum aktif</span>', soon = '<span class="badge off">Belum tersedia</span>';
    const row = (t, d, b) => `<div class="org-secrow"><div><b>${t}</b><p class="muted org-small">${d}</p></div>${b}</div>`;
    const guard = legacy ? na : on;
    return `<div class="stack" style="gap:14px">${legacy ? '<div class="notice warn">Perlindungan di tingkat organisasi belum aktif karena fondasi organisasi belum diaktifkan di Supabase.</div>' : ''}
      <div class="card"><h3 style="margin-bottom:6px">Perlindungan akses</h3>
        ${row('Pembatasan Owner', 'Hanya Owner yang dapat mengubah, mengeluarkan, atau mengangkat Owner.', guard)}
        ${row('Minimal satu Owner aktif', `Organisasi tidak dapat kehilangan Owner aktif terakhir. Saat ini ${fmtN(owners)} Owner aktif.`, guard)}
        ${row('Pemeriksaan izin', demo ? 'Mode demo: izin dicek oleh adapter demo, bukan oleh server sungguhan.' : 'Setiap perubahan dicek ulang di server (RLS), tidak hanya di tampilan ini.', guard)}</div>
      <div class="card"><h3 style="margin-bottom:6px">Keamanan akun</h3>
        ${row('Autentikasi dua langkah (MFA/2FA)', 'Backend belum menyediakan pengaturan ini untuk organisasi.', soon)}
        ${row('Single sign-on (SSO)', 'Belum ada pengaturan SSO di portal.', soon)}
        ${row('Riwayat masuk dan sesi aktif', 'Belum ada data sesi dari backend.', soon)}</div></div>`;
  }

  // Satu kali: pintasan antarbagian dan pencarian/filter anggota tanpa render ulang (fokus input tidak hilang).
  (function orgBind() {
    document.addEventListener('click', ev => {
      const g = ev.target.closest && ev.target.closest('[data-org-goto]'); if (!g) return;
      st.orgTab = g.dataset.orgGoto; render();
    });
    const apply = ev => {
      const t = ev.target; if (!t || !t.dataset || !t.dataset.orgFilter) return;
      orgUi[t.dataset.orgFilter] = t.value;
      const rows = document.querySelectorAll('[data-org-row]'); let shown = 0;
      rows.forEach(r => { const v = orgMatch(r.dataset.search || '', r.dataset.role, r.dataset.status); r.classList.toggle('hidden', !v); if (v) shown++; });
      const c = document.getElementById('org-count'); if (c) c.textContent = shown + ' dari ' + rows.length + ' anggota';
      const n = document.getElementById('org-nomatch'); if (n) n.classList.toggle('hidden', shown > 0 || !rows.length);
    };
    document.addEventListener('input', apply); document.addEventListener('change', apply);
  })();

  function billingView() {
    const o = st.org, ent = st.ent, sub = o.sub || {}, left = E.daysLeft(o.sub), manage = can('billing.manage');
    const demo = D.mode === 'mock';
    const premium = premiumLine() ? `${esc(premiumLine())}. Hanya dibaca dari tabel subscriptions Radar Nota, yang tetap menjadi sumber kebenaran. Pemetaan Premium ke paket ekosistem belum diputuskan.` : 'Premium Radar Nota belum terhubung ke langganan terpusat ini.';
    const notes = demo
      ? `<div class="notice warn">Mode prototipe: perubahan paket di sini hanya simulasi lokal.</div><div class="notice bill-note">${premium}</div>`
      : `<div class="notice bill-note"><p>Status langganan hanya ditetapkan server setelah pembayaran terverifikasi. Pembelian paket dari portal belum tersedia.</p><p>${premium}</p></div>`;
    // Kartu paket dari katalog database. Hanya paket aktif yang ditawarkan; katalog gagal = tidak ada kartu dan tidak ada tombol beli.
    const rp = n => 'Rp' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const contactUrl = (window.RADAR_CONFIG && window.RADAR_CONFIG.contactUrl) || '';
    const lim = (v, unit) => v === undefined ? 'Belum terbaca' : v === null ? 'Tanpa batas ' + unit : fmtN(v) + ' ' + unit;
    const cards = E.catalogState().status !== 'ready' ? '' : E.offeredPlans().map(p => {
      // Pembayar Premium Radar Nota tidak diberi tanda "Paket saat ini" pada kartu Free.
      const cur = p.key === ent.plan_key && !(p.key === 'free' && (o.legacy_premium === true || o.legacy_premium_status === 'unknown'));
      const mods = p.products.map(k => { const pr = E.getProduct(k); return pr ? `<span class="badge ${pr.status === 'live' ? 'live' : ''}">${esc(pr.name.replace('Radar ', ''))}${pr.status === 'planned' ? ' (segera)' : ''}</span>` : ''; }).join('');
      const feats = p.features.map(f => `<span class="badge">${esc(E.FEATURE_LABELS[f] || f)}</span>`).join('');
      const price = p.custom_contract ? 'Harga sesuai kontrak' : p.price_monthly === null ? 'Harga belum tersedia' : p.price_monthly === 0 ? 'Rp0 / bulan' : rp(p.price_monthly) + ' / bulan';
      const yearly = !p.custom_contract && p.price_monthly > 0 ? (p.price_yearly ? ' · ' + rp(p.price_yearly) + ' / tahun' : ' · harga tahunan belum tersedia') : '';
      const trial = p.trial_days > 0 ? ` · uji coba ${p.trial_days} hari` : '';
      const L = p.limits;
      const limits = p.custom_contract ? '<li>Kuota sesuai kontrak</li>' : `<li>${lim(L.users, 'pengguna')}</li><li>${lim(L.branches, 'cabang')}</li><li>${lim(L.departments, 'departemen')}</li><li>${lim(L.organizations, 'organisasi')}</li><li>${lim(L.tx_per_month, 'transaksi/bulan')}</li><li>${L.storage_gb === undefined ? 'Belum terbaca' : L.storage_gb === null ? 'Tanpa batas penyimpanan' : fmtN(L.storage_gb) + ' GB penyimpanan'}</li><li>${L.retention_days === undefined ? 'Belum terbaca' : L.retention_days === null ? 'Retensi tanpa batas' : 'Retensi ' + fmtN(L.retention_days) + ' hari'}</li>`;
      const cta = p.custom_contract
        ? (contactUrl ? `<a class="btn sm block" href="${esc(contactUrl)}" rel="noopener">Minta penawaran</a>` : '<p class="faint" style="font-size:.8rem">Hubungi tim RADAR untuk penawaran kontrak.</p>')
        : `<button class="btn sm block" data-act="plan-pick" data-plan="${p.key}" ${cur || !manage || !demo ? 'disabled' : ''} ${!manage ? 'title="Hanya Owner yang dapat mengubah langganan"' : ''}>${cur ? 'Sedang dipakai' : demo ? 'Pilih (simulasi)' : 'Pembelian belum tersedia'}</button>`;
      return `<article class="card plan-card ${cur ? 'glow' : ''}">
        <header class="plan-head"><h3>${esc(p.name)}</h3>${cur ? '<span class="badge plan">Paket saat ini</span>' : ''}${p.custom_contract ? '<span class="badge vio">Kontrak khusus</span>' : ''}</header>
        <p class="muted plan-price">${esc(price + yearly + trial)}</p>
        <ul class="plan-limits">${limits}</ul>
        ${mods ? `<div class="plan-chips">${mods}</div>` : ''}
        ${feats ? `<div class="plan-chips plan-feats">${feats}</div>` : ''}
        <div class="plan-cta">${cta}</div></article>`;
    }).join('');
    return `<div class="page-head"><div><h1>Langganan</h1><p>${esc(o.name)}</p></div></div>
    <div class="stack" style="gap:14px">
      ${notes}
      ${catalogNotice()}
      ${o.legacy_only ? '<div class="notice warn">Fondasi organisasi (schema <span class="mono">eco</span>) belum diaktifkan di Supabase, sehingga langganan terpusat belum tersedia. Yang tampil hanyalah status Premium Radar Nota yang dibaca (hanya-baca) dari tabel lama.</div>' : ''}
      <section class="card glow"><div class="row between wrap"><div><div class="muted" style="font-size:.8rem">Paket berlaku</div><div class="kpi"><div class="value gradtext">${esc(planLabel())}</div></div></div><span class="badge ${ent.unknown || ent.downgraded ? 'warn' : sub.status === 'active' ? 'live' : sub.status === 'trialing' ? 'plan' : 'bad'}">${esc(statusText())}</span></div>
        <div class="bill-meta"><div><div class="muted" style="font-size:.8rem">Berakhir</div><div>${o.sub ? (sub.current_period_end ? fmtDate(sub.current_period_end) : ent.period_known ? '—' : 'Belum diketahui') : '—'}${left !== null ? ` <span class="muted">(${left} hari)</span>` : ''}</div></div><div><div class="muted" style="font-size:.8rem">Siklus</div><div>${!o.sub ? '—' : sub.billing_cycle === 'yearly' ? 'Tahunan' : 'Bulanan'}</div></div><div class="bill-src"><div class="muted" style="font-size:.8rem">Sumber status</div><div class="mono">${esc(sub.source || 'tidak ada data')}</div></div></div>
        ${ent.downgraded ? '<div class="notice warn" style="margin-top:12px">Langganan tidak aktif, sehingga hak akses mengikuti paket Free.</div>' : ''}
        ${o.addons.length ? `<div class="row wrap" style="margin-top:12px;gap:6px">${o.addons.map(a => `<span class="badge vio">${a.kind === 'extra_users' ? '+' + a.qty + ' pengguna' : a.kind === 'extra_branches' ? '+' + a.qty + ' cabang' : esc(a.product_key)}</span>`).join('')}</div>` : ''}</section>
      ${cards ? `<h2>Bandingkan paket</h2><div class="plan-grid">${cards}</div>` : ''}</div>`;
  }

  function createOrgForm() {
    return `<form class="card stack" data-form="create-org" novalidate><h3>Organisasi baru</h3>
      <div class="field"><label for="co-n">Nama organisasi</label><input id="co-n" class="input" maxlength="120" placeholder="mis. Toko Berkah Jaya" required></div>
      <div class="field"><label for="co-s">Jenis</label><select id="co-s" class="select"><option value="umkm">UMKM (toko, warung, jasa, freelancer)</option><option value="business">Business (UKM, distributor, multi-cabang)</option><option value="corporate">Corporate (grup, banyak departemen)</option></select></div>
      <button class="btn primary" type="submit">Buat organisasi</button><p class="faint" style="font-size:.8rem">Dimulai dengan paket Free. Anda menjadi Owner.</p></form>`;
  }

  function settingsView() {
    const o = st.org, faq = [
      ['Apa bedanya UMKM, Business, dan Corporate?', 'Satu platform yang sama. UMKM melihat tampilan sederhana; Business dan Corporate mendapat struktur cabang, role, dan kontrol tambahan sesuai paket.'],
      ['Mengapa banyak produk berstatus Direncanakan?', 'RADAR dibangun bertahap. Hanya produk yang sudah diuji yang ditandai Aktif. Anda bisa menekan “Beri tahu saya” pada produk yang diminati.'],
      ['Siapa yang boleh mengubah langganan?', 'Hanya Owner. Status langganan hanya ditetapkan server, bukan browser.'],
      ['Apakah data organisasi saya terpisah dari perusahaan lain?', 'Ya, itulah tujuan desainnya: setiap organisasi terisolasi lewat Row Level Security di database. Pada prototipe ini isolasi telah diuji pada database lokal, belum pada proyek Supabase Anda.']
    ];
    return `<div class="page-head"><div><h1>Akun</h1><p>Satu akun untuk semua produk dan organisasi.</p></div></div>
    <div class="stack" style="gap:14px">
      <section class="card"><div class="row"><span class="avatar" style="width:52px;height:52px">${esc(initials(st.user.name))}</span><div><h3>${esc(st.user.name)}</h3><div class="muted">${esc(st.user.email)}</div></div></div></section>
      <section class="card"><div class="row between wrap"><h2>Organisasi saya</h2><button class="btn sm" data-act="open-create-org">+ Organisasi baru</button></div>
        <div class="stack" style="margin-top:12px">${st.orgs.map(x => `<div class="row between wrap"><div><strong>${esc(x.name)}</strong> <span class="badge vio">${E.SEGMENTS[x.segment]}</span></div><span class="badge">${esc(roleName(x.role))}</span></div>`).join('')}</div></section>
      <section class="card"><h2>Bantuan</h2><div class="stack" style="margin-top:10px">${faq.map(([q, a]) => `<details><summary style="cursor:pointer;min-height:36px">${esc(q)}</summary><p class="muted" style="margin:6px 0 10px">${esc(a)}</p></details>`).join('')}</div></section>
      ${D.mode === 'mock' ? `<section class="card"><h2>Alat prototipe</h2><p class="muted" style="font-size:.88rem;margin:6px 0 12px">Hanya ada pada mode demo. Gunakan untuk memeriksa bagaimana tampilan berubah menurut role pada organisasi aktif. Pengecekan sebenarnya dilakukan database.</p>
        <div class="field"><label for="dev-role">Lihat sebagai role (di ${esc(o.name)})</label><select id="dev-role" class="select" data-act="dev-role">${E.ROLES.map(r => `<option value="${r.key}" ${r.key === o.role ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
        <button class="btn sm danger" style="margin-top:12px" data-act="dev-reset">Reset data demo</button></section>` : ''}
      <button class="btn block" data-act="signout">Keluar</button>
    </div>`;
  }

  function overlayView() {
    const ov = st.overlay; if (!ov) return '';
    let inner = '';
    if (ov.type === 'product') inner = productSheet(ov.key);
    if (ov.type === 'create-org') inner = `<div class="row"><h2>Organisasi baru</h2><button class="btn ghost sm x" data-act="close" aria-label="Tutup">✕</button></div><div style="margin-top:12px">${createOrgForm()}</div>`;
    if (ov.type === 'confirm') inner = `<h2>${esc(ov.title)}</h2><p class="muted" style="margin:8px 0 16px">${esc(ov.body)}</p><div class="row"><button class="btn block" data-act="close">Batal</button><button class="btn primary block" data-act="confirm-yes">Lanjutkan</button></div>`;
    if (ov.type === 'notif') { const n = notifications();
      inner = `<div class="row"><h2>Notifikasi</h2><button class="btn ghost sm x" data-act="close" aria-label="Tutup">✕</button></div><div class="stack" style="margin-top:12px">${n.length ? n.map(x => `<div class="notice ${x.lvl === 'info' ? 'info' : x.lvl === 'bad' || x.lvl === 'warn' ? 'warn' : ''}"><strong style="color:var(--text)">${esc(x.t)}</strong><div>${esc(x.d)}</div></div>`).join('') : `<div class="empty"><div class="picon">${icon('bell')}</div><h3>Tidak ada notifikasi</h3><p>Pemberitahuan tentang langganan, batas pemakaian, dan undangan tim akan muncul di sini.</p></div>`}</div>`; }
    if (ov.type === 'search') inner = `<div class="row"><label class="sr" for="q">Cari</label><input id="q" class="input" placeholder="Cari halaman, produk, anggota…" autocomplete="off"><button class="btn ghost sm" data-act="close" aria-label="Tutup">✕</button></div><div id="results" class="search-results" role="listbox"></div>`;
    return `<div class="overlay" data-act="overlay-bg"><div class="sheet" role="dialog" aria-modal="true">${inner}</div></div>`;
  }

  /* ---------- pencarian global ---------- */
  function searchIndex() {
    const idx = NAV().map(([k, l, i]) => ({ label: l, hint: 'Halaman', icon: i, go: () => go(k) }));
    E.PRODUCTS.forEach(p => idx.push({ label: p.name, hint: 'Produk · ' + p.tagline, icon: p.key, go: () => { st.overlay = { type: 'product', key: p.key }; render(); } }));
    if (st.org) st.org.members.forEach(m => idx.push({ label: m.name, hint: 'Anggota · ' + m.email, icon: 'user', go: () => { st.orgTab = 'members'; go('org'); } }));
    idx.push({ label: 'Buat organisasi baru', hint: 'Tindakan', icon: 'org', go: () => { st.overlay = { type: 'create-org' }; render(); } });
    return idx;
  }
  function runSearch(q) {
    q = q.trim().toLowerCase();
    const res = $('#results'); if (!res) return;
    const items = searchIndex().filter(i => !q || (i.label + ' ' + i.hint).toLowerCase().includes(q)).slice(0, 8);
    window.__searchItems = items;
    res.innerHTML = items.length ? items.map((it, n) => `<button role="option" data-act="search-go" data-n="${n}"><span class="picon" style="width:34px;height:34px;border-radius:10px">${icon(it.icon)}</span><span><div>${esc(it.label)}</div><div class="faint" style="font-size:.78rem">${esc(it.hint)}</div></span></button>`).join('') : '<p class="muted" style="padding:12px">Tidak ada hasil.</p>';
  }

  /* ---------- navigasi & events ---------- */
  function go(page) {
    if (!page) page = 'catalog';
    st.overlay = null;
    st.page = page;
    mountedModule = '';
    if (page !== 'pos' && posInstance) { try { posInstance.destroy(); } catch (_) {} posInstance = null; }
    if (location.hash !== '#' + page) {
      try { history.pushState({ radarPage: page }, '', '#' + page); }
      catch (e) { try { location.hash = page; } catch (_) {} }
    }
    render();
    const m = $('#page'); if (m) m.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function bindAfter() { const q = $('#q'); if (q) { q.focus(); q.oninput = () => runSearch(q.value); runSearch(q.value); } }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act;
    if (a === 'overlay-bg') { if (ev.target === el) { st.overlay = null; render(); } return; }
    if (el.tagName === 'SELECT' || el.tagName === 'OPTION') return;
    if (a.startsWith('inv-') && I) { I.click(a,el,{D,orgId:st.orgId,org:st.org,render,toast}).then(()=>{}); return; }
    const h = {
      nav: () => go(el.dataset.page), 'open-nota': () => go('nota'), 'open-inventory': () => go('inventory'), 'open-pos': () => go('pos'), 'back-home': () => go('catalog'), 'retry-org-load': async () => { await refresh(); render(); },
      'retry-admin': async () => { try { st.user = await D.getSession(); } catch (e) { toast('Gagal memeriksa ulang: ' + ((e && e.message) || e), true); render(); return; } await refresh(); render(); }, reload: () => location.reload(), 'nota-reset': () => { st.notaPreview = null; render(); }, 'nota-print': () => { if (st.notaPreview) window.print(); }, close: () => { st.overlay = null; render(); },
      'open-product': () => { st.overlay = { type: 'product', key: el.dataset.key }; render(); },
      'open-notif': () => { st.overlay = { type: 'notif' }; render(); }, 'open-search': () => { st.overlay = { type: 'search' }; render(); },
      'open-create-org': () => { st.overlay = { type: 'create-org' }; render(); },
      'cat-filter': () => { st.catFilter = el.dataset.f; render(); }, 'org-tab': () => { st.orgTab = el.dataset.tab; render(); },
      'dismiss-onb': () => { st.onbDismissed = true; try { localStorage.setItem('radar.onb.dismiss', '1'); } catch (e) { /* abaikan */ } render(); },
      waitlist: () => act(() => D.toggleWaitlist(st.orgId, el.dataset.key)),
      'ask-remove': () => { const u = el.dataset.user; st.overlay = { type: 'confirm', title: 'Keluarkan ' + el.dataset.name + '?', body: 'Anggota ini akan kehilangan akses ke organisasi.', run: () => D.removeMember(st.orgId, u), ok: 'Anggota dikeluarkan' }; render(); },
      'rm-struct': () => act(() => D.removeStructure(st.orgId, el.dataset.kind, el.dataset.id), 'Dihapus'),
      'plan-pick': () => { const pk = el.dataset.plan, name = planNameOf(pk); st.overlay = { type: 'confirm', title: 'Simulasikan paket ' + name + '?', body: 'Ini hanya simulasi di browser ini. Tidak ada pembayaran dan tidak mengubah langganan sungguhan.', run: () => D.simulatePlanChange(st.orgId, pk), ok: 'Paket disimulasikan: ' + name }; render(); },
      'confirm-yes': () => { const ov = st.overlay; st.overlay = null; act(ov.run, ov.ok); },
      'search-go': () => { const it = (window.__searchItems || [])[+el.dataset.n]; st.overlay = null; if (it) it.go(); },
      signout: async () => { await D.signOut(); clearSession(); render(); },
      'dev-reset': async () => { await D.devReset(); await refresh(); toast('Data demo direset'); render(); },
      'auth-mode': () => { st.authMode = ['login','register','forgot'].includes(el.dataset.mode) ? el.dataset.mode : 'login'; st.toast = null; render(); }
    }[a];
    if (h) h();
  });

  document.addEventListener('change', ev => {
    if (ev.target.id === 'ri-filter' && I) { I.change(ev.target); render(); return; }
    const el = ev.target.closest('select[data-act]'); if (!el) return;
    if (el.dataset.act === 'switch-org') { st.orgId = el.value; try { localStorage.setItem('radar.org', st.orgId); } catch (e) { /* abaikan */ } act(async () => {}); }
    if (el.dataset.act === 'role-change') act(() => D.setMemberRole(st.orgId, el.dataset.user, el.value), 'Role diperbarui');
    if (el.dataset.act === 'dev-role') act(() => D.devSetRole(st.orgId, el.value));
  });

  document.addEventListener('submit', ev => {
    const f = ev.target.closest('[data-form]'); if (!f) return; ev.preventDefault();
    const v = id => (f.querySelector('#' + id) || {}).value || '';
    const k = f.dataset.form;
    if (k && k.startsWith('inv-') && I) { I.submit(f,{D,orgId:st.orgId,org:st.org,render,toast}); return; }
    if (k === 'nota-preview') {
      const num = id => Math.max(0, Number(v(id) || 0));
      const qty = Math.max(1, Math.floor(num('rn-qty')));
      const price = num('rn-price'), discount = num('rn-discount'), fee = num('rn-fee');
      const total = Math.max(0, qty * price - discount + fee);
      const paid = Math.min(total, num('rn-paid'));
      if (discount > qty * price) { toast('Diskon tidak boleh melebihi subtotal barang.', true); return; }
      st.notaPreview = { type: v('rn-type'), business: v('rn-business').trim(), customer: v('rn-customer').trim(), date: v('rn-date'), item: v('rn-item').trim(), qty, price, discount, fee, paid, payment: v('rn-payment'), notes: v('rn-notes').trim() };
      render();
      return;
    }
    if (['login','register','forgot'].includes(k)) {
      if (st.authBusy) return;
      const email = v('em').trim();
      if (!email) { st.toast = { msg: 'Masukkan alamat email terlebih dahulu.', err: true }; render(); return; }
      if (k !== 'forgot' && !v('pw')) { st.toast = { msg: 'Masukkan kata sandi.', err: true }; render(); return; }
      if (k === 'register' && v('pw').length < 8) { st.toast = { msg: 'Kata sandi minimal 8 karakter.', err: true }; render(); return; }
      st.authBusy = true; st.toast = null; render();
      (async () => {
        try {
          if (k === 'login') {
            const u = await D.signIn(email, v('pw'));
            st.user = u; st.authMode = 'login'; await refresh();
            if (st.orgLoadError) { render(); return; }
            go(location.hash.replace('#', '') || 'catalog');
          } else if (k === 'register') {
            const result = await D.signUp(email, v('pw'), v('full-name').trim());
            if (result && result.session && result.user) {
              st.user = result.user; await refresh();
              if (!st.orgLoadError) go('catalog'); else render();
            } else {
              st.authMode = 'login'; st.toast = { msg: 'Pendaftaran diterima. Periksa email untuk konfirmasi sebelum masuk.', err: false }; render();
            }
          } else {
            await D.resetPassword(email);
            st.authMode = 'login'; st.toast = { msg: 'Jika email terdaftar, tautan pemulihan akan dikirim. Periksa kotak masuk dan folder spam.', err: false }; render();
          }
        } catch (e) {
          st.toast = { msg: ERR[e.message] || e.message || 'Permintaan autentikasi gagal. Coba lagi.', err: true };
          render();
        } finally { st.authBusy = false; if (!st.user) render(); }
      })();
    }
    if (k === 'new-password') {
      if (v('pw').length < 8) { st.toast = { msg: 'Kata sandi minimal 8 karakter.', err: true }; render(); return; }
      (async () => {
        try { st.user = await D.updatePassword(v('pw')); st.recovery = false; st.toast = { msg: 'Kata sandi diperbarui.' }; await refresh(); go('catalog'); }
        catch (e) { st.toast = { msg: ERR[e.message] || e.message, err: true }; render(); }
      })();
    }
    if (k === 'add-member') act(() => D.addMember(st.orgId, v('am-e'), v('am-r')), 'Undangan ditambahkan');
    if (k === 'add-branch') act(() => D.addBranch(st.orgId, v('br')), 'Cabang ditambahkan');
    if (k === 'add-dept') act(() => D.addDepartment(st.orgId, v('dp')), 'Departemen ditambahkan');
    if (k === 'create-org') {
      if (st.creatingOrg) return;
      st.creatingOrg = true;
      const fromEmpty = !st.org, name = v('co-n'), segment = v('co-s');
      st.overlay = null;
      act(async () => {
        // Layar "belum punya organisasi": periksa ulang dulu agar tidak membuat duplikat.
        if (fromEmpty && (await D.listOrgs()).length) return;
        const id = await D.createOrg(name, segment); st.orgId = id;
        try { localStorage.setItem('radar.org', id); } catch (e) { /* abaikan */ }
        st.page = 'dashboard';
      }, 'Organisasi siap').finally(() => { st.creatingOrg = false; });
    }
  });

  document.addEventListener('input', ev => {
    if (ev.target.id !== 'ri-search' || !I) return;
    const pos = ev.target.selectionStart; I.change(ev.target); render();
    const el = $('#ri-search'); if (el) { el.focus(); el.setSelectionRange(pos, pos); }
  });

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && st.overlay) { st.overlay = null; render(); }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k' && st.user) { ev.preventDefault(); st.overlay = { type: 'search' }; render(); }
  });
  function syncRouteFromUrl() {
    const p = location.hash.replace('#', '');
    const valid = ['dashboard', 'nota', 'accounting', 'expense', 'pos', 'purchasing', 'inventory', 'tax', 'catalog', 'org', 'billing', 'account'];
    if (st.user && valid.includes(p) && p !== st.page) {
      st.page = p; st.overlay = null; mountedModule = ''; render(); window.scrollTo(0, 0);
    }
  }
  window.addEventListener('hashchange', syncRouteFromUrl);
  window.addEventListener('popstate', syncRouteFromUrl);

  (async function init() {
    const p = location.hash.replace('#', ''); if (['dashboard', 'nota', 'accounting', 'expense', 'pos', 'purchasing', 'inventory', 'tax', 'catalog', 'org', 'billing', 'account'].includes(p)) st.page = p;
    $('#root').innerHTML = '<div class="login"><div class="box"><div class="brand"><span class="logo"></span>RADAR BUSINESS ECOSYSTEM</div><p class="muted">Memuat portal…</p></div></div>';
    if (window.RadarBoot) D = await window.RadarBoot();
    if (!D) {
      // Produksi tidak punya mode demo: tampilkan penyebabnya, jangan lanjut.
      $('#root').innerHTML = `<div class="login"><div class="box"><section class="card stack"><h2>Tidak dapat terhubung ke server</h2><p class="muted">Periksa koneksi internet atau pemblokir iklan, lalu muat ulang.</p><p class="faint" style="font-size:.82rem">${esc(window.__bootError || 'Konfigurasi Supabase tidak tersedia.')}</p><button class="btn primary" data-act="reload">Muat ulang</button></section></div></div>`;
      return;
    }
    if (D.mode !== 'mock') E.setCatalogLoading();   // produksi: tidak ada katalog demo sebagai cadangan
    try { st.user = await D.getSession(); }
    catch (e) {
      $('#root').innerHTML = `<div class="login"><div class="box"><section class="card stack"><h2>Tidak dapat terhubung ke server</h2><p class="muted">Sesi Anda belum dapat diperiksa. Periksa koneksi lalu muat ulang.</p><p class="faint" style="font-size:.82rem">${esc(e && e.message || e)}</p><button class="btn primary" data-act="reload">Muat ulang</button></section></div></div>`;
      return;
    }
    if (D.onAuthChange) D.onAuthChange((event, userId) => {
      if (event === 'SIGNED_OUT' && st.user) { clearSession(); render(); }
      else if (event === 'PASSWORD_RECOVERY') { st.recovery = true; render(); }
      else if (event === 'SIGNED_IN' && st.user && userId && userId !== st.user.id) location.reload();
    });
    if (window.__authLinkError) st.toast = { msg: window.__authLinkError, err: true };
    if (st.user && window.__authRecovery) st.recovery = true;
    else if (st.user) await refresh();
    render();
  })();
  window.__radar = { st, E, get D() { return D; } }; // untuk pengujian
})();
