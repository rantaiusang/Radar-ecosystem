
cd ~/Radar-ecosystem

cp portal/build.js portal/build.js.backup

cat > portal/build.js <<'EOF'
#!/usr/bin/env node
// Build portal RADAR Business Ecosystem dengan Supabase.
// Tidak memasukkan adapter demo ke dalam build produksi.

const fs = require('fs');
const path = require('path');

const r = p => fs.readFileSync(path.join(__dirname, p), 'utf8');

const js = [
  r('../packages/entitlements/index.js'),
  r('src/config.js'),
  r('src/adapter-supabase.js'),
  r('src/app.js')
].join('\n;\n');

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
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
</head>
<body>
<div id="root"><noscript>Portal memerlukan JavaScript.</noscript></div>
<script>
${js.replace(/<\\/script/gi, '<\\\\/script')}
</script>
</body>
</html>`;

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), html);

console.log(
  'Build berhasil:',
  path.join('portal', 'dist', 'index.html'),
  (html.length / 1024).toFixed(1) + ' KB'
);
EOF

node portal/build.js
