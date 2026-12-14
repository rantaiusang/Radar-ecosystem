#!/usr/bin/env node
// Menghasilkan supabase/migrations/20261214000200_eco_seed.sql dari packages/entitlements.
// Pakai:  node tools/gen-seed.js          (tulis file)
//         node tools/gen-seed.js --check  (gagal jika file di disk tidak sama dengan hasil generate)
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

const file = path.join(__dirname, '..', 'supabase', 'migrations', '20261214000200_eco_seed.sql');
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (cur !== sql) { console.error('SEED TIDAK SINKRON: jalankan node tools/gen-seed.js'); process.exit(1); }
  console.log('seed sinkron dengan packages/entitlements');
} else {
  fs.writeFileSync(file, sql);
  console.log('ditulis:', file);
}
