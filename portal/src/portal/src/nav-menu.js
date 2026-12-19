/* RADAR — dropdown navigasi modul (komponen bersama).
 * Menggantikan baris tab/menu yang harus digeser ke kanan-kiri. Modul hanya menyediakan daftar menu dan
 * atribut data-* untuk handler yang SUDAH ADA; komponen ini tidak mengubah route maupun handler modul.
 *
 *   RadarNavMenu.html({ id, label, items: [{ key, label, icon, data: { n: 'sub', s: 'dash' }, active: true }], cls })
 *
 * Perilaku: buka/tutup lewat tombol pemicu, tutup saat klik di luar / Escape / Tab / memilih menu,
 * navigasi panah (↑ ↓ Home End). Panel memakai position:fixed dan dihitung dari posisi tombol,
 * sehingga tidak terpotong container ber-overflow dan tidak lebar keluar layar di HP. */
(function (root) {
  'use strict';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Ikon garis 24x24 (stroke currentColor), sesuai gaya ikon portal. */
  const ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
    filePlus: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 12v6M9 15h6"/>',
    fileText: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    cart: '<path d="M3 4h2l2.4 11h10.2L20 7H6"/><circle cx="9" cy="20" r="1.2"/><circle cx="17" cy="20" r="1.2"/>',
    plusCircle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
    store: '<path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/><path d="M10 20v-5h4v5"/>',
    swap: '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
    clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h6"/>',
    warehouse: '<path d="M3 21V9l9-6 9 6v12"/><path d="M7 21v-8h10v8M7 17h10"/>',
    book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>',
    wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="14.5" r="1"/>',
    repeat: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    chev: '<path d="M6 9l6 6 6-6"/>',
    tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    dot: '<circle cx="12" cy="12" r="3"/>'
  };
  const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[n] || ICONS.dot}</svg>`;
  const dataAttrs = d => Object.keys(d || {}).map(k => `data-${String(k).replace(/[^a-z0-9-]/gi, '')}="${esc(d[k])}"`).join(' ');

  function html(o) {
    o = o || {};
    const items = (o.items || []).filter(Boolean);
    if (!items.length) return '';
    const id = String(o.id || 'nm').replace(/[^a-z0-9_-]/gi, '');
    const cur = items.find(i => i.active) || items[0];
    const label = o.label || 'Menu';
    return `<div class="nm ${esc(o.cls || '')}" data-nm>
      <button type="button" class="nm-trigger" id="${id}-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}-menu" aria-label="${esc(label)}: ${esc(cur.label)}">
        <span class="nm-ico">${svg(cur.icon)}</span><span class="nm-cur">${esc(cur.label)}</span><span class="nm-chev">${svg('chev')}</span></button>
      <div class="nm-menu" id="${id}-menu" role="menu" aria-label="${esc(label)}" hidden>${items.map(i =>
        `<button type="button" class="nm-item" role="menuitem" tabindex="-1" ${dataAttrs(i.data)}${i.active ? ' aria-current="page"' : ''}><span class="nm-ico">${svg(i.icon)}</span><span class="nm-lbl">${esc(i.label)}</span>${i.active ? `<span class="nm-tick">${svg('tick')}</span>` : ''}</button>`).join('')}</div></div>`;
  }

  /* ---------- perilaku (satu set listener untuk seluruh dokumen) ---------- */
  const doc = root.document;
  const openMenus = () => (doc ? Array.from(doc.querySelectorAll('.nm.nm-open')) : []);

  function place(nm) {
    const b = nm.querySelector('.nm-trigger'), m = nm.querySelector('.nm-menu');
    if (!b || !m) return;
    const pad = 8, gap = 6, vw = doc.documentElement.clientWidth || root.innerWidth, vh = root.innerHeight;
    const r = b.getBoundingClientRect();
    const w = Math.min(Math.max(r.width, 240), vw - pad * 2);
    m.style.maxHeight = 'none'; m.style.width = w + 'px';
    const full = m.offsetHeight, below = vh - r.bottom - gap - pad, above = r.top - gap - pad;
    const up = full > below && above > below;
    const avail = Math.max(up ? above : below, 120);
    m.style.maxHeight = avail + 'px';
    const h = Math.min(full, avail);
    m.style.left = Math.min(Math.max(r.left, pad), Math.max(pad, vw - w - pad)) + 'px';
    m.style.top = (up ? r.top - gap - h : r.bottom + gap) + 'px';
  }
  function open(nm, focus) {
    openMenus().forEach(x => x !== nm && close(x));
    const b = nm.querySelector('.nm-trigger'), m = nm.querySelector('.nm-menu');
    nm.classList.add('nm-open'); b.setAttribute('aria-expanded', 'true'); m.hidden = false; place(nm);
    if (focus) { const t = m.querySelector('[aria-current="page"]') || m.querySelector('.nm-item'); if (t) t.focus({ preventScroll: true }); }
  }
  function close(nm, refocus) {
    const b = nm.querySelector('.nm-trigger'), m = nm.querySelector('.nm-menu');
    nm.classList.remove('nm-open'); if (b) b.setAttribute('aria-expanded', 'false'); if (m) { m.hidden = true; m.style.cssText = ''; }
    if (refocus && b) b.focus({ preventScroll: true });
  }

  if (doc && !root.__radarNavMenuBound) {
    root.__radarNavMenuBound = true;
    doc.addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target : null;
      const trig = t && t.closest('.nm-trigger');
      if (trig) { const nm = trig.closest('.nm'); nm.classList.contains('nm-open') ? close(nm) : open(nm); return; }
      const inMenu = t && t.closest('.nm');
      openMenus().forEach(nm => { if (nm !== inMenu || (t && t.closest('.nm-item'))) close(nm); });
    }, true);
    root.addEventListener('keydown', e => {
      const t = e.target && e.target.closest ? e.target : null;
      const nm = (t && t.closest('.nm')) || openMenus()[0];
      if (!nm) return;
      const isOpen = nm.classList.contains('nm-open');
      if (e.key === 'Escape' && isOpen) { e.preventDefault(); e.stopPropagation(); close(nm, true); return; }
      if (e.key === 'Tab' && isOpen) { close(nm); return; }
      if (!t || !t.closest('.nm')) return;
      const items = Array.from(nm.querySelectorAll('.nm-item')), i = items.indexOf(doc.activeElement);
      if (t.closest('.nm-trigger') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); open(nm, true); return; }
      if (!isOpen || !items.length) return;
      const go = n => { e.preventDefault(); items[(n + items.length) % items.length].focus({ preventScroll: true }); };
      if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i < 0 ? items.length - 1 : i - 1);
      else if (e.key === 'Home') go(0); else if (e.key === 'End') go(items.length - 1);
    }, true);
    const reflow = () => openMenus().forEach(nm => {
      const r = nm.querySelector('.nm-trigger').getBoundingClientRect();
      if (r.bottom < 0 || r.top > root.innerHeight) close(nm); else place(nm);
    });
    let raf = 0; const sched = e => {
      if (e && e.target && e.target.closest && e.target.closest('.nm-menu')) return;
      if (!raf) raf = (root.requestAnimationFrame || (f => setTimeout(f, 16)))(() => { raf = 0; reflow(); });
    };
    root.addEventListener('scroll', sched, true); root.addEventListener('resize', sched);
  }

  root.RadarNavMenu = { html, icons: Object.keys(ICONS), _close: () => openMenus().forEach(x => close(x)) };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.RadarNavMenu;
})(typeof window !== 'undefined' ? window : globalThis);
