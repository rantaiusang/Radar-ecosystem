"""Uji navigasi dropdown modul RADAR (RadarNavMenu) di peramban sungguhan: desktop dan HP.
Mencakup: Nota, Inventory, Purchasing (dropdown di semua layar) serta Accounting dan Expense (dropdown di HP,
sidebar vertikal tetap di desktop). Build uji dibuat di folder sementara dengan kunci anon dikosongkan
(mode demo) agar tidak memerlukan jaringan; Purchasing memakai klien Supabase tiruan.
Jalankan:  python3 tests/nav_menu_test.py [folder_screenshot]"""
import sys, os, re, shutil, subprocess, tempfile, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.gettempdir() + '/radar-nav-shots'); SHOTS.mkdir(parents=True, exist_ok=True)
TMP = pathlib.Path(tempfile.mkdtemp(prefix='radar-nav-'))
for d in ('portal', 'packages'):
    shutil.copytree(ROOT / d, TMP / d, ignore=shutil.ignore_patterns('dist'))
cfg = TMP / 'portal/src/config.js'
cfg.write_text(re.sub(r"supabaseAnonKey:\s*'[^']*'", "supabaseAnonKey: ''", cfg.read_text()))
subprocess.run(['node', str(TMP / 'portal/build.js')], check=True, stdout=subprocess.DEVNULL)
URL = (TMP / 'portal/dist/index.html').as_uri()

fails = []
def check(cond, msg):
    print(('ok   - ' if cond else 'FAIL - ') + msg)
    if not cond: fails.append(msg)

# Klien Supabase tiruan: setiap query mengembalikan { data: [], error: null }.
STUB = """
(() => {
  const q = { then: (res, rej) => Promise.resolve({ data: [], error: null }).then(res, rej) };
  ['select','eq','order','range','insert','update','delete','limit','in','gte','lte','neq'].forEach(m => q[m] = () => q);
  q.single = q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  window.RadarSupabaseClient = { auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) }, schema: () => ({ from: () => q, rpc: async () => ({ data: null, error: null }) }), from: () => q, rpc: async () => ({ data: null, error: null }) };
})();
"""

# nama modul -> (cara membuka, selector tombol item, label menu yang diharapkan, apakah dropdown di desktop)
MODULES = [
    dict(key='nota', open="[data-act=open-nota]", items='.nm-item[data-n=sub]', labels=['Dashboard', 'Buat dokumen', 'Riwayat', 'Laporan', 'Pengaturan'], desktop_dropdown=True, scope=''),
    dict(key='inventory', open="[data-act=open-inventory]", items='.nm-item[data-act=inv-tab]', labels=['Ringkasan', 'Barang', 'Stok masuk / keluar', 'Kartu stok', 'Gudang'], desktop_dropdown=True, scope=''),
    dict(key='purchasing', open="[data-act=nav][data-page=purchasing]", items='.nm-item[data-pu=tab]', labels=['Ringkasan', 'Pembelian', 'Buat pembelian', 'Penerimaan barang', 'Supplier', 'Laporan'], desktop_dropdown=True, scope=''),
    dict(key='accounting', open="[data-act=nav][data-page=accounting]", items='.nm-item[data-page]', labels=['Ringkasan', 'Daftar Akun', 'Periode', 'Jurnal Umum', 'Buku Besar', 'Laporan Keuangan'], desktop_dropdown=False, scope='#radar-accounting-root'),
    dict(key='expense', open="[data-act=nav][data-page=expense]", items='.nm-item[data-page]', labels=['Dashboard', 'Pengeluaran', 'Approval Center', 'Kategori', 'Anggaran', 'Vendor', 'Pengeluaran Rutin', 'Laporan', 'Audit Logs', 'Pengaturan'], desktop_dropdown=False, scope='#radar-expense-root'),
]

ORG_INDEX = int(os.environ.get('ORG_INDEX', '2'))

def overflow(page):
    return page.evaluate("document.documentElement.scrollWidth - window.innerWidth")

def open_module(page, m):
    if page.locator('[data-act=back-home]:visible').count(): page.click('[data-act=back-home]')
    else: page.click('[data-act=nav][data-page=catalog] >> visible=true')
    page.wait_for_timeout(150)
    page.select_option('#orgsel', index=ORG_INDEX); page.wait_for_timeout(200)
    if m['key'] == 'purchasing':
        # Purchasing hanya berjalan pada mode Supabase: paksa mode + klien tiruan sebelum membuka.
        page.evaluate("window.__radar.D.mode = 'supabase'")
    page.click(m['open'] + ' >> visible=true'); page.wait_for_timeout(500)

with sync_playwright() as p:
    b = p.chromium.launch(args=['--no-sandbox'])
    for label, vp, mobile in (('desktop', dict(width=1280, height=820), False), ('mobile', dict(width=390, height=844), True)):
        print(f'== {label}')
        ctx = b.new_context(viewport=vp, device_scale_factor=1, has_touch=mobile, is_mobile=mobile)
        ctx.add_init_script(STUB)
        page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
        page.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
        page.goto(URL); page.evaluate('localStorage.clear()'); page.reload()
        page.fill('#em', 'demo@radar.id'); page.fill('#pw', 'demo-password-123')
        page.click('text=Masuk ke mode demo'); page.wait_for_selector('h1:has-text("Katalog produk")')
        for m in MODULES:
            k = m['key']; tag = f'{label}/{k}'
            open_module(page, m)
            dropdown_expected = m['desktop_dropdown'] or mobile
            root = page.locator(m['scope'] or 'body')
            trig = root.locator('.nm-trigger:visible')
            if not dropdown_expected:
                check(trig.count() == 0, f'{tag}: desktop tetap memakai sidebar (tanpa dropdown)')
                check(page.locator(f'{m["scope"]} .ra-nav:visible, {m["scope"]} .re-nav:visible').count() == len(m['labels']), f'{tag}: sidebar menampilkan {len(m["labels"])} menu')
                check(overflow(page) <= 0, f'{tag}: tanpa scroll horizontal halaman')
                continue
            check(trig.count() == 1, f'{tag}: tepat satu tombol dropdown terlihat')
            check(root.locator('.tabs[role=tablist]:visible, .pu-tabs:visible, .ri-tabs:visible, .ra-nav:visible, .re-nav:visible').count() == 0, f'{tag}: tidak ada baris menu geser yang tersisa')
            menu = root.locator('.nm-menu')
            check(menu.is_hidden(), f'{tag}: menu tertutup saat awal')
            # 1) tampil: semua menu terlihat dan tidak terpotong viewport
            trig.click(); page.wait_for_timeout(120)
            check(menu.is_visible() and trig.get_attribute('aria-expanded') == 'true', f'{tag}: klik tombol membuka dropdown')
            items = root.locator('.nm-item')
            texts = [t.strip() for t in items.all_inner_texts()]
            check(texts == m['labels'], f'{tag}: seluruh menu tampil dengan nama asli {texts}')
            box = menu.bounding_box(); vw = page.evaluate('document.documentElement.clientWidth'); vh = page.evaluate('window.innerHeight')
            check(box['x'] >= 0 and box['x'] + box['width'] <= vw + .5 and box['y'] >= 0 and box['y'] + box['height'] <= vh + .5, f'{tag}: panel berada penuh di dalam layar ({box["width"]:.0f}x{box["height"]:.0f})')
            fits = page.evaluate("(() => { const m = document.querySelector('.nm.nm-open .nm-menu'); return m.scrollHeight <= m.clientHeight + 1; })()")
            check(fits, f'{tag}: seluruh item muat tanpa terpotong')
            top_el = page.evaluate("(() => { const m = document.querySelector('.nm.nm-open .nm-menu'); const r = m.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + 12); return !!(e && e.closest('.nm-menu')); })()")
            check(top_el, f'{tag}: panel tidak tertutup elemen lain')
            if mobile:
                check(min(i.bounding_box()['height'] for i in items.all()) >= 44, f'{tag}: target sentuh item >= 44px')
            check(root.locator('.nm-item[aria-current=page]').count() == 1, f'{tag}: tepat satu item aktif ter-highlight')
            check(root.locator('.nm-item .nm-ico svg').count() == len(m['labels']), f'{tag}: setiap menu punya ikon')
            page.screenshot(path=str(SHOTS / f'{label}-{k}-open.png'))
            # 2) Escape
            page.keyboard.press('Escape'); page.wait_for_timeout(80)
            check(menu.is_hidden() and trig.get_attribute('aria-expanded') == 'false', f'{tag}: Escape menutup dropdown')
            # 3) klik di luar
            trig.click(); page.wait_for_timeout(80)
            page.mouse.click(5, vp['height'] - 5); page.wait_for_timeout(80)
            check(menu.is_hidden(), f'{tag}: klik di luar menutup dropdown')
            # 4) klik tombol lagi = tutup
            trig.click(); trig.click(); page.wait_for_timeout(80)
            check(menu.is_hidden(), f'{tag}: klik tombol kedua kali menutup dropdown')
            # 5) pilih setiap menu: halaman berganti, highlight mengikuti, dropdown tertutup, tanpa scroll horizontal
            for idx, name in enumerate(m['labels']):
                trig = root.locator('.nm-trigger:visible'); trig.click(); page.wait_for_timeout(60)
                root.locator('.nm-item').nth(idx).click(); page.wait_for_timeout(250)
                trig = root.locator('.nm-trigger:visible')
                cur = trig.locator('.nm-cur').inner_text().strip()
                menu = root.locator('.nm-menu')
                ok_state = cur == name and menu.is_hidden()
                trig.click(); page.wait_for_timeout(60)
                active = root.locator('.nm-item[aria-current=page] .nm-lbl').inner_text().strip()
                page.keyboard.press('Escape')
                check(ok_state and active == name, f'{tag}: pilih "{name}" -> tombol & highlight = "{cur}"/"{active}", dropdown tertutup')
                check(overflow(page) <= 0, f'{tag}: "{name}" tanpa scroll horizontal halaman')
            # 6) navigasi papan ketik
            trig = root.locator('.nm-trigger:visible'); trig.focus(); page.keyboard.press('ArrowDown'); page.wait_for_timeout(60)
            check(root.locator('.nm-menu').is_visible() and page.evaluate("document.activeElement.classList.contains('nm-item')"), f'{tag}: ArrowDown membuka dan memfokuskan item')
            page.keyboard.press('End'); first = page.evaluate("document.activeElement.textContent.trim()")
            check(first == m['labels'][-1], f'{tag}: End ke item terakhir ({first})')
            page.keyboard.press('Escape'); page.wait_for_timeout(60)
            check(page.evaluate("document.activeElement.classList.contains('nm-trigger')"), f'{tag}: Escape mengembalikan fokus ke tombol')
            page.screenshot(path=str(SHOTS / f'{label}-{k}-closed.png'))
        check(not errs, f'{label}: tanpa error JavaScript di console {errs[:3]}')
        ctx.close()
    b.close()

shutil.rmtree(TMP, ignore_errors=True)
print(f'\n{len(fails)} gagal' if fails else '\nSemua lulus')
sys.exit(1 if fails else 0)
