// Komponen dropdown navigasi modul: markup, penandaan aktif, escape HTML, dan data-* untuk handler lama.
const test = require('node:test'), assert = require('node:assert/strict');
const NM = require('../portal/src/nav-menu.js');
const items = [{ key: 'a', label: 'Ringkasan', icon: 'dashboard', data: { n: 'sub', s: 'a' }, active: false }, { key: 'b', label: 'Barang <b>', icon: 'box', data: { n: 'sub', s: 'b' }, active: true }];
test('html: menu aktif jadi label tombol dan aria-current, data-* diteruskan apa adanya', () => {
  const h = NM.html({ id: 'nm-x', label: 'Menu X', items });
  assert.match(h, /class="nm-cur">Barang &lt;b&gt;</); assert.equal((h.match(/aria-current="page"/g) || []).length, 1);
  assert.match(h, /data-n="sub" data-s="a"/); assert.match(h, /aria-haspopup="menu"/); assert.match(h, /aria-expanded="false"/); assert.match(h, /<div class="nm-menu"[^>]* hidden>/);
  assert.equal((h.match(/class="nm-item"/g) || []).length, 2);
});
test('html: tanpa item menghasilkan string kosong; ikon tak dikenal tidak merusak', () => {
  assert.equal(NM.html({ items: [] }), '');
  assert.match(NM.html({ id: 'q', items: [{ label: 'X', icon: 'tidak-ada' }] }), /<circle/);
});
test('semua ikon yang dipakai modul tersedia', () => {
  const fs = require('fs'), used = new Set();
  for (const f of ['nota', 'inventory', 'purchasing', 'accounting', 'expense']) {
    const src = fs.readFileSync(__dirname + '/../portal/src/' + f + '.js', 'utf8');
    for (const m of src.matchAll(/(?:icon:\s*|'\]?,\s*'|\b\w+:\s*)'(dashboard|filePlus|clock|chart|gear|cart|plusCircle|box|inbox|store|swap|clipboard|warehouse|book|list|calendar|receipt|check|tag|wallet|repeat|shield)'/g)) used.add(m[1]);
  }
  for (const i of used) assert.ok(NM.icons.includes(i), i);
});
