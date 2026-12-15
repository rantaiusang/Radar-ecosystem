#!/usr/bin/env node
// Menggabungkan portal menjadi satu file portal/dist/index.html (tanpa dependency, tanpa jaringan).
const fs = require('fs'), path = require('path');
const r = p => fs.readFileSync(path.join(__dirname, p), 'utf8');
const js = [r('../packages/entitlements/index.js'), r('src/config.js'), r('src/adapter-mock.js'), r('src/adapter-supabase.js'), r('src/app.js')].join('\n;\n');
const html = `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#06070c"><title>RADAR Business Ecosystem — Portal (prototipe)</title>
<meta name="claude:search" content="Prototipe portal SaaS untuk RADAR Business Ecosystem: satu akun, dashboard, katalog produk bisnis (nota, akuntansi, kasir, stok, CRM, HR, pajak, ERP), manajemen organisasi, anggota dan role, serta langganan. Memakai data contoh. Tampilan gelap futuristik bergaya Web3, mobile-first. Mirip dashboard SaaS seperti Odoo atau Mekari.">
<style>${r('src/styles.css')}
.hide-d{display:inline}@media(min-width:900px){.top .brand{display:none!important}}</style></head>
<body><div id="root"><noscript>Portal memerlukan JavaScript.</noscript></div>
<script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'index.html'), html);
console.log('dist/index.html', (html.length / 1024).toFixed(1) + ' KB');
