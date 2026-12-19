// Build portal RADAR Business Ecosystem dengan Supabase.
// Tidak memasukkan adapter demo ke dalam build produksi.
// Setiap modul ditaruh di <script> TERPISAH: satu file rusak tidak mematikan modul lain,
// dan skrip pelindung di awal menampilkan pesan jelas (bukan halaman kosong) bila ada modul yang gagal.

const fs = require('fs');
const path = require('path');

const r = p => fs.readFileSync(path.join(__dirname, p), 'utf8');
const safe = code => code.replace(/<\/script/gi, '<\\/script');

const MODULES = [
  ['entitlements', '../packages/entitlements/index.js'],
  ['config', 'src/config.js'],
  ['navmenu', 'src/nav-menu.js'],
  ['adapter-supabase', 'src/adapter-supabase.js'],
  ['nota', 'src/nota.js'],
  ['accounting', 'src/accounting.js'],
  ['expense', 'src/expense.js'],
  ['inventory', 'src/inventory.js'],
  ['purchasing', 'src/purchasing.js'],
  ['pos', 'src/pos.js'],
  ['tax', 'src/tax.js'],
  ['sign', 'src/sign.js'],
  ['pricing', 'src/billing-pricing.js'],
  ['app', 'src/app.js']
];
// Mode demo hanya dimasukkan bila anon key belum diisi. Build produksi tetap tanpa adapter demo.
if (!/supabaseAnonKey\s*:\s*['\"][^'\"]+/.test(r('src/config.js'))) {
  MODULES.splice(2, 0, ['adapter-mock', 'src/adapter-mock.js']);
}

const guard = `
window.__mods = {}; window.__errs = []; window.__radarAppReady = false;
window.addEventListener('error', function (e) { window.__errs.push((e.message || 'error') + (e.lineno ? ' (baris ' + e.lineno + ')' : '')); });
window.addEventListener('unhandledrejection', function (e) { window.__errs.push('promise: ' + ((e.reason && e.reason.message) || e.reason)); });
window.__radarFallback = function () {
  var root = document.getElementById('root');
  if (!root || root.innerHTML.replace(/<noscript[\\s\\S]*?<\\/noscript>/g, '').trim().length) return;
  var missing = ${JSON.stringify(MODULES.map(m => m[0]))}.filter(function (m) { return !window.__mods[m]; });
  root.textContent = '';
  var box = document.createElement('div'); box.setAttribute('role', 'alert');
  box.style.cssText = 'max-width:560px;margin:10vh auto;padding:20px;font:15px/1.5 system-ui,sans-serif;border:1px solid #f5a623;border-radius:12px;background:#fff8e6;color:#3b2a00';
  var h = document.createElement('h2'); h.textContent = 'Portal RADAR gagal dimuat'; h.style.margin = '0 0 8px'; box.appendChild(h);
  var p = document.createElement('p'); p.textContent = missing.length ? 'Modul yang tidak termuat: ' + missing.join(', ') + '. File tersebut kemungkinan rusak atau terpotong saat diunggah.' : 'Terjadi kesalahan saat memulai aplikasi.'; box.appendChild(p);
  if (window.__errs.length) { var pre = document.createElement('pre'); pre.style.cssText = 'white-space:pre-wrap;font-size:12px;background:#fff;padding:8px;border-radius:8px'; pre.textContent = window.__errs.slice(0, 5).join('\\n'); box.appendChild(pre); }
  var b = document.createElement('button'); b.textContent = 'Muat ulang'; b.onclick = function () { location.reload(); }; b.style.cssText = 'padding:8px 16px;border-radius:8px;border:0;background:#161a24;color:#fff;font:inherit'; box.appendChild(b);
  root.appendChild(box);
};
window.addEventListener('load', function () { setTimeout(window.__radarFallback, 10000); });
`;

const scripts = MODULES.map(([name, file]) =>
  `<script data-mod="${name}">\n${safe(r(file))}\n;window.__mods[${JSON.stringify(name)}] = true;\n</script>`).join('\n');

const html = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#f5f7fa">
<title>RADAR Business Ecosystem</title>
<meta name="description" content="Satu ekosistem untuk mengelola operasional bisnis RADAR.">
<style>
${r('src/styles.css')}
.hide-d{display:inline}
@media(min-width:900px){.top .brand{display:none!important}}
</style>
<script>${guard}</script>
<!-- supabase-js dimuat secara terkontrol oleh RadarBoot; hindari pemuatan async ganda. -->
</head>
<body>
<div id="root"><noscript>Portal memerlukan JavaScript.</noscript></div>
${scripts}
</body>
</html>`;

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), html);

console.log('Build berhasil:', path.join('portal', 'dist', 'index.html'), (html.length / 1024).toFixed(1) + ' KB');
