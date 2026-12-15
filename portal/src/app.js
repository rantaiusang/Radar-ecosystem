(function () {
  'use strict';
  const E = window.RadarEnt; let D = window.RadarData;
  const CONFIG = Object.assign({}, window.RADAR_CONFIG || {});
  const N = window.RadarNota;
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
    overlay: null, toast: null, onbDismissed: false, authMode: 'login', authBusy: false, authDraft: { name: '', email: '' } };
  try { st.onbDismissed = localStorage.getItem('radar.onb.dismiss') === '1'; } catch (e) { /* abaikan */ }

  const can = p => !!st.org && E.can(st.org.role, p) && !(st.org.legacy_only && p !== 'org.read');
  const usedUsers = () => (st.org && Array.isArray(st.org.members)) ? st.org.members.length : 0;
  const isUmkm = () => !!(st.org && st.org.segment === 'umkm');

  /* ---------- data ---------- */
  async function refresh() {
    st.orgs = await D.listOrgs();
    if (!st.orgs.length) { st.org = null; st.ent = null; st.orgId = null; return; }
    let saved = null; try { saved = localStorage.getItem('radar.org'); } catch (e) { /* abaikan */ }
    if (!st.orgs.some(o => o.id === st.orgId)) st.orgId = st.orgs.some(o => o.id === saved) ? saved : st.orgs[0].id;
    st.org = await D.getOrg(st.orgId);
    st.ent = E.resolve(st.org.sub, st.org.addons);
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
    const n = [], o = st.org, ent = st.ent, left = E.daysLeft(o.sub);
    if (ent.downgraded) n.push({ lvl: 'bad', t: 'Langganan tidak aktif', d: `Hak akses diturunkan ke paket Free karena langganan ${E.getPlan(o.sub.plan_key).name} berstatus ${o.sub.status} atau sudah berakhir.` });
    else if (o.sub.status === 'past_due') n.push({ lvl: 'warn', t: 'Pembayaran tertunda', d: `Masa tenggang ${E.GRACE_DAYS} hari berjalan. Selesaikan pembayaran agar paket tidak turun ke Free.` });
    else if (left !== null && left <= 14 && left >= 0) n.push({ lvl: 'warn', t: o.sub.status === 'trialing' ? 'Masa uji coba segera berakhir' : 'Langganan segera berakhir', d: `Berakhir ${left === 0 ? 'hari ini' : 'dalam ' + left + ' hari'} (${fmtDate(o.sub.current_period_end)}).` });
    const lim = ent.limits.users;
    if (lim !== null && usedUsers() / lim >= .8) n.push({ lvl: 'warn', t: usedUsers() >= lim ? 'Batas pengguna tercapai' : 'Batas pengguna hampir tercapai', d: `${usedUsers()} dari ${lim} pengguna terpakai.` });
    const inv = o.members.filter(m => m.status === 'invited').length;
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
    if (!st.user) { root.innerHTML = loginView() + (st.toast ? `<div class="toast ${st.toast.err ? 'err' : ''}" role="alert" style="bottom:24px">${esc(st.toast.msg)}</div>` : ''); return bindAfter(); }
    if (!st.org) { root.innerHTML = shell(emptyOrgView()); return bindAfter(); }
    const pages = { dashboard: dashboardView, catalog: catalogView, org: orgView, billing: billingView, account: settingsView, nota: notaView };
    let pageHtml;
    try { pageHtml = (pages[st.page] || dashboardView)(); }
    catch (e) { console.error('Halaman gagal ditampilkan', e); pageHtml = `<div class="notice warn" role="alert"><b>Halaman ini gagal ditampilkan.</b> ${esc((e && e.message) || e)}<br><span class="faint" style="font-size:.8rem">Bagian lain portal tetap dapat dipakai. Pilih menu lain atau muat ulang halaman.</span></div>`; }
    root.innerHTML = shell(pageHtml) + overlayView() + (st.toast ? `<div class="toast ${st.toast.err ? 'err' : ''}" role="status">${esc(st.toast.msg)}</div>` : '');
    bindAfter();
  }

  function shell(content) {
    const nav = NAV(), n = st.org ? notifications().length : 0;
    const cur = k => st.page === k || (k === 'catalog' && st.page === 'nota');
    const side = nav.map(([k, l, i]) => `<button class="nav" data-act="nav" data-page="${k}" ${cur(k) ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`).join('');
    const bot = nav.map(([k, l, i]) => `<button data-act="nav" data-page="${k}" ${cur(k) ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`).join('');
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
    if (!D) return bootErrorView();
    const live = D.mode === 'supabase';
    const mode = st.authMode || 'login';
    const canAuth = live && typeof D.signUp === 'function' && typeof D.resetPassword === 'function';
    const title = mode === 'register' ? 'Buat akun baru' : mode === 'reset' ? 'Atur ulang kata sandi' : 'Masuk ke akun Anda';
    const submit = mode === 'register' ? 'Daftar akun' : mode === 'reset' ? 'Kirim tautan reset' : (live ? 'Masuk' : 'Masuk ke mode demo');
    const tabs = canAuth ? `<div class="row wrap" style="gap:8px"><button type="button" class="btn ${mode === 'login' ? 'primary' : ''}" data-act="auth-mode" data-mode="login">Masuk</button><button type="button" class="btn ${mode === 'register' ? 'primary' : ''}" data-act="auth-mode" data-mode="register">Daftar</button></div>` : '';
    return `<div class="login"><div class="box">
      <div class="brand" style="margin-bottom:26px"><span class="logo"></span>RADAR BUSINESS ECOSYSTEM</div>
      <h1 style="font-size:2rem">One Ecosystem.<br><span class="gradtext">Every Business Operation.</span></h1>
      <p class="hero-sub">Satu akun untuk Nota, Accounting, POS, Inventory, CRM, HR, Tax, dan ERP, dari UMKM sampai korporasi.</p>
      <form class="card stack" data-form="auth" novalidate>
        <h2>${title}</h2>${tabs}
        ${mode === 'register' ? `<div class="field"><label for="auth-name">Nama lengkap</label><input id="auth-name" class="input" type="text" autocomplete="name" maxlength="120" placeholder="Nama Anda" value="${esc(st.authDraft.name)}" required></div>` : ''}
        <div class="field"><label for="em">Email</label><input id="em" class="input" type="email" inputmode="email" autocomplete="email" value="${esc(st.authDraft.email || (!live && mode === 'login' ? 'andi@contoh.id' : ''))}" placeholder="nama@email.com" required></div>
        ${live && mode !== 'reset' ? `<div class="field"><label for="pw">Kata sandi</label><input id="pw" class="input" type="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" placeholder="Minimal 6 karakter" required></div>` : ''}
        ${live && mode === 'register' ? '<div class="field"><label for="pw2">Ulangi kata sandi</label><input id="pw2" class="input" type="password" autocomplete="new-password" required></div>' : ''}
        <div id="auth-inline" class="notice warn" role="alert" style="display:none"></div>
        <button class="btn primary block" type="submit" ${st.authBusy ? 'disabled' : ''}>${st.authBusy ? 'Memproses…' : submit}</button>
        ${canAuth && mode === 'login' ? '<button type="button" class="btn ghost block" data-act="auth-mode" data-mode="reset">Lupa kata sandi?</button>' : ''}
        ${canAuth && mode !== 'login' ? '<button type="button" class="btn ghost block" data-act="auth-mode" data-mode="login">Kembali ke halaman masuk</button>' : ''}
        ${live ? '<div class="notice info">Gunakan akun Radar Nota yang sama (Supabase Auth yang sama). Sesi portal terpisah dari sesi Radar Nota; Anda mungkin perlu masuk di masing-masing aplikasi.</div>' : '<div class="notice info">Mode demo: data contoh yang tersimpan di browser ini. Tidak terhubung ke Supabase, Radar Nota, maupun pembayaran.</div>'}
      </form>
      <div class="chips"><span class="badge">UMKM</span><span class="badge">Business</span><span class="badge">Corporate</span></div>
    </div></div>`;
  }

  /** Layar galat: halaman tidak pernah kosong walau Supabase gagal dimuat. */
  function bootErrorView() {
    return `<div class="login"><div class="box">
      <div class="brand" style="margin-bottom:26px"><span class="logo"></span>RADAR BUSINESS ECOSYSTEM</div>
      <div class="card stack"><h2>Portal belum dapat terhubung</h2>
        <div class="notice warn" role="alert">${esc(window.__bootError || 'Koneksi ke database gagal.')}</div>
        <p class="muted" style="font-size:.9rem">Periksa koneksi internet, lalu muat ulang halaman. Jika masih gagal, periksa konfigurasi Supabase di <code>portal/src/config.js</code> dan pastikan <code>portal/dist</code> dibangun ulang.</p>
        <button class="btn primary block" type="button" onclick="location.reload()">Muat ulang</button></div>
    </div></div>`;
  }

  function emptyOrgView() {
    return `<div class="page-head"><div><h1>Selamat datang</h1><p>Buat organisasi pertama Anda untuk mulai memakai produk RADAR.</p></div></div>${createOrgForm()}`;
  }

  function productTile(p, opts) {
    const s = E.productState(st.ent, p.key), inWl = st.org.waitlist.includes(p.key), need = E.minPlanFor({ product: p.key });
    const status = p.status === 'live' ? '<span class="badge live">Aktif</span>' : p.status === 'beta' ? '<span class="badge vio">Beta</span>' : '<span class="badge">Direncanakan · Tahap ' + p.stage + '</span>';
    const access = s === 'locked' ? `<span class="badge warn">Perlu paket ${esc(E.getPlan(need).name)}</span>` : '<span class="badge plan">Termasuk paket Anda</span>';
    let cta;
    if (s === 'available') cta = p.key === 'nota' && N ? `<span class="row wrap" style="gap:8px"><button class="btn primary sm" data-act="nav" data-page="nota">Buka ${esc(p.name)}</button><button class="btn ghost sm" data-act="open-product" data-key="nota">Detail</button></span>` : `<button class="btn primary sm" data-act="open-product" data-key="${p.key}">Detail</button>`;
    else if (s === 'planned') cta = `<button class="btn sm" data-act="waitlist" data-key="${p.key}" aria-pressed="${inWl}">${inWl ? 'Terdaftar ✓' : 'Beri tahu saya'}</button>`;
    else cta = `<button class="btn sm" data-act="nav" data-page="billing">Lihat paket</button>`;
    return `<article class="card ptile"><div class="row between"><span class="picon">${icon(p.key)}</span>${status}</div>
      <div><h3>${esc(p.name)}</h3><p class="muted" style="font-size:.9rem;margin-top:4px">${esc(p.tagline)}</p></div>
      <div class="tag row wrap between" style="gap:8px">${opts && opts.hideAccess ? '' : access}${cta}</div></article>`;
  }

  function dashboardView() {
    const o = st.org, ent = st.ent, plan = E.getPlan(ent.plan_key), left = E.daysLeft(o.sub);
    const mine = E.PRODUCTS.filter(p => E.productState(ent, p.key) !== 'locked');
    const avail = mine.filter(p => p.status !== 'planned').length;
    const meters = [['Pengguna', usedUsers(), ent.limits.users, fmtN],
      ['Transaksi bulan ini', o.usage.tx, ent.limits.tx_per_month, fmtN], ['Penyimpanan', o.usage.storage_mb, ent.limits.storage_mb, fmtMB]];
    if (E.hasFeature(ent, 'multi_branch')) meters.push(['Cabang', Math.max(o.branches.length, 0), ent.limits.branches, fmtN]);
    const meterHtml = meters.map(([l, u, lim, f]) => { const pct = lim === null ? 8 : Math.min(100, Math.round(u / lim * 100));
      return `<div><div class="row between"><span>${l}</span><span class="muted mono">${f(u)} / ${lim === null ? '∞' : f(lim)}</span></div><div class="meter ${pct >= 85 ? 'hot' : ''}" role="img" aria-label="${l} ${pct}%"><i style="width:${pct}%"></i></div></div>`; }).join('');
    const onb = [['Buat organisasi', true], ['Undang anggota tim', o.members.length > 1], ['Pilih produk yang Anda minati', o.waitlist.length > 0]];
    const onbHtml = !st.onbDismissed && onb.some(x => !x[1]) ? `<section class="card glow"><div class="row between"><h2>Mulai dengan 3 langkah</h2><button class="btn ghost sm" data-act="dismiss-onb">Sembunyikan</button></div><div class="stack" style="margin-top:12px">${onb.map(([t, d]) => `<div class="check ${d ? 'done' : ''}"><i>${d ? '✓' : ''}</i><span>${t}</span></div>`).join('')}</div>
      <div class="row wrap" style="margin-top:14px"><button class="btn sm" data-act="nav" data-page="org">${isUmkm() ? 'Kelola tim' : 'Kelola organisasi'}</button><button class="btn sm" data-act="nav" data-page="catalog">Lihat produk</button></div></section>` : '';
    const audit = (E.hasFeature(ent, 'audit_log') && can('audit.read')) ? `<section class="card"><h2>Aktivitas terbaru</h2>${o.audit.length ? `<div class="stack" style="margin-top:10px">${o.audit.slice(0, 5).map(a => `<div class="row between" style="font-size:.88rem"><span>${esc(a.actor)} · <span class="mono">${esc(a.action)}</span></span><span class="faint">${fmtDate(a.at)}</span></div>`).join('')}</div>` : '<p class="muted" style="margin-top:8px">Belum ada aktivitas tercatat. Tambah anggota atau ubah role untuk melihatnya di sini.</p>'}</section>` : '';
    return `<div class="page-head"><div><h1>Halo, ${esc(st.user.name.split(' ')[0])}</h1><p>${esc(o.name)} <span class="badge vio">${E.SEGMENTS[o.segment]}</span> <span class="badge">Anda: ${esc(E.getRole(o.role).name)}</span></p></div></div>
    <div class="stack" style="gap:14px">
    ${ent.downgraded ? `<div class="notice warn">Langganan ${esc(E.getPlan(o.sub.plan_key).name)} tidak aktif. Hak akses saat ini mengikuti paket Free. <a href="#billing">Lihat langganan</a></div>` : ''}
    ${onbHtml}
    <div class="grid g4">
      <div class="card kpi"><div class="label">Paket</div><div class="value gradtext">${esc(plan.name)}</div><div class="sub">${premiumLine() ? esc(premiumLine()) : o.sub.status === 'trialing' ? 'Masa uji coba' : ent.downgraded ? 'Turun ke Free' : 'Status: ' + esc(o.sub.status)}</div></div>
      <div class="card kpi"><div class="label">Masa aktif</div><div class="value">${left === null ? '∞' : Math.max(left, 0) + ' hari'}</div><div class="sub">${o.sub.current_period_end ? 'sampai ' + fmtDate(o.sub.current_period_end) : 'Tanpa tanggal berakhir'}</div></div>
      <div class="card kpi"><div class="label">Produk siap pakai</div><div class="value">${avail}<span class="muted" style="font-size:1rem"> / ${E.PRODUCTS.length}</span></div><div class="sub">${mine.length - avail} dalam paket Anda sedang dikembangkan</div></div>
      <div class="card kpi"><div class="label">Anggota</div><div class="value">${usedUsers()}</div><div class="sub">batas ${fmtN(ent.limits.users)}</div></div>
    </div>
    <section><div class="row between" style="margin-bottom:10px"><h2>Produk dalam paket Anda</h2><button class="btn ghost sm" data-act="nav" data-page="catalog">Semua produk</button></div>
      <div class="grid g3">${mine.map(p => productTile(p, { hideAccess: true })).join('')}</div></section>
    <div class="grid g2"><section class="card"><h2 style="margin-bottom:12px">Penggunaan</h2><div class="stack" style="gap:16px">${meterHtml}</div><p class="faint" style="font-size:.78rem;margin-top:12px">Angka transaksi dan penyimpanan adalah data contoh.</p></section>${audit}</div>
    </div>`;
  }

  function catalogView() {
    const f = st.catFilter;
    const list = E.PRODUCTS.filter(p => { const s = E.productState(st.ent, p.key); return f === 'all' || (f === 'mine' ? s !== 'locked' : s === 'locked'); });
    const tabs = [['all', 'Semua'], ['mine', 'Di paket Anda'], ['locked', 'Perlu upgrade']].map(([k, l]) => `<button role="tab" aria-selected="${f === k}" data-act="cat-filter" data-f="${k}">${l}</button>`).join('');
    return `<div class="page-head"><div><h1>Katalog produk</h1><p>Satu akun, banyak produk. Hanya Radar Nota yang berstatus aktif saat ini; lainnya masih dalam rencana pengembangan.</p></div></div>
    <div class="tabs" role="tablist">${tabs}</div>
    ${list.length ? `<div class="grid g3">${list.map(p => productTile(p)).join('')}</div>` : `<div class="empty"><div class="picon">${icon('grid')}</div><h3>Tidak ada produk</h3><p>Ganti filter untuk melihat produk lain.</p></div>`}`;
  }

  /* ---------- Radar Nota (modul internal) ---------- */
  function notaCloudFor() {
    const key = [st.orgId, st.user && st.user.id, D && D.mode].join('|');
    if (st.notaCloudKey === key) return st.notaCloud;
    st.notaCloudKey = key; st.notaCloud = null;
    if (!N || !D || !st.user) return null;
    if (D.mode === 'supabase' && typeof D.getClient === 'function') st.notaCloud = N.SupabaseCloud(D.getClient(), st.user.id, CONFIG.nota || {}, st.orgId);
    else if (D.mode !== 'supabase') st.notaCloud = N.DemoCloud(st.orgId);
    return st.notaCloud;
  }
  function notaView() {
    if (!N) return `<div class="notice warn">Modul Radar Nota gagal dimuat. Bangun ulang portal (node portal/build.js).</div>`;
    const lp = st.org.legacy_premium;
    return N.view({ orgId: st.orgId, orgName: st.org.name, mode: D.mode, userId: st.user.id, premium: D.mode === 'supabase' ? (lp === true || lp === false ? lp : null) : true,
      premiumInfo: st.org.legacy_premium_info || null, cloud: notaCloudFor(), rerender: render, toast });
  }

  function productSheet(key) {
    const p = E.getProduct(key), s = E.productState(st.ent, key), need = E.minPlanFor({ product: key });
    let body;
    if (p.key === 'nota') body = `<p class="muted">Radar Nota sudah menjadi modul di dalam portal ini: nota, invoice, kuitansi, dan tanda terima, dengan identitas usaha, pelanggan, barang, cetak/PDF, dan WhatsApp.</p>
      <button class="btn primary block" style="margin-top:14px" data-act="nav" data-page="nota">Buka Radar Nota</button>
      <div class="notice" style="margin-top:10px">Membuat dan mencetak dokumen gratis. Penyimpanan cloud, riwayat, dan laporan untuk Premium (Rp20.000/bulan).${premiumLine() ? ' ' + esc(premiumLine()) + '.' : ''}</div>`;
    else body = `<p class="muted">${esc(p.tagline)}. Produk ini masih direncanakan (Tahap ${p.stage}) dan belum dapat dipakai.</p>`;
    return `<div class="row"><span class="picon">${icon(key)}</span><div><h2>${esc(p.name)}</h2><span class="badge ${p.status === 'live' ? 'live' : ''}">${p.status === 'live' ? 'Aktif' : 'Direncanakan'}</span></div><button class="btn ghost sm x" data-act="close" aria-label="Tutup">✕</button></div>
      <div style="margin-top:16px">${body}</div>
      <p class="muted" style="margin-top:14px;font-size:.88rem">Paket minimum: <strong>${esc(E.getPlan(need).name)}</strong>. ${s === 'locked' ? 'Organisasi ini belum memilikinya.' : 'Termasuk dalam paket organisasi ini.'}</p>`;
  }

  function orgView() {
    const o = st.org, ent = st.ent;
    const tabs = [['members', isUmkm() ? 'Anggota tim' : 'Anggota']];
    if (!isUmkm()) tabs.push(['roles', 'Role dan akses'], ['structure', 'Cabang dan departemen']);
    if (!tabs.some(t => t[0] === st.orgTab)) st.orgTab = 'members';
    const tabHtml = tabs.length > 1 ? `<div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${st.orgTab === k}" data-act="org-tab" data-tab="${k}">${l}</button>`).join('')}</div>` : '';
    const body = st.orgTab === 'roles' ? rolesTab() : st.orgTab === 'structure' ? structureTab() : membersTab();
    return `<div class="page-head"><div><h1>${isUmkm() ? 'Tim' : 'Organisasi'}</h1><p>${esc(o.name)} · ${E.SEGMENTS[o.segment]} · ${usedUsers()} anggota</p></div></div>${o.legacy_only ? '<div class="notice warn" style="margin-bottom:14px">Fondasi organisasi (schema eco) belum diaktifkan di Supabase. Anggota tim, cabang, dan role belum tersedia; saat ini hanya akun Anda yang tampil.</div>' : ''}${tabHtml}${body}`;
  }

  function membersTab() {
    const o = st.org, ent = st.ent, lim = ent.limits.users, manage = can('members.manage'), rolesOk = can('roles.manage');
    const isOwner = o.role === 'owner';
    const roleOpts = sel => E.ROLES.filter(r => r.key !== 'owner' || isOwner || sel === 'owner').map(r => `<option value="${r.key}" ${r.key === sel ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    const full = lim !== null && usedUsers() >= lim;
    const form = manage ? `<form class="card" data-form="add-member" novalidate><h3 style="margin-bottom:10px">Tambah anggota</h3>
      <div class="form-row cols"><div class="field"><label for="am-e">Email</label><input id="am-e" class="input" type="email" inputmode="email" placeholder="nama@perusahaan.id" ${full ? 'disabled' : ''} required></div>
      <div class="field"><label for="am-r">Role</label><select id="am-r" class="select" ${full ? 'disabled' : ''}>${roleOpts('employee')}</select></div>
      <button class="btn primary" type="submit" ${full ? 'disabled' : ''}>Undang</button></div>
      ${full ? `<div class="notice warn" style="margin-top:10px">Batas ${lim} pengguna paket ${esc(E.getPlan(ent.plan_key).name)} tercapai. <a href="#billing">Upgrade paket</a></div>` : `<p class="faint" style="font-size:.8rem;margin-top:8px">${usedUsers()} dari ${fmtN(lim)} pengguna terpakai.</p>`}</form>`
      : `<div class="notice">Role Anda (${esc(E.getRole(o.role).name)}) tidak dapat mengelola anggota. Hubungi Owner atau Organization Admin.</div>`;
    const rows = o.members.map(m => {
      const self = m.user_id === 'u_me';
      const roleCell = rolesOk && (m.role_key !== 'owner' || isOwner) ? `<select class="select" style="min-height:38px" data-act="role-change" data-user="${esc(m.user_id)}" aria-label="Role ${esc(m.name)}">${roleOpts(m.role_key)}</select>` : `<span class="badge vio">${esc(E.getRole(m.role_key).name)}</span>`;
      const rm = manage && !self && (m.role_key !== 'owner' || isOwner) ? `<button class="btn danger sm" data-act="ask-remove" data-user="${esc(m.user_id)}" data-name="${esc(m.name)}">Keluarkan</button>` : '';
      return `<tr><td class="who"><div class="row"><span class="avatar">${esc(initials(m.name))}</span><div style="min-width:0"><div style="font-weight:600">${esc(m.name)}${self ? ' <span class="faint">(Anda)</span>' : ''}</div><div class="muted" style="font-size:.82rem;overflow-wrap:anywhere">${esc(m.email)}</div></div></div></td>
        <td data-label="Role">${roleCell}</td><td data-label="Status"><span class="badge ${m.status === 'active' ? 'live' : 'warn'}">${m.status === 'active' ? 'Aktif' : 'Diundang'}</span></td><td class="actions">${rm}</td></tr>`;
    }).join('');
    return `<div class="stack" style="gap:14px">${form}<div class="card"><table class="t"><thead><tr><th>Anggota</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  function rolesTab() {
    const head = E.ROLES.map(r => `<th title="${esc(r.desc)}">${esc(r.name)}</th>`).join('');
    const body = E.PERMISSIONS.map(p => `<tr><td>${esc(p.description)}<div class="faint mono" style="font-size:.72rem">${p.key}</div></td>${E.ROLES.map(r => `<td class="${r.perms.includes(p.key) ? 'y' : 'n'}" aria-label="${r.perms.includes(p.key) ? 'ya' : 'tidak'}">${r.perms.includes(p.key) ? '●' : '–'}</td>`).join('')}</tr>`).join('');
    return `<div class="stack" style="gap:12px"><div class="notice info">Matriks ini adalah role dasar. Permission yang dapat dikonfigurasi per organisasi disiapkan pada tahap berikutnya; saat ini role bersifat tetap dan dicek di server melalui RLS.</div><div class="card matrix"><table><thead><tr><th>Permission</th>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`;
  }

  function structureTab() {
    const o = st.org, ent = st.ent, multi = E.hasFeature(ent, 'multi_branch'), manage = can('org.manage');
    const lim = ent.limits.branches, full = lim !== null && o.branches.length >= lim;
    const list = (arr, kind) => arr.length ? `<div class="stack" style="margin-top:10px">${arr.map(x => `<div class="row between"><span>${esc(x.name)}</span>${manage ? `<button class="btn ghost danger sm" data-act="rm-struct" data-kind="${kind}" data-id="${esc(x.id)}" aria-label="Hapus ${esc(x.name)}">Hapus</button>` : ''}</div>`).join('')}</div>` : '';
    const branchCard = !multi ? `<div class="empty"><div class="picon">${icon('org')}</div><h3>Multi-cabang belum tersedia di paket ${esc(E.getPlan(ent.plan_key).name)}</h3><p>Fitur ini tersedia mulai paket ${esc(E.getPlan(E.minPlanFor({ feature: 'multi_branch' })).name)}.</p><p style="margin-top:12px"><button class="btn sm" data-act="nav" data-page="billing">Lihat paket</button></p></div>`
      : `<div class="card"><div class="row between"><h3>Cabang</h3><span class="mono muted">${o.branches.length} / ${lim === null ? '∞' : lim}</span></div>${list(o.branches, 'branch') || '<p class="muted" style="margin-top:8px">Belum ada cabang.</p>'}
        ${manage ? `<form data-form="add-branch" class="row" style="margin-top:12px" novalidate><div class="field" style="flex:1"><label class="sr" for="br">Nama cabang</label><input id="br" class="input" placeholder="Nama cabang" ${full ? 'disabled' : ''}></div><button class="btn primary" ${full ? 'disabled' : ''}>Tambah</button></form>${full ? `<p class="faint" style="font-size:.8rem;margin-top:8px">Batas cabang tercapai.</p>` : ''}` : ''}</div>`;
    const deptCard = `<div class="card"><h3>Departemen</h3>${list(o.departments, 'department') || '<p class="muted" style="margin-top:8px">Belum ada departemen.</p>'}
      ${manage ? `<form data-form="add-dept" class="row" style="margin-top:12px" novalidate><div class="field" style="flex:1"><label class="sr" for="dp">Nama departemen</label><input id="dp" class="input" placeholder="Nama departemen"></div><button class="btn primary">Tambah</button></form>` : ''}</div>`;
    return `<div class="stack" style="gap:14px">${manage ? '' : '<div class="notice">Role Anda hanya dapat melihat struktur organisasi.</div>'}<div class="grid g2">${branchCard}${deptCard}</div></div>`;
  }

  function billingView() {
    const o = st.org, ent = st.ent, plan = E.getPlan(ent.plan_key), left = E.daysLeft(o.sub), manage = can('billing.manage');
    const stLabel = { active: 'Aktif', trialing: 'Uji coba', past_due: 'Pembayaran tertunda', canceled: 'Dibatalkan', expired: 'Kedaluwarsa' }[o.sub.status] || o.sub.status;
    const cards = E.PLANS.map(p => {
      const cur = p.key === ent.plan_key;
      return `<article class="card ptile ${cur ? 'glow' : ''}"><div class="row between"><h3>${esc(p.name)}</h3>${cur ? '<span class="badge plan">Paket saat ini</span>' : ''}</div>
        <p class="muted" style="font-size:.85rem">Harga: belum ditetapkan</p>
        <ul class="muted" style="margin:0;padding-left:18px;font-size:.88rem"><li>${fmtN(p.max_users)} pengguna</li><li>${fmtN(p.max_branches)} cabang</li><li>${fmtN(p.max_tx_per_month)} transaksi/bulan</li><li>${fmtMB(p.storage_mb)} penyimpanan</li></ul>
        <div class="row wrap" style="gap:6px">${p.products.map(k => `<span class="badge ${E.getProduct(k).status === 'live' ? 'live' : ''}">${esc(E.getProduct(k).name.replace('Radar ', ''))}</span>`).join('')}</div>
        ${p.features.length ? `<div class="faint" style="font-size:.8rem">${p.features.map(f => esc(E.FEATURE_LABELS[f])).join(' · ')}</div>` : ''}
        <div class="tag"><button class="btn sm block" data-act="plan-pick" data-plan="${p.key}" ${cur || !manage ? 'disabled' : ''} ${!manage ? 'title="Hanya Owner yang dapat mengubah langganan"' : ''}>${cur ? 'Sedang dipakai' : 'Pilih (simulasi)'}</button></div></article>`;
    }).join('');
    return `<div class="page-head"><div><h1>Langganan</h1><p>${esc(o.name)}</p></div></div>
    <div class="stack" style="gap:14px">
      <div class="notice warn">Mode prototipe: perubahan paket di sini hanya simulasi lokal. Pada produksi, status langganan hanya ditetapkan server setelah pembayaran terverifikasi, tidak pernah dari browser.</div>
      ${o.legacy_only ? '<div class="notice warn">Fondasi organisasi (schema <span class="mono">eco</span>) belum diaktifkan di Supabase, sehingga langganan terpusat belum tersedia. Yang tampil hanyalah status Premium Radar Nota yang dibaca (hanya-baca) dari tabel lama.</div>' : ''}
      <div class="notice">${premiumLine() ? esc(premiumLine()) + '. Dibaca dari tabel subscriptions Radar Nota (hanya baca); tabel itu tetap sumber kebenaran. Pemetaan Premium ke paket ekosistem belum diputuskan.' : 'Premium Radar Nota belum terhubung ke langganan terpusat ini.'}</div>
      <section class="card glow"><div class="row between wrap"><div><div class="muted" style="font-size:.8rem">Paket berlaku</div><div class="kpi"><div class="value gradtext">${esc(plan.name)}</div></div></div><span class="badge ${o.sub.status === 'active' ? 'live' : o.sub.status === 'trialing' ? 'plan' : 'bad'}">${stLabel}</span></div>
        <div class="grid g3" style="margin-top:14px"><div><div class="muted" style="font-size:.8rem">Berakhir</div><div>${fmtDate(o.sub.current_period_end)}${left !== null ? ` <span class="muted">(${left} hari)</span>` : ''}</div></div><div><div class="muted" style="font-size:.8rem">Siklus</div><div>${o.sub.billing_cycle === 'yearly' ? 'Tahunan' : 'Bulanan'}</div></div><div><div class="muted" style="font-size:.8rem">Sumber status</div><div class="mono">${esc(o.sub.source)}</div></div></div>
        ${ent.downgraded ? '<div class="notice warn" style="margin-top:12px">Langganan tidak aktif, sehingga hak akses mengikuti paket Free.</div>' : ''}
        ${o.addons.length ? `<div class="row wrap" style="margin-top:12px;gap:6px">${o.addons.map(a => `<span class="badge vio">${a.kind === 'extra_users' ? '+' + a.qty + ' pengguna' : a.kind === 'extra_branches' ? '+' + a.qty + ' cabang' : esc(a.product_key)}</span>`).join('')}</div>` : ''}</section>
      <h2>Bandingkan paket</h2><div class="grid g3">${cards}</div></div>`;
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
        <div class="stack" style="margin-top:12px">${st.orgs.map(x => `<div class="row between wrap"><div><strong>${esc(x.name)}</strong> <span class="badge vio">${E.SEGMENTS[x.segment]}</span></div><span class="badge">${esc(E.getRole(x.role).name)}</span></div>`).join('')}</div></section>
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
  function go(page) { st.overlay = null; st.page = page; if (location.hash !== '#' + page) try { history.replaceState(null, '', '#' + page); } catch (e) { /* frame ber-sandbox */ } render(); const m = $('#page'); if (m) m.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  function bindAfter() { const q = $('#q'); if (q) { q.focus(); q.oninput = () => runSearch(q.value); runSearch(q.value); } }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act;
    if (a === 'overlay-bg') { if (ev.target === el) { st.overlay = null; render(); } return; }
    if (el.tagName === 'SELECT' || el.tagName === 'OPTION') return;
    const h = {
      'auth-mode': () => { const f = document.querySelector('[data-form=auth]'); if (f) { const g = id => (f.querySelector('#' + id) || {}).value; st.authDraft = { name: g('auth-name') != null ? g('auth-name') : st.authDraft.name, email: g('em') != null ? g('em') : st.authDraft.email }; } st.authMode = el.dataset.mode; render(); },
      nav: () => go(el.dataset.page), close: () => { st.overlay = null; render(); },
      'open-product': () => { st.overlay = { type: 'product', key: el.dataset.key }; render(); },
      'open-notif': () => { st.overlay = { type: 'notif' }; render(); }, 'open-search': () => { st.overlay = { type: 'search' }; render(); },
      'open-create-org': () => { st.overlay = { type: 'create-org' }; render(); },
      'cat-filter': () => { st.catFilter = el.dataset.f; render(); }, 'org-tab': () => { st.orgTab = el.dataset.tab; render(); },
      'dismiss-onb': () => { st.onbDismissed = true; try { localStorage.setItem('radar.onb.dismiss', '1'); } catch (e) { /* abaikan */ } render(); },
      waitlist: () => act(() => D.toggleWaitlist(st.orgId, el.dataset.key)),
      'ask-remove': () => { const u = el.dataset.user; st.overlay = { type: 'confirm', title: 'Keluarkan ' + el.dataset.name + '?', body: 'Anggota ini akan kehilangan akses ke organisasi.', run: () => D.removeMember(st.orgId, u), ok: 'Anggota dikeluarkan' }; render(); },
      'rm-struct': () => act(() => D.removeStructure(st.orgId, el.dataset.kind, el.dataset.id), 'Dihapus'),
      'plan-pick': () => { const pk = el.dataset.plan, name = E.getPlan(pk).name; st.overlay = { type: 'confirm', title: 'Simulasikan paket ' + name + '?', body: 'Ini hanya simulasi di browser ini. Tidak ada pembayaran dan tidak mengubah langganan sungguhan.', run: () => D.simulatePlanChange(st.orgId, pk), ok: 'Paket disimulasikan: ' + name }; render(); },
      'confirm-yes': () => { const ov = st.overlay; st.overlay = null; act(ov.run, ov.ok); },
      'search-go': () => { const it = (window.__searchItems || [])[+el.dataset.n]; st.overlay = null; if (it) it.go(); },
      signout: async () => { await D.signOut(); st.user = null; st.orgs = []; st.org = null; render(); },
      'dev-reset': async () => { await D.devReset(); await refresh(); toast('Data demo direset'); render(); }
    }[a];
    if (h) h();
  });

  document.addEventListener('change', ev => {
    const el = ev.target.closest('select[data-act]'); if (!el) return;
    if (el.dataset.act === 'switch-org') { st.orgId = el.value; try { localStorage.setItem('radar.org', st.orgId); } catch (e) { /* abaikan */ } act(async () => {}); }
    if (el.dataset.act === 'role-change') act(() => D.setMemberRole(st.orgId, el.dataset.user, el.value), 'Role diperbarui');
    if (el.dataset.act === 'dev-role') act(() => D.devSetRole(st.orgId, el.value));
  });

  document.addEventListener('submit', ev => {
    const f = ev.target.closest('[data-form]'); if (!f) return; ev.preventDefault();
    const v = id => (f.querySelector('#' + id) || {}).value || '';
    const k = f.dataset.form;
    if (k === 'auth') {
      if (st.authBusy || !D) return;
      const mode = st.authMode || 'login', email = v('em').trim(), pw = v('pw');
      st.authDraft = { name: v('auth-name').trim() || st.authDraft.name, email };
      const fail = m => { st.authBusy = false; st.toast = { msg: m, err: true }; render(); };
      /* Validasi lokal: tanpa render ulang, sehingga nama dan email tetap di layar dan hanya kata sandi yang perlu diisi lagi. */
      const inline = (m, focusId) => {
        const box = f.querySelector('#auth-inline'); if (box) { box.textContent = m; box.style.display = ''; }
        ['pw', 'pw2'].forEach(i => { const e = f.querySelector('#' + i); if (e) e.value = ''; });
        const t = f.querySelector('#' + focusId); if (t) t.focus();
      };
      if (!email) return inline('Email wajib diisi.', 'em');
      if (mode !== 'reset' && D.mode === 'supabase' && pw.length < 6) return inline('Kata sandi minimal 6 karakter. Nama dan email tetap tersimpan, cukup isi kata sandi baru.', 'pw');
      if (mode === 'register' && pw !== v('pw2')) return inline('Ulangi kata sandi tidak sama. Isi kembali kedua kolom kata sandi.', 'pw');
      st.authBusy = true; render();
      (async () => {
        try {
          if (mode === 'reset') { await D.resetPassword(email); st.authBusy = false; st.authMode = 'login'; st.toast = { msg: 'Jika email terdaftar, tautan reset akan dikirim.' }; return render(); }
          if (mode === 'register') {
            const r = await D.signUp(email, pw, v('auth-name').trim());
            if (!r || !r.user) { st.authBusy = false; st.authMode = 'login'; st.toast = { msg: 'Akun dibuat. Periksa email untuk konfirmasi, lalu masuk.' }; return render(); }
            st.user = r.user;
          } else st.user = await D.signIn(email, pw);
          st.authBusy = false; st.authDraft = { name: '', email: '' }; await refresh(); go(location.hash.replace('#', '') || 'dashboard');
        } catch (e) { st.user = null; fail(ERR[e.message] || e.message); }
      })();
    }
    if (k === 'add-member') act(() => D.addMember(st.orgId, v('am-e'), v('am-r')), 'Undangan ditambahkan');
    if (k === 'add-branch') act(() => D.addBranch(st.orgId, v('br')), 'Cabang ditambahkan');
    if (k === 'add-dept') act(() => D.addDepartment(st.orgId, v('dp')), 'Departemen ditambahkan');
    if (k === 'create-org') { st.overlay = null; act(async () => { const id = await D.createOrg(v('co-n'), v('co-s')); st.orgId = id; try { localStorage.setItem('radar.org', id); } catch (e) { /* abaikan */ } st.page = 'dashboard'; }, 'Organisasi dibuat'); }
  });

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && st.overlay) { st.overlay = null; render(); }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k' && st.user) { ev.preventDefault(); st.overlay = { type: 'search' }; render(); }
  });
  window.addEventListener('hashchange', () => { const p = location.hash.replace('#', ''); if (st.user && p && p !== st.page && ['dashboard', 'catalog', 'org', 'billing', 'account', 'nota'].includes(p)) { st.page = p; st.overlay = null; render(); } });

  window.__radar = { st, E, get D() { return D; } }; // untuk pengujian; didefinisikan SEBELUM init agar init tidak pernah gagal karenanya

  (async function init() {
    try {
      const p = location.hash.replace('#', ''); if (['dashboard', 'catalog', 'org', 'billing', 'account', 'nota'].includes(p)) st.page = p;
      try {
        if (typeof window.RadarBoot === 'function') D = await window.RadarBoot();
        else { D = window.RadarData || D || null; if (!D) window.__bootError = 'Adapter Supabase (adapter-supabase.js) tidak termuat.'; }
        if (D) { try { st.user = await D.getSession(); if (st.user) await refresh(); } catch (e) { st.user = null; window.__bootError = window.__bootError || ('Sesi tidak dapat dibaca: ' + ((e && e.message) || e)); } }
      } catch (e) { window.__bootError = window.__bootError || (e && e.message) || 'Gagal memulai portal.'; D = null; }
    } catch (e) { window.__bootError = (e && e.message) || 'Gagal memulai portal.'; }
    render(); // selalu dirender, apa pun yang terjadi di atas
  })();
})();
