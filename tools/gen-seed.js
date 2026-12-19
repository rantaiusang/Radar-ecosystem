#!/usr/bin/env node
// Menjaga migration seed sinkron dengan packages/entitlements.
// Seed dasar 20261214000200 sudah diterapkan dan TIDAK diubah; perubahan katalog produk
// ditulis ke migration lanjutan 20261217000100 (hanya eco.products).
// Pakai:  node tools/gen-seed.js          (tulis file)
//         node tools/gen-seed.js --check  (gagal jika file di disk tidak sama dengan hasil generate)
console.error('gen-seed.js DINONAKTIFKAN (Tahap 2): katalog paket produksi bersumber dari eco.plans (features JSONB) dan eco.products. Seed lama memakai kolom/tabel yang tidak ada di produksi.');
process.exit(1);
const fs = require('fs');
const path = require('path');
const E = require('../packages/entitlements');

const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const n = v => (v === null ? 'null' : String(v));
const out = [];
out.push('-- GENERATED oleh tools/gen-seed.js dari packages/entitlements/index.js. JANGAN edit manual.');
out.push('-- Seed bersifat idempotent (on conflict do update) sehingga aman dijalankan ulang.');
out.push('begin;');

out.push('\ninsert into eco.products (key, name, tagline, status, sort_order) values');
out.push(E.PRODUCTS.map((p, i) => `  (${q(p.key)}, ${q(p.name)}, ${q(p.tagline)}, ${q(p.status)}, ${i})`).join(',\n'));
out.push('on conflict (key) do update set name = excluded.name, tagline = excluded.tagline, status = excluded.status, sort_order = excluded.sort_order;');

out.push('\ninsert into eco.plans (key, name, sort_order, max_users, max_branches, max_tx_per_month, storage_mb, features) values');
out.push(E.PLANS.map((p, i) => `  (${q(p.key)}, ${q(p.name)}, ${i}, ${n(p.max_users)}, ${n(p.max_branches)}, ${n(p.max_tx_per_month)}, ${n(p.storage_mb)}, ${p.features.length ? 'array[' + p.features.map(q).join(', ') + ']' : "'{}'"}::text[])`).join(',\n'));
out.push('on conflict (key) do update set name = excluded.name, sort_order = excluded.sort_order, max_users = excluded.max_users, max_branches = excluded.max_branches, max_tx_per_month = excluded.max_tx_per_month, storage_mb = excluded.storage_mb, features = excluded.features;');

out.push('\ndelete from eco.plan_products;');
out.push('insert into eco.plan_products (plan_key, product_key) values');
out.push(E.PLANS.flatMap(p => p.products.map(k => `  (${q(p.key)}, ${q(k)})`)).join(',\n') + ';');

out.push('\ninsert into eco.permissions (key, description) values');
out.push(E.PERMISSIONS.map(p => `  (${q(p.key)}, ${q(p.description)})`).join(',\n'));
out.push('on conflict (key) do update set description = excluded.description;');

out.push('\ninsert into eco.roles (key, name, description) values');
out.push(E.ROLES.map(r => `  (${q(r.key)}, ${q(r.name)}, ${q(r.desc)})`).join(',\n'));
out.push('on conflict (key) do update set name = excluded.name, description = excluded.description;');

out.push('\ndelete from eco.role_permissions;');
out.push('insert into eco.role_permissions (role_key, permission_key) values');
out.push(E.ROLES.flatMap(r => r.perms.map(p => `  (${q(r.key)}, ${q(p)})`)).join(',\n') + ';');

out.push('\ncommit;\n');
const sql = out.join('\n');

const dir = path.join(__dirname, '..', 'supabase', 'migrations');
const base = path.join(dir, '20261214000200_eco_seed.sql');
const followUp = path.join(dir, '20261217000100_eco_products_status.sql');
const PRODUCTS_BLOCK = /\ninsert into eco\.products [\s\S]*?sort_order = excluded\.sort_order;\n/;
const productsSql = [
  '-- GENERATED oleh tools/gen-seed.js. Hanya memperbarui katalog produk (nama, tagline, status, urutan).',
  '-- Tidak menyentuh paket, langganan, anggota, atau data transaksi.',
  'begin;', sql.match(PRODUCTS_BLOCK)[0].trimEnd(), 'commit;', ''
].join('\n');

if (process.argv.includes('--check')) {
  const read = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  const rest = s => s.replace(PRODUCTS_BLOCK, '\n');
  const bad = [];
  if (rest(read(base)) !== rest(sql)) bad.push('paket/izin/role berbeda dari seed dasar: perlu migration baru');
  if (read(followUp) !== productsSql) bad.push('katalog produk berbeda: jalankan node tools/gen-seed.js');
  if (bad.length) { console.error('SEED TIDAK SINKRON: ' + bad.join('; ')); process.exit(1); }
  console.log('seed sinkron dengan packages/entitlements');
} else {
  fs.writeFileSync(followUp, productsSql);
  console.log('ditulis:', followUp);
}
