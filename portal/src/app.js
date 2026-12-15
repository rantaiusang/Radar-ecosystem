(function () {
  'use strict';
  const E = window.RadarEnt; let D = window.RadarData;
  const CONFIG = Object.assign({ notaUrl: '', orgHint: false }, window.RADAR_CONFIG || {});
  /** Tautan ke Radar Nota. Parameter organisasi hanya hint opsional (mati secara default), bukan autentikasi. */
  function notaHref() {
    if (!CONFIG.notaUrl) return '';
    if (!CONFIG.orgHint || !st.orgId) return CONFIG.notaUrl;
    try { const u = new URL(CONFIG.notaUrl); u.searchParams.set('radar_org', st.orgId); return u.toString(); } catch (e) { return CONFIG.notaUrl; }
  }
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = n => n === null ? 'Tanpa batas' : Number(n).toLocaleString('id-ID');
  const fmtMB = n => n === null ? 'Tanpa batas' : (n >= 1024 ? (n / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' GB' : n + ' MB');
  const fmtDate = d => d ? new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const initials = n => String(n || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  const ERR = {
    forbidden: 'Anda tidak memiliki izin untuk tindakan ini.', user_limit_reached: 'Batas pengguna paket tercapai. Upgrade paket atau tambah add-on.',
    branch_limit_reached: 'Batas cabang paket tercapai. Upgrade paket untuk menambah cabang.', last_owner: 'Organisasi harus memiliki minimal satu Owner aktif.',
    only_owner_can_change_owner: 'Hanya Owner yang dapat mengubah atau mengeluarkan Owner.', only_owner_can_grant_owner: 'Hanya Owner yang dapat mengangkat Owner.',
    invalid_email: 'Format email tidak valid.', invalid_name: 'Nama minimal 2 karakter.', invalid_segment: 'Segmen tidak dikenal.', already_member: 'Pengguna ini sudah menjadi anggota.',
    invalid_credentials: 'Email atau kata sandi salah.', email_not_confirmed: 'Email belum dikonfirmasi. Periksa kotak masuk Anda.',
    legacy_mode: 'Fondasi organisasi (schema eco) belum diaktifkan di Supabase. Fitur ini belum tersedia.', belum_diimplementasikan: 'Fitur ini belum tersedia pada mode Supabase.', dinonaktifkan_di_produksi: 'Perubahan paket hanya lewat pembayaran terverifikasi server; belum tersedia.',
    invalid_role: 'Role tidak dikenal.', member_not_found: 'Anggota tidak ditemukan.', organization_quota_reached: 'Batas jumlah organisasi per akun tercapai.'
  };

  const IC = {
    home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    org: 'M3 21V8l7-4v17M10 21V4l11 5v12M14 12h3M14 16h3M6 11v.01M6 15v.01', card: 'M3 6h18v12H3zM3 10h18M7 15h3',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', bell: 'M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 20a2 2 0 0 0 4 0',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
    nota: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', accounting: 'M4 19V9M10 19V5M16 19v-8M22 19H2',
    expense: 'M12 3v18M16 7h-5a3 3 0 0 0 0 6h2a3 3 0 0 1 0 6H8', pos: 'M5 4h14v6H5zM7 14h10l1 6H6z',
    inventory: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10', crm: 'M16 8a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM3 20c0-3 4-5 9-5s9 2 9 5',
    hr: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a7 7 0 0 1 14 0M17 5a3 3 0 0 1 0 6M22 20a6 6 0 0 0-4-5.6',
    tax: 'M5 20L19 4M7 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', sign: 'M3 21h18M5 17l9-9 3 3-9 9H5zM14 8l2-2 3 3-2 2',
    erp: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5'
  };
  const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[k] || IC.grid}"/></svg>`;

  const st = { user: null, orgs: [], orgId: null, org: null, ent: null, page: 'dashboard', orgTab: 'members', catFilter: 'all',
    overlay: null, toast: null, onbDismissed: false, authMode: 'login', authBusy: false, authMessage: '' };
  try { st.onbDismissed = localStorage.getItem('radar.onb.dismiss') === '1'; } catch (e) { /* abaikan */ }

  const can = p => !!st.org && E.can(st.org.role, p) && !(st.org.legacy_only && p !== 'org.read');
  const usedUsers = () => (st.org && Array.isArray(st.org.members)) ? st.org.members.length : 0;
  const isUmkm = () => !!(st.org && st.org.segment === 'umkm');

  function getAdapter() {
    D = window.RadarData || D;
    return D;
  }

  async function dbLogin({ email, password, name }) {
    const ad = getAdapter();
    if (!ad) throw new Error('Koneksi database belum tersedia.');
    const fn = ad.login || ad.signIn || ad.signInWithPassword;
    if (typeof fn !== 'function') throw new Error('belum_diimplementasikan');
    const res = await fn.call(ad, { email, password, name });
    return (res && res.user) || res || null;
  }

  async function dbRegister({ name, email, password }) {
    const ad = getAdapter();
    if (!ad) throw new Error('Koneksi database belum tersedia.');
    const fn = ad.register || ad.signUp;
    if (typeof fn !== 'function') throw new Error('belum_diimplementasikan');
    const res = await fn.call(ad, { name, email, password });
    return (res && res.user) || res || null;
  }

  async function dbResetPassword({ email }) {
    const ad = getAdapter();
    if (!ad) throw new Error('Koneksi database belum tersedia.');
    const fn = ad.resetPassword || ad.sendPasswordReset;
    if (typeof fn !== 'function') throw new Error('belum_diimplementasikan');
    return await fn.call(ad, { email });
  }

  async function syncSession() {
    const ad = getAdapter();
    if (!ad) return;
    if (typeof ad.getSession === 'function') {
      const s = await ad.getSession();
      st.user = (s && s.user) || null;
    } else if (typeof ad.getUser === 'function') {
      st.user = await ad.getUser();
    }
    if (st.user) await refresh();
  }

  /* ---------- data ---------- */
  async function refresh() {
    const ad = getAdapter();
    if (!ad || typeof ad.listOrgs !== 'function') { st.orgs = []; st.org = null; st.ent = null; st.orgId = null; return; }
    st.orgs = await ad.listOrgs();
    if (!st.orgs.length) { st.org = null; st.ent = null; st.orgId = null; return; }
    let saved = null; try { saved = localStorage.getItem('radar.org'); } catch (e) { /* abaikan */ }
    if (!st.orgs.some(o => o.id === st.orgId)) st.orgId = st.orgs.some(o => o.id === saved) ? saved : st.orgs[0].id;
    st.org = await ad.getOrg(st.orgId);
    st.ent = E && st.org ? E.resolve(st.org.sub, st.org.addons) : null;
  }
  async function act(fn, okMsg) {
    try { await fn(); await refresh(); if (okMsg) toast(okMsg); } catch (e) { toast(ERR[e.message] || ('Gagal: ' + e.message), true); await refresh().catch(() => 0); }
    render();
  }
  let toastTimer;
  function toast(msg, err) { st.toast = { msg, err }; clearTimeout(toastTimer); toastTimer = setTimeout(() => { st.toast = null; render(); }, 4200); }

  /* ---------- notifikasi (dihitung dari data nyata di state) ---------- */
  function premiumLine() {
    const v = st.org && st.org.legacy_premium;
    if (v === undefined) return '';
    return v === true ? 'Premium Radar Nota: aktif' : v === false ? 'Premium Radar Nota: tidak aktif' : 'Status Premium Radar Nota belum dapat dibaca';
  }
  function notifications() {
    if (!st.org || !st.ent || !st.org.sub) return [];
    const n = [], o = st.org, ent = st.ent, left = E.daysLeft(o.sub);
    if (ent.downgraded) n.push({ lvl: 'bad', t: 'Langganan tidak aktif', d: `Hak akses diturunkan ke paket Free karena langganan ${E.getPlan(o.sub.plan_key).name} berstatus ${o.sub.status} atau sudah berakhir.` });
    else if (o.sub.status === 'past_due') n.push({ lvl: 'warn', t: 'Pembayaran tertunda', d: `Masa tenggang ${E.GRACE_DAYS} hari berjalan. Selesaikan pembayaran agar paket tidak turun ke Free.` });
    else if (left !== null && left <= 14 && left >= 0) n.push({ lvl: 'warn', t: o.sub.status === 'trialing' ? 'Masa uji coba segera berakhir' : 'Langganan segera berakhir', d: `Berakhir ${left === 0 ? 'hari ini' : 'dalam ' + left + ' hari'} (${fmtDate(o.sub.current_period_end)}).` });
    const lim = ent.limits.users;
    if (lim !== null && usedUsers() / lim >= .8) n.push({ lvl: 'warn', t: usedUsers() >= lim ? 'Batas pengguna tercapai' : 'Batas pengguna hampir tercapai', d: `${usedUsers()} dari ${lim} pengguna terpakai.` });
    const inv = (o.members || []).filter(m => m.status === 'invited').length;
    if (inv) n.push({ lvl: 'info', t: `${inv} undangan belum diterima`, d: 'Anggota akan aktif setelah menerima undangan.' });
    return n;
  }

  /* ---------- tampilan ---------- */
  const NAV = () => [
    ['dashboard', 'Beranda', 'home'], ['catalog', 'Produk', 'grid'],
    ['org', st.org && isUmkm() ? 'Tim' : 'Organisasi', 'org'], ['billing', 'Langganan', 'card'], ['account', 'Akun', 'user']
  ];

  function render() {
    const root = $('#root');
    if (!root) return;
    if (!st.user) { root.innerHTML = loginView() + (st.toast ? `<div class="toast ${st.toast.err ? 'err' : ''}" role="alert" style="bottom:24px">${esc(st.toast.msg)}</div>` : ''); return bindAfter(); }
    if (!st.org) { root.innerHTML = shell(emptyOrgView()); return bindAfter(); }
    const pages = { dashboard: dashboardView, catalog: catalogView, org: orgView, billing: billingView, account: settingsView };
    root.innerHTML = shell((pages[st.page] || dashboardView)()) + overlayView() + (st.toast ? `<div class="toast ${st.toast.err ? 'err' : ''}" role="status">${esc(st.toast.msg)}</div>` : '');
    bindAfter();
  }

  function shell(content) {
    const nav = NAV(), n = st.org ? notifications().length : 0;
    const side = nav.map(([k, l, i]) => `<button class="nav" data-act="nav" data-page="${k}" ${st.page === k ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`).join('');
    const bot = nav.map(([k, l, i]) => `<button data-act="nav" data-page="${k}" ${st.page === k ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`).join('');
    const orgSel = st.orgs.length ? `<label class="sr" for="orgsel">Organisasi aktif</label><select id="orgsel" class="orgsel" data-act="switch-org">${st.orgs.map(o => `<option value="${esc(o.id)}" ${o.id === st.orgId ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>` : '';
    return `<div class="app">
      <aside class="side"><div class="brand"><span class="logo"></span>RADAR</div>${side}<div class="grow"></div>
        <div class="me"><div class="row"><span class="avatar">${esc(initials(st.user.name))}</span><div style="min-width:0"><div style="font-weight:600">${esc(st.user.name)}</div><div class="muted" style="font-size:.8rem;overflow:hidden;text-overflow:ellipsis">${esc(st.user.email)}</div></div></div></div></aside>
      <div><div class="main">
        <header class="top"><div class="brand" style="display:${'flex'}"><span class="logo"></span><span class="hide-d">RADAR</span></div><div class="spacer"></div>
          ${orgSel}
          <button class="iconbtn" data-act="open-search" aria-label="Cari (Ctrl+K)">${icon('search')}</button>
          <button class="iconbtn" data-act="open-notif" aria-label="Notifikasi${n ? ', ' + n + ' baru' : ''}">${icon('bell')}${n ? '<span class="dot"></span>' : ''}</button>
        </header>
        <main id="page" tabindex="-1">${content}</main></div></div>
      <nav class="bottom" aria-label="Navigasi utama">${bot}</nav></div>`;
  }

  function loginView() {
    const ad = getAdapter();
    const live = !!(ad && ad.mode === 'supabase');
    const mode = st.authMode || 'login';
    const title = mode === 'register' ? 'Buat akun dari database' : mode === 'reset' ? 'Atur ulang kata sandi' : 'Masuk ke akun Anda';
    const submit = mode === 'register' ? 'Daftar akun' : mode === 'reset' ? 'Kirim tautan reset' : (live ? 'Masuk' : 'Masuk ke mode demo');
    const authTabs = `<div class="row wrap" style="gap:8px"><button type="button" class="btn ${mode === 'login' ? 'primary' : ''}" data-act="auth-mode" data-mode="login">Masuk</button><button type="button" class="btn ${mode === 'register' ? 'primary' : ''}" data-act="auth-mode" data-mode="register">Daftar</button></div>`;
    return `<div class="login"><div class="box">
      <div class="brand" style="margin-bottom:26px"><span class="logo"></span>RADAR BUSINESS ECOSYSTEM</div>
      <h1 style="font-size:2rem">One Ecosystem.<br><span class="gradtext">Every Business Operation.</span></h1>
      <p class="hero-sub">Satu akun untuk Nota, Accounting, POS, Inventory, CRM, HR, Tax, dan ERP, dari UMKM sampai korporasi.</p>
      <form class="card stack" data-form="auth" novalidate>
        <h2>${title}</h2>
        ${authTabs}
        ${mode === 'register' ? `<div class="field"><label for="auth-name">Nama lengkap</label><input id="auth-name" class="input" type="text" autocomplete="name" minlength="2" maxlength="120" placeholder="Nama Anda" required></div>` : ''}
        <div class="field"><label for="em">Email</label><input id="em" class="input" type="email" inputmode="email" autocomplete="email" value="${!live && mode === 'login' ? 'andi@contoh.id' : ''}" placeholder="nama@email.com" required></div>
        ${mode !== 'reset' ? `<div class="field"><label for="pw">Kata sandi</label><input id="pw" class="input" type="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" minlength="6" placeholder="Minimal 6 karakter" required></div>` : ''}
        ${mode === 'register' ? `<div class="field"><label for="pw2">Ulangi kata sandi</label><input id="pw2" class="input" type="password" autocomplete="new-password" minlength="6" placeholder="Ulangi kata sandi" required></div>` : ''}
        <div id="auth-inline-message" class="notice warn" role="alert" aria-live="assertive" style="display:none"></div>
        <button class="btn primary block" type="submit" ${st.authBusy ? 'disabled' : ''}>${st.authBusy ? 'Memproses…' : submit}</button>
        ${mode === 'login' ? `<button type="button" class="btn ghost block" data-act="auth-mode" data-mode="reset">Lupa kata sandi?</button>` : `<button type="button" class="btn ghost
