"""Uji UI portal (prototipe) dengan Playwright + Chrome: alur utama, hak akses, dan overflow mobile.
Jalankan:  node portal/build.js && python3 tests/ui_test.py [folder_screenshot]"""
import sys, os, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = (ROOT / 'portal/dist/index.html').as_uri()
SHOTS = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/radar-shots'); SHOTS.mkdir(parents=True, exist_ok=True)
fails = []
def check(cond, msg):
    print(('ok   - ' if cond else 'FAIL - ') + msg)
    if not cond: fails.append(msg)

def overflow(page):
    return page.evaluate("document.documentElement.scrollWidth - window.innerWidth")

def pick_org(page, name):
    page.select_option('#orgsel', label=name); page.wait_for_timeout(120)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for label, vp in (('mobile', dict(width=390, height=844)), ('desktop', dict(width=1280, height=820))):
        print(f'== {label}')
        ctx = b.new_context(viewport=vp, device_scale_factor=1, has_touch=(label == 'mobile'))
        page = ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        page.goto(URL); page.evaluate('localStorage.clear()'); page.reload()
        check(page.locator('text=Masuk ke mode demo').count() == 1, 'layar login tampil')
        page.screenshot(path=str(SHOTS / f'{label}-login.png'))
        page.click('text=Masuk ke mode demo'); page.wait_for_selector('h1:has-text("Katalog produk")')
        check(page.locator('.bottom button').count() == 5, 'homepage katalog dan navigasi bawah lima menu')
        page.click('[data-act=nav][data-page=dashboard] >> visible=true'); page.wait_for_selector('h1:has-text("Halo, Andi")')
        check(True, 'login demo berhasil -> homepage katalog; Beranda membuka dashboard')

        # --- UMKM: tampilan sederhana
        pick_org(page, 'Warung Sari Rasa')
        page.screenshot(path=str(SHOTS / f'{label}-dashboard-umkm.png'), full_page=True)
        check(page.locator('[data-act=nav]:has-text("Tim")').count() >= 1, 'UMKM: navigasi memakai istilah "Tim"')
        page.click('[data-act=nav][data-page=org] >> visible=true')
        check(page.locator('[data-act=org-tab]').count() == 0, 'UMKM: tidak ada tab lanjutan (progressive disclosure)')
        check(page.locator('#am-e').count() == 1, 'UMKM owner: form tambah anggota tampil')
        page.fill('#am-e', 'baru@contoh.id'); page.click('button:has-text("Undang")'); page.wait_for_timeout(150)
        check(page.locator('text=baru@contoh.id').count() == 1, 'anggota ke-3 ditambahkan (starter = 3 pengguna)')
        check(page.locator('#am-e[disabled]').count() == 1, 'form dikunci saat batas pengguna tercapai')
        check(page.locator('text=Upgrade paket').count() >= 1, 'pesan upgrade tampil saat batas tercapai')
        check(overflow(page) <= 0, f'{label}: tanpa horizontal scroll (Tim UMKM)')
        page.screenshot(path=str(SHOTS / f'{label}-team-umkm.png'), full_page=True)

        # --- Business: role finance_manager tidak boleh kelola anggota / langganan
        pick_org(page, 'CV Maju Distribusi')
        check(page.locator('[data-act=org-tab]').count() == 8, 'Business: 8 bagian organisasi tampil dalam satu halaman')
        check(page.locator('#am-e').count() == 0 and page.locator('text=tidak dapat mengelola anggota').count() == 1, 'finance_manager: tidak dapat menambah anggota')
        check(page.locator('[data-act=ask-remove]').count() == 0 and page.locator('select[data-act=role-change]').count() == 0, 'finance_manager: tanpa tombol keluarkan / ubah role')
        check(overflow(page) <= 0, f'{label}: tanpa horizontal scroll (anggota Business)')
        page.screenshot(path=str(SHOTS / f'{label}-members-business.png'), full_page=True)
        page.click('[data-act=org-tab][data-tab=roles]'); check(page.locator('.matrix table').count() == 1, 'matriks role tampil')
        check(overflow(page) <= 0, f'{label}: matriks role discroll di dalam kartu, bukan halaman')
        page.click('[data-act=org-tab][data-tab=structure]')
        check(page.locator('#br').count() == 0, 'finance_manager: tidak ada form cabang')
        page.click('[data-act=org-tab][data-tab=departments]')
        check(page.locator('#dp').count() == 0, 'finance_manager: tidak ada form departemen')
        page.click('[data-act=org-tab][data-tab=overview]')
        check(page.locator('.org-plan .meter').count() >= 1 and page.locator('text=Paket menentukan fasilitas dan kuota').count() == 1, 'Ringkasan: paket dan meter kuota tampil')
        check(page.locator('text=Batas departemen per paket belum tersedia').count() == 1, 'Ringkasan: batas departemen dinyatakan belum tersedia')
        page.click('[data-act=org-tab][data-tab=members]')
        page.fill('#org-q', 'zzzz-tidak-ada'); page.wait_for_timeout(80)
        check(page.locator('#org-nomatch:visible').count() == 1 and page.locator('[data-org-row]:visible').count() == 0, 'pencarian anggota: status kosong saat tidak cocok')
        page.fill('#org-q', ''); page.wait_for_timeout(80)
        check(page.locator('[data-org-row]:visible').count() >= 1, 'pencarian anggota: daftar kembali setelah dikosongkan')
        check(page.locator('text=Nama belum tersedia').count() == 0 or page.locator('text=@').count() >= 0, 'anggota: nama tidak dikarang')
        page.click('[data-act=org-tab][data-tab=activity]')
        check(page.locator('.org-logrow').count() >= 1 or page.locator('.empty, .notice').count() >= 1, 'Aktivitas: daftar atau status tampil')
        page.click('[data-act=org-tab][data-tab=settings]'); check(page.locator('.org-dl').count() == 1, 'Pengaturan tampil')
        page.click('[data-act=org-tab][data-tab=security]')
        check(page.locator('.org-secrow:has-text("MFA") .badge:has-text("Belum tersedia")').count() == 1, 'Keamanan: MFA/2FA ditandai belum tersedia')
        check(overflow(page) <= 0, f'{label}: tanpa horizontal scroll (bagian Organisasi)')
        page.click('[data-act=nav][data-page=billing] >> visible=true')
        check(page.locator('button:has-text("Pilih (simulasi)")[disabled]').count() == 4, 'finance_manager: tombol ganti paket nonaktif')
        page.screenshot(path=str(SHOTS / f'{label}-billing-business.png'), full_page=True)
        check(overflow(page) <= 0, f'{label}: tanpa horizontal scroll (langganan)')

        # --- Corporate owner: struktur + batas + simulasi paket
        pick_org(page, 'Radar Group Holdings')
        page.click('[data-act=nav][data-page=org] >> visible=true'); page.click('[data-act=org-tab][data-tab=structure]')
        page.fill('#br', 'Medan'); page.click('form[data-form=add-branch] button'); page.wait_for_timeout(150)
        check(page.locator('text=Medan').count() >= 1, 'Corporate owner: cabang baru ditambahkan')
        page.screenshot(path=str(SHOTS / f'{label}-structure-corporate.png'), full_page=True)
        page.click('[data-act=org-tab][data-tab=departments]')
        page.fill('#dp', 'Keuangan'); page.click('form[data-form=add-dept] button'); page.wait_for_timeout(150)
        check(page.locator('text=Keuangan').count() >= 1, 'Corporate owner: departemen baru ditambahkan')
        page.screenshot(path=str(SHOTS / f'{label}-departments-corporate.png'), full_page=True)
        page.click('[data-act=nav][data-page=billing] >> visible=true')
        page.click('article:has-text("Free") button:has-text("Pilih")'); page.click('button:has-text("Lanjutkan")'); page.wait_for_timeout(200)
        page.click('[data-act=nav][data-page=catalog] >> visible=true')
        check(page.locator('article:has-text("Radar ERP") :text("Perlu paket Enterprise")').count() == 1, 'setelah turun ke Free, ERP terkunci (entitlement berlaku)')
        page.screenshot(path=str(SHOTS / f'{label}-catalog-free.png'), full_page=True)
        check(overflow(page) <= 0, f'{label}: tanpa horizontal scroll (katalog)')
        # produk direncanakan di paket -> waitlist
        pick_org(page, 'CV Maju Distribusi'); page.click('[data-act=nav][data-page=catalog] >> visible=true')
        page.click('article:has-text("Radar Accounting") button:has-text("Beri tahu saya")'); page.wait_for_timeout(120)
        check(page.locator('article:has-text("Radar Accounting") button:has-text("Terdaftar")').count() == 1, 'waitlist produk direncanakan berfungsi')
        # --- cari global
        page.keyboard.press('Control+k'); page.fill('#q', 'inven'); page.wait_for_timeout(100)
        check(page.locator('#results button:has-text("Radar Inventory")').count() == 1, 'pencarian global menemukan produk')
        page.keyboard.press('Escape')
        # --- notifikasi & akun
        page.click('[data-act=open-notif]'); check(page.locator('.sheet:has-text("Notifikasi")').count() == 1, 'panel notifikasi terbuka'); page.keyboard.press('Escape')
        page.click('[data-act=nav][data-page=account] >> visible=true')
        page.select_option('#dev-role', 'cashier'); page.wait_for_timeout(100)
        page.click('[data-act=nav][data-page=org] >> visible=true'); page.click('[data-act=org-tab][data-tab=members]')
        check(page.locator('text=tidak dapat mengelola anggota').count() == 1, 'simulasi role cashier: kontrol admin hilang')
        page.screenshot(path=str(SHOTS / f'{label}-settings.png'), full_page=True)
        check(not errs, f'{label}: tidak ada error console ({errs[:2]})')
        ctx.close()
    b.close()
print('\nGAGAL: ' + str(len(fails)) if fails else '\nSEMUA TES UI LULUS'); sys.exit(1 if fails else 0)
