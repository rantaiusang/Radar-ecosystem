# PATCH `portal/src/app.js` — aktifkan tampilan Master Admin

Jangan mengganti seluruh `app.js` dengan versi lama. Terapkan perubahan kecil ini pada file `app.js` TERBARU yang sekarang dipakai portal (versi yang sudah memuat `RadarInventory`).

## 1. Tambahkan helper setelah deklarasi `st`

Cari deklarasi state `const st = {...}` lalu tambahkan helper berikut setelahnya. Jika `can` sudah ada, ganti definisi `can` lama dengan definisi di bawah.

```js
const isMasterAdmin = () => !!(st.user && st.user.isMasterAdmin);

// Master Admin mendapat akses lintas organisasi dan melewati kuota paket.
// Perubahan paket pelanggan tetap tidak dilakukan dari portal.
const can = p => {
  if (!st.org) return false;
  if (isMasterAdmin()) return p !== 'billing.manage';
  return E.can(st.org.role, p) && !(st.org.legacy_only && p !== 'org.read');
};

const productState = key => {
  const p = E.getProduct(key);
  const normal = E.productState(st.ent, key);
  // Hanya produk yang sudah live/beta yang bisa dibuka.
  // Produk planned tetap planned walaupun akun adalah Master Admin.
  if (isMasterAdmin() && p && (p.status === 'live' || p.status === 'beta')) {
    return 'available';
  }
  return normal;
};

const hasFeature = key => isMasterAdmin() || E.hasFeature(st.ent, key);
const planLimit = key => isMasterAdmin() ? null : st.ent.limits[key];
```

## 2. Ganti pemeriksaan akses produk

Cari semua pemanggilan:
```js
E.productState(st.ent, p.key)
E.productState(ent, p.key)
E.productState(st.ent, 'inventory')
E.productState(ent, 'inventory')
```

Ganti masing-masing menjadi:
```js
productState(p.key)
productState('inventory')
```
Sesuaikan argumen `key` yang sedang diperiksa. Jangan mengubah `E.productState` di dalam file `packages/entitlements/index.js`.

## 3. Ganti pemeriksaan fitur dan kuota

Di `app.js`, ganti:
```js
E.hasFeature(ent, 'multi_branch')
E.hasFeature(ent, 'audit_log')
```
menjadi:
```js
hasFeature('multi_branch')
hasFeature('audit_log')
```

Pada bagian anggota, cabang, dan dashboard, ganti pembacaan kuota:
```js
ent.limits.users
ent.limits.branches
ent.limits.tx_per_month
ent.limits.storage_mb
```
menjadi:
```js
planLimit('users')
planLimit('branches')
planLimit('tx_per_month')
planLimit('storage_mb')
```
Jika variabel lokalnya bernama `st.ent`, tetap gunakan `planLimit(...)`; helper tersebut membaca organisasi aktif.

## 4. Role Owner untuk tindakan administratif

Di `membersTab()` cari:
```js
const isOwner = o.role === 'owner';
```
Ganti:
```js
const isOwner = isMasterAdmin() || o.role === 'owner';
```

Di `billingView()` pastikan tombol simulasi paket tidak aktif untuk Master Admin:
```js
const manage = can('billing.manage') && !isMasterAdmin();
```
Master Admin boleh melihat status paket organisasi, tetapi tidak mengubah paket pelanggan melalui simulasi browser.

## 5. Tampilkan identitas Master Admin

Di label role dashboard/organisasi yang sekarang menampilkan:
```js
E.getRole(o.role).name
```
atau:
```js
E.getRole(st.org.role).name
```
ubah teks tampilannya menjadi:
```js
isMasterAdmin() ? 'Master Admin' : E.getRole(o.role).name
```
Gunakan nama variabel yang memang ada pada blok tersebut (`o` atau `st.org`).

## 6. Pastikan akses Inventory

Pada pemeriksaan halaman Inventory, gunakan:
```js
if (productState('inventory') === 'locked') {
  // pertahankan tampilan terkunci yang sudah ada
}
```
Jangan menghapus atau mengganti `window.RadarInventory`, fungsi stok, gudang, mutasi, transfer, atau file `inventory.js`.

## 7. Perilaku yang diharapkan

- `st.user.isMasterAdmin` berasal dari pemeriksaan `public.admin_roles` oleh adapter Supabase.
- Master Admin dapat memilih seluruh organisasi yang dikembalikan RPC `eco.master_admin_list_orgs()`.
- Paket organisasi tetap ditampilkan sesuai database (misalnya Free tetap Free).
- Radar Nota tetap berfungsi sesuai integrasi yang sudah ada.
- Radar Inventory berstatus beta dapat dibuka oleh Master Admin.
- Produk yang masih `planned` tetap tidak bisa dibuka.
- Pelanggan biasa tetap mengikuti role, RLS, kuota, dan paket masing-masing.


## 8. Master Admin membuka fitur cloud Radar Nota

Di fungsi `notaView()` (atau fungsi yang memanggil `N.view({...})`), cari properti:
```js
premium: D.mode === 'supabase' ? (lp === true || lp === false ? lp : null) : true,
```
Ganti menjadi:
```js
premium: isMasterAdmin()
  ? true
  : (D.mode === 'supabase' ? (lp === true || lp === false ? lp : null) : true),
```

Ini hanya membuka tampilan fitur Premium untuk akun Master Admin. SQL migration juga menambahkan RLS policy Master Admin pada `public.radar_transactions`. Namun, bila RPC `issue_radar_document_number` memiliki pemeriksaan Premium tersendiri di dalam function body, pemeriksaan itu tetap harus ditinjau terpisah; jangan menebak atau mengganti function nomor dokumen tanpa melihat definisinya.
