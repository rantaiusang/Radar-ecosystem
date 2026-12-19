
/*
 * RADAR EXPENSE
 * Expense Management System
 * File: portal/src/expense.js
 *
 * Produksi: data dibaca dan ditulis lewat adapter Supabase (expense*).
 * Tanpa adapter (build demo): data disimpan lokal di browser.
 */

(function (root) {
  'use strict';

  const KEY = 'radar.expense.v1';

  const DEFAULT_CATEGORIES = [
    { id: 'cat-1', name: 'Operasional', color: '#64748b' },
    { id: 'cat-2', name: 'Gaji dan SDM', color: '#2563eb' },
    { id: 'cat-3', name: 'Transportasi', color: '#0d9488' },
    { id: 'cat-4', name: 'Sewa dan Utilitas', color: '#9333ea' },
    { id: 'cat-5', name: 'Pembelian Barang', color: '#d97706' },
    { id: 'cat-6', name: 'Pemasaran', color: '#db2777' },
    { id: 'cat-7', name: 'Lainnya', color: '#64748b' }
  ];

  const $ = (selector, scope) =>
    (scope || document).querySelector(selector);

  const esc = value => String(value == null ? '' : value).replace(
    /[&<>"']/g,
    c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[c]
  );

  const id = prefix =>
    prefix + '-' + Date.now().toString(36) +
    '-' + Math.random().toString(36).slice(2, 8);

  const today = () => new Date().toISOString().slice(0, 10);

  const money = value => new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(Number(value || 0));

  const formatDate = value => {
    if (!value) return '-';
    return new Date(value + 'T00:00:00').toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  };

  const initialData = () => ({
    version: 1,
    categories: DEFAULT_CATEGORIES,
    vendors: [],
    transactions: [],
    budgets: [],
    recurring: [],
    audit: [],
    settings: {
      currency: 'IDR',
      approvalRequired: true,
      approvalLimit: 1000000
    }
  });

  let data = initialData();
  let host = null;
  let activePage = 'dashboard';
  let search = '';
  let filterStatus = 'all';
  let filterCategory = 'all';
  let notice = null;
  let remote = null; // { api, orgId } saat terhubung ke Supabase
  let loadError = '';
  let loading = false;
  let saving = false;

  function loadData() {
    try {
      const raw = root.localStorage.getItem(KEY);
      if (!raw) return;

      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 1) {
        data = {
          ...initialData(),
          ...parsed,
          categories: parsed.categories || DEFAULT_CATEGORIES,
          vendors: parsed.vendors || [],
          transactions: parsed.transactions || [],
          budgets: parsed.budgets || [],
          recurring: parsed.recurring || [],
          audit: parsed.audit || []
        };
      }
    } catch (error) {
      console.error('RADAR Expense: gagal membaca data lokal', error);
    }
  }

  function saveData() {
    try {
      root.localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (error) {
      showNotice('Penyimpanan browser gagal. Periksa kapasitas penyimpanan.', 'error');
      return false;
    }
  }

  async function reload() {
    const ctx = remote;
    const next = await ctx.api.expenseLoad(ctx.orgId);
    if (ctx !== remote) return; // organisasi sudah berganti
    data = next;
  }

  async function write(call, message) {
    if (saving) return;
    saving = true;
    try {
      await call(remote.api, remote.orgId);
      await reload();
      showNotice(message);
    } catch (error) {
      try { await reload(); } catch (_) { /* pesan galat asli tetap ditampilkan */ }
      showNotice(error.message === 'forbidden' ? 'Peran Anda tidak memiliki izin untuk tindakan ini.' : error.message, 'error');
    } finally {
      saving = false;
    }
  }

  function showNotice(message, type) {
    notice = { message, type: type || 'success' };
    render();
  }

  function audit(action, description, entityId) {
    data.audit.unshift({
      id: id('audit'),
      action,
      description,
      entity_id: entityId || null,
      created_at: new Date().toISOString()
    });

    data.audit = data.audit.slice(0, 500);
  }

  function categoryName(categoryId) {
    const item = data.categories.find(c => c.id === categoryId);
    return item ? item.name : 'Tidak berkategori';
  }

  function vendorName(vendorId) {
    const item = data.vendors.find(v => v.id === vendorId);
    return item ? item.name : '-';
  }

  function approvedExpenses() {
    return data.transactions.filter(t =>
      t.status === 'approved' || t.status === 'paid'
    );
  }

  function currentMonthTransactions() {
    const month = today().slice(0, 7);
    return data.transactions.filter(t => t.date.slice(0, 7) === month);
  }

  function totalAmount(items) {
    return items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  }

  function statusLabel(status) {
    return ({
      draft: 'Draft',
      void: 'Dibatalkan',
      pending: 'Menunggu persetujuan',
      approved: 'Disetujui',
      rejected: 'Ditolak',
      paid: 'Dibayar'
    })[status] || status;
  }

  function statusClass(status) {
    return ({
      pending: 'pending',
      approved: 'approved',
      rejected: 'rejected',
      paid: 'paid'
    })[status] || '';
  }

  function addTransaction(form) {
    const amount = Number(form.amount);

    if (!form.title.trim()) throw new Error('Nama pengeluaran wajib diisi.');
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Nominal pengeluaran harus lebih besar dari nol.');
    }
    if (!form.date) throw new Error('Tanggal wajib diisi.');
    if (!data.categories.some(c => c.id === form.category_id)) {
      throw new Error('Pilih kategori yang valid.');
    }

    if (remote) return write((api, org) => api.expenseCreate(org, {
      title: form.title.trim(), amount, date: form.date, category_id: form.category_id,
      vendor_id: form.vendor_id || null, payment_method: form.payment_method,
      description: (form.description || '').trim(), reference: (form.reference || '').trim()
    }), 'Pengeluaran disimpan dan diajukan.');

    const requiresApproval =
      data.settings.approvalRequired &&
      amount >= Number(data.settings.approvalLimit);

    const status = requiresApproval ? 'pending' : 'approved';

    const transaction = {
      id: id('exp'),
      title: form.title.trim(),
      amount,
      date: form.date,
      category_id: form.category_id,
      vendor_id: form.vendor_id || null,
      payment_method: form.payment_method || 'cash',
      description: (form.description || '').trim(),
      reference: (form.reference || '').trim(),
      status,
      created_at: new Date().toISOString(),
      approved_at: status === 'approved' ? new Date().toISOString() : null,
      paid_at: null,
      rejection_reason: null,
      source: 'manual'
    };

    data.transactions.unshift(transaction);
    audit('expense_created', 'Pengeluaran dibuat: ' + transaction.title, transaction.id);
    saveData();

    showNotice(
      status === 'pending'
        ? 'Pengeluaran berhasil diajukan dan menunggu persetujuan.'
        : 'Pengeluaran berhasil dicatat.',
      'success'
    );
  }

  function updateStatus(transactionId, nextStatus, reason) {
    const transaction = data.transactions.find(t => t.id === transactionId);
    if (!transaction) throw new Error('Transaksi tidak ditemukan.');
    if (transaction.status !== 'pending') {
      throw new Error('Hanya pengajuan yang menunggu persetujuan dapat diproses.');
    }

    if (!['approved', 'rejected'].includes(nextStatus)) {
      throw new Error('Status tidak valid.');
    }

    if (remote) return write((api, org) => api.expenseDecide(org, transactionId, nextStatus, reason), 'Status pengeluaran berhasil diperbarui.');

    transaction.status = nextStatus;
    transaction.approved_at = nextStatus === 'approved'
      ? new Date().toISOString()
      : null;
    transaction.rejection_reason = nextStatus === 'rejected'
      ? String(reason || 'Tidak ada keterangan').slice(0, 500)
      : null;

    audit(
      nextStatus === 'approved' ? 'expense_approved' : 'expense_rejected',
      transaction.title + ' — ' + statusLabel(nextStatus),
      transaction.id
    );

    saveData();
    showNotice('Status pengeluaran berhasil diperbarui.');
  }

  function markPaid(transactionId) {
    const transaction = data.transactions.find(t => t.id === transactionId);

    if (!transaction || transaction.status !== 'approved') {
      throw new Error('Hanya transaksi yang disetujui dapat ditandai dibayar.');
    }

    if (remote) return write((api, org) => api.expenseMarkPaid(org, transactionId), 'Pengeluaran ditandai sudah dibayar.');

    transaction.status = 'paid';
    transaction.paid_at = new Date().toISOString();

    audit('expense_paid', 'Pengeluaran dibayar: ' + transaction.title, transaction.id);
    saveData();
    showNotice('Pengeluaran ditandai sudah dibayar.');
  }

  function addCategory(form) {
    const name = form.name.trim();
    if (!name) throw new Error('Nama kategori wajib diisi.');

    if (data.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('Kategori sudah tersedia.');
    }

    if (remote) return write((api, org) => api.expenseAddCategory(org, name), 'Kategori berhasil ditambahkan.');

    data.categories.push({
      id: id('cat'),
      name,
      color: '#64748b'
    });

    audit('category_created', 'Kategori dibuat: ' + name);
    saveData();
    showNotice('Kategori berhasil ditambahkan.');
  }

  function addVendor(form) {
    const name = form.name.trim();
    if (!name) throw new Error('Nama vendor wajib diisi.');

    if (remote) return write((api, org) => api.expenseAddVendor(org, { name, contact: (form.contact || '').trim(), notes: (form.notes || '').trim() }), 'Vendor berhasil ditambahkan.');

    data.vendors.push({
      id: id('vendor'),
      name,
      contact: (form.contact || '').trim(),
      notes: (form.notes || '').trim(),
      created_at: new Date().toISOString()
    });

    audit('vendor_created', 'Vendor dibuat: ' + name);
    saveData();
    showNotice('Vendor berhasil ditambahkan.');
  }

  function addBudget(form) {
    const amount = Number(form.amount);

    if (!form.category_id) throw new Error('Pilih kategori.');
    if (!form.month) throw new Error('Pilih bulan anggaran.');
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Anggaran harus lebih besar dari nol.');
    }

    if (remote) return write((api, org) => api.expenseSaveBudget(org, { category_id: form.category_id, month: form.month, amount }), 'Anggaran berhasil disimpan.');

    const existing = data.budgets.find(b =>
      b.category_id === form.category_id && b.month === form.month
    );

    if (existing) {
      existing.amount = amount;
      audit('budget_updated', 'Anggaran diperbarui: ' + categoryName(form.category_id));
    } else {
      data.budgets.push({
        id: id('budget'),
        category_id: form.category_id,
        month: form.month,
        amount
      });
      audit('budget_created', 'Anggaran dibuat: ' + categoryName(form.category_id));
    }

    saveData();
    showNotice('Anggaran berhasil disimpan.');
  }

  function addRecurring(form) {
    const amount = Number(form.amount);

    if (!form.title.trim()) throw new Error('Nama pengeluaran rutin wajib diisi.');
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Nominal harus lebih besar dari nol.');
    }

    if (remote) return write((api, org) => api.expenseAddRecurring(org, {
      title: form.title.trim(), amount, category_id: form.category_id, frequency: form.frequency, next_date: form.next_date
    }), 'Pengeluaran rutin berhasil dibuat.');

    data.recurring.push({
      id: id('rec'),
      title: form.title.trim(),
      amount,
      category_id: form.category_id,
      frequency: form.frequency,
      next_date: form.next_date,
      active: true,
      created_at: new Date().toISOString()
    });

    audit('recurring_created', 'Pengeluaran rutin dibuat: ' + form.title);
    saveData();
    showNotice('Pengeluaran rutin berhasil dibuat.');
  }

  function deleteItem(collection, itemId, label) {
    const item = data[collection].find(x => x.id === itemId);
    if (!item) return;

    if (!root.confirm('Hapus ' + label + ' ini?')) return;

    data[collection] = data[collection].filter(x => x.id !== itemId);
    audit('item_deleted', label + ' dihapus: ' + (item.title || item.name || item.id));
    saveData();
    showNotice(label + ' berhasil dihapus.');
  }

  function exportCSV() {
    const rows = [
      ['Tanggal', 'Nama', 'Kategori', 'Vendor', 'Nominal', 'Status', 'Metode', 'Referensi']
    ];

    data.transactions.forEach(t => {
      rows.push([
        t.date,
        t.title,
        categoryName(t.category_id),
        vendorName(t.vendor_id),
        t.amount,
        statusLabel(t.status),
        t.payment_method,
        t.reference
      ]);
    });

    const csv = rows.map(row => row.map(value =>
      '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"'
    ).join(',')).join('\r\n');

    const blob = new Blob(['\uFEFF' + csv], {
      type: 'text/csv;charset=utf-8;'
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'radar-expense-' + today() + '.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  function styles() {
    return `
      <style>
        .re-app{color:var(--text,#172b42);font-family:inherit;width:100%}
        .re-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px}
        .re-title{font-size:24px;font-weight:800;margin:0}
        .re-sub{font-size:12px;color:var(--muted,#64748b);margin-top:5px}
        .re-layout{display:grid;grid-template-columns:205px minmax(0,1fr);gap:16px}
        .re-side,.re-card{background:var(--surface,#fff);border:1px solid var(--line,#e5ebf1);border-radius:14px}
        .re-side{padding:9px;height:max-content}
        .re-nav{display:flex;align-items:center;gap:10px;width:100%;padding:11px;border:0;border-radius:9px;background:transparent;color:inherit;text-align:left;font:inherit;font-size:13px;cursor:pointer;margin:2px 0}
        .re-nav.active{background:#eaf2ff;color:#1756a5;font-weight:750}
        .re-side .nm{display:none}
        .re-content{min-width:0}
        .re-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}
        .re-card{padding:15px;min-width:0}
        .re-label{font-size:12px;color:var(--muted,#64748b)}
        .re-value{font-size:21px;font-weight:800;margin-top:8px;overflow-wrap:anywhere}
        .re-card h3{font-size:15px;margin:0 0 14px;font-weight:750}
        .re-table-wrap{overflow-x:auto}
        .re-table{border-collapse:collapse;width:100%;font-size:12px}
        .re-table th,.re-table td{padding:11px 9px;text-align:left;border-bottom:1px solid var(--line,#e5ebf1);white-space:nowrap}
        .re-table th{background:#f8fafc;color:#64748b;font-weight:700}
        .re-right{text-align:right!important}
        .re-btn{border:1px solid var(--line,#dbe3ec);border-radius:9px;background:var(--surface,#fff);color:inherit;padding:9px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
        .re-btn.primary{background:#1756a5;color:white;border-color:#1756a5}
        .re-btn.danger{color:#b42318}
        .re-btn:disabled{opacity:.5;cursor:not-allowed}
        .re-actions{display:flex;gap:7px;flex-wrap:wrap}
        .re-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
        .re-field{display:flex;flex-direction:column;gap:6px;min-width:0}
        .re-field.full{grid-column:1/-1}
        .re-field label{font-size:12px;font-weight:700}
        .re-field input,.re-field select,.re-field textarea{width:100%;box-sizing:border-box;border:1px solid var(--line,#dbe3ec);border-radius:8px;padding:10px;background:var(--surface,#fff);color:inherit;font:inherit;font-size:13px;min-height:39px}
        .re-field textarea{min-height:75px;resize:vertical}
        .re-status{display:inline-block;padding:4px 8px;border-radius:20px;font-size:10px;font-weight:750;background:#f1f5f9;color:#475569}
        .re-status.pending{background:#fff4d6;color:#946200}
        .re-status.approved{background:#e6f5ed;color:#147a46}
        .re-status.paid{background:#e8efff;color:#1756a5}
        .re-status.rejected{background:#ffeded;color:#b42318}
        .re-notice{padding:11px 13px;border-radius:9px;font-size:12px;margin-bottom:13px}
        .re-notice.success{background:#e8f7ef;color:#147a46}
        .re-notice.error{background:#fff0f0;color:#a52c2c}
        .re-empty{text-align:center;padding:25px;color:#64748b;font-size:13px}
        .re-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
        .re-toolbar input,.re-toolbar select{min-height:37px;border:1px solid var(--line,#dbe3ec);border-radius:8px;padding:8px 10px;background:var(--surface,#fff);color:inherit;font:inherit;font-size:12px}
        .re-progress{height:7px;background:#edf1f5;border-radius:20px;overflow:hidden;margin-top:9px}
        .re-progress span{display:block;height:100%;background:#2563eb;border-radius:20px}
        .re-muted{font-size:11px;color:var(--muted,#64748b)}
        @media(max-width:760px){
          .re-layout{grid-template-columns:1fr}
          .re-side{padding:0;border:0;background:transparent}
          .re-side .nm{display:block;margin:0}
          .re-side .re-nav{display:none}
          .re-side:not(.has-menu){display:flex;overflow-x:auto;gap:3px;padding:9px;border:1px solid var(--line,#e5ebf1);background:var(--surface,#fff)}
          .re-side:not(.has-menu) .re-nav{display:flex;width:auto;white-space:nowrap}
          .re-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
          .re-value{font-size:17px}
        }
        @media(max-width:430px){.re-form{grid-template-columns:1fr}.re-field.full{grid-column:auto}}
      </style>`;
  }

  const NAV_ITEMS = [['dashboard', 'Dashboard', '▦', 'dashboard'], ['transactions', 'Pengeluaran', '▤', 'receipt'], ['approvals', 'Approval Center', '✓', 'check'],
    ['categories', 'Kategori', '◇', 'tag'], ['budgets', 'Anggaran', '◫', 'wallet'], ['vendors', 'Vendor', '♙', 'store'], ['recurring', 'Pengeluaran Rutin', '◷', 'repeat'],
    ['reports', 'Laporan', '▥', 'chart'], ['audit', 'Audit Logs', '◉', 'shield'], ['settings', 'Pengaturan', '⚙', 'gear']];
  // Desktop: sidebar vertikal (tetap). HP: dropdown bersama (RadarNavMenu) menggantikan baris yang harus digeser.
  function mobileMenu() {
    const NM = typeof window !== 'undefined' && window.RadarNavMenu;
    return NM ? NM.html({ id: 'nm-expense', label: 'Menu RADAR Expense', cls: 're-mobile-menu',
      items: NAV_ITEMS.map(([k, l, , ic]) => ({ key: k, label: l, icon: ic, data: { page: k }, active: activePage === k })) }) : '';
  }

  function nav(key, label, icon) {
    return `<button class="re-nav ${activePage === key ? 'active' : ''}" data-page="${key}">
      <span>${icon}</span>${label}</button>`;
  }

  function stat(label, value, note) {
    return `<div class="re-card"><div class="re-label">${label}</div>
      <div class="re-value">${value}</div><div class="re-muted">${note || ''}</div></div>`;
  }

  function dashboardPage() {
    const month = currentMonthTransactions();
    const approved = approvedExpenses();
    const pending = data.transactions.filter(t => t.status === 'pending');
    const paid = month.filter(t => t.status === 'paid');
    const thisMonthTotal = totalAmount(month.filter(t =>
      ['approved', 'paid'].includes(t.status)
    ));

    const grouped = {};
    approved.forEach(t => {
      grouped[t.category_id] = (grouped[t.category_id] || 0) + Number(t.amount);
    });

    const topCategories = Object.entries(grouped)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return `
      <div class="re-grid">
        ${stat('Pengeluaran bulan ini', money(thisMonthTotal), 'Transaksi disetujui dan dibayar')}
        ${stat('Menunggu persetujuan', money(totalAmount(pending)), pending.length + ' pengajuan')}
        ${stat('Sudah dibayar', money(totalAmount(paid)), paid.length + ' transaksi bulan ini')}
        ${stat('Total transaksi', data.transactions.length, 'Seluruh periode')}
      </div>

      <div class="re-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        <div class="re-card">
          <h3>Pengeluaran berdasarkan kategori</h3>
          ${topCategories.length ? topCategories.map(([cat, amount]) => {
            const max = topCategories[0][1] || 1;
            return `<div style="margin:12px 0">
              <div style="display:flex;justify-content:space-between;gap:8px;font-size:12px">
                <span>${esc(categoryName(cat))}</span><b>${money(amount)}</b>
              </div>
              <div class="re-progress"><span style="width:${Math.max(2, amount / max * 100)}%"></span></div>
            </div>`;
          }).join('') : '<div class="re-empty">Belum ada pengeluaran.</div>'}
        </div>
        <div class="re-card">
          <h3>Ringkasan kontrol</h3>
          <p class="re-label">Jumlah kategori</p><div class="re-value">${data.categories.length}</div>
          <hr style="border:0;border-top:1px solid var(--line,#e5ebf1);margin:14px 0">
          <p class="re-label">Anggaran terdaftar</p><div class="re-value">${data.budgets.length}</div>
          <hr style="border:0;border-top:1px solid var(--line,#e5ebf1);margin:14px 0">
          <p class="re-label">Pengeluaran rutin aktif</p>
          <div class="re-value">${data.recurring.filter(r => r.active).length}</div>
        </div>
      </div>

      <div class="re-card">
        <div class="re-head" style="margin-bottom:12px">
          <h3 style="margin:0">Transaksi terbaru</h3>
          <button class="re-btn" data-page="transactions">Lihat semua</button>
        </div>
        ${transactionTable(data.transactions.slice(0, 7))}
      </div>`;
  }

  function transactionTable(items) {
    if (!items.length) return '<div class="re-empty">Belum ada transaksi pengeluaran.</div>';

    return `<div class="re-table-wrap"><table class="re-table">
      <thead><tr><th>Tanggal</th><th>Pengeluaran</th><th>Kategori</th><th>Status</th><th class="re-right">Nominal</th><th></th></tr></thead>
      <tbody>${items.map(t => `<tr>
        <td>${formatDate(t.date)}</td>
        <td><b>${esc(t.title)}</b><div class="re-muted">${esc(vendorName(t.vendor_id))}</div></td>
        <td>${esc(categoryName(t.category_id))}</td>
        <td><span class="re-status ${statusClass(t.status)}">${statusLabel(t.status)}</span></td>
        <td class="re-right">${money(t.amount)}</td>
        <td>${t.status === 'approved' ? `<button class="re-btn" data-paid="${esc(t.id)}">Tandai dibayar</button>` : t.status === 'draft' && remote ? `<button class="re-btn" data-submit-draft="${esc(t.id)}">Ajukan</button>` : ''}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function transactionForm() {
    return `<div class="re-card">
      <h3>Catat pengeluaran baru</h3>
      <form class="re-form" data-form="transaction">
        <div class="re-field full"><label>Nama pengeluaran</label><input name="title" required maxlength="150" placeholder="Contoh: Pembelian bahan baku"></div>
        <div class="re-field"><label>Nominal (IDR)</label><input name="amount" type="number" min="1" step="1" required></div>
        <div class="re-field"><label>Tanggal</label><input name="date" type="date" value="${today()}" required></div>
        <div class="re-field"><label>Kategori</label><select name="category_id" required>
          ${data.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
        </select></div>
        <div class="re-field"><label>Vendor</label><select name="vendor_id">
          <option value="">Tanpa vendor</option>
          ${data.vendors.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}
        </select></div>
        <div class="re-field"><label>Metode pembayaran</label><select name="payment_method">
          <option value="cash">Tunai</option><option value="bank_transfer">Transfer bank</option>
          <option value="debit_card">Kartu debit</option><option value="credit_card">Kartu kredit</option>
          <option value="e_wallet">E-wallet</option><option value="other">Lainnya</option>
        </select></div>
        <div class="re-field"><label>Nomor referensi</label><input name="reference" maxlength="100" placeholder="Opsional"></div>
        <div class="re-field full"><label>Catatan</label><textarea name="description" maxlength="1000" placeholder="Keterangan tambahan"></textarea></div>
        <div class="re-field full"><button class="re-btn primary" type="submit">Simpan pengeluaran</button></div>
      </form>
      <p class="re-muted">Pengajuan yang memenuhi batas persetujuan akan masuk ke Approval Center.</p>
    </div>`;
  }

  function transactionsPage() {
    let items = data.transactions.filter(t => {
      const matchesSearch = !search ||
        (t.title + ' ' + t.reference + ' ' + categoryName(t.category_id))
          .toLowerCase().includes(search.toLowerCase());
      const matchesStatus = filterStatus === 'all' || t.status === filterStatus;
      const matchesCategory = filterCategory === 'all' || t.category_id === filterCategory;
      return matchesSearch && matchesStatus && matchesCategory;
    });

    return `${transactionForm()}
      <div class="re-card" style="margin-top:14px">
        <div class="re-head" style="margin-bottom:12px">
          <h3 style="margin:0">Semua pengeluaran</h3>
          <button class="re-btn" data-action="export">Ekspor CSV</button>
        </div>
        <div class="re-toolbar">
          <input data-search placeholder="Cari pengeluaran..." value="${esc(search)}">
          <select data-status>
            <option value="all">Semua status</option>
            ${['pending','approved','paid','rejected'].map(s => `<option value="${s}" ${filterStatus === s ? 'selected' : ''}>${statusLabel(s)}</option>`).join('')}
          </select>
          <select data-category>
            <option value="all">Semua kategori</option>
            ${data.categories.map(c => `<option value="${esc(c.id)}" ${filterCategory === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        ${transactionTable(items)}
      </div>`;
  }

  function approvalsPage() {
    const items = data.transactions.filter(t => t.status === 'pending');

    return `<div class="re-card">
      <h3>Approval Center</h3>
      <p class="re-muted">Pengajuan yang menunggu keputusan persetujuan.</p>
      ${items.length ? items.map(t => `<div style="padding:13px 0;border-bottom:1px solid var(--line,#e5ebf1)">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div><b>${esc(t.title)}</b><div class="re-muted">${formatDate(t.date)} · ${esc(categoryName(t.category_id))}</div></div>
          <b>${money(t.amount)}</b>
        </div>
        <p class="re-muted">${esc(t.description || 'Tidak ada catatan.')}</p>
        <div class="re-actions">
          <button class="re-btn primary" data-approve="${esc(t.id)}">Setujui</button>
          <button class="re-btn danger" data-reject="${esc(t.id)}">Tolak</button>
        </div>
      </div>`).join('') : '<div class="re-empty">Tidak ada pengajuan yang menunggu persetujuan.</div>'}
    </div>`;
  }

  function categoriesPage() {
    return `<div class="re-card" style="margin-bottom:14px">
      <h3>Tambah kategori</h3>
      <form class="re-form" data-form="category">
        <div class="re-field"><label>Nama kategori</label><input name="name" required maxlength="80" placeholder="Contoh: Internet"></div>
        <div class="re-field" style="justify-content:end"><button class="re-btn primary" type="submit">Tambah kategori</button></div>
      </form>
    </div>
    <div class="re-card"><h3>Daftar kategori</h3>
      <div class="re-table-wrap"><table class="re-table">
        <thead><tr><th>Nama kategori</th><th>Jumlah transaksi</th></tr></thead>
        <tbody>${data.categories.map(c => `<tr>
          <td>${esc(c.name)}</td>
          <td>${data.transactions.filter(t => t.category_id === c.id).length}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
  }

  function budgetsPage() {
    const month = today().slice(0, 7);

    return `<div class="re-card" style="margin-bottom:14px">
      <h3>Atur anggaran</h3>
      <form class="re-form" data-form="budget">
        <div class="re-field"><label>Kategori</label><select name="category_id" required>
          ${data.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
        </select></div>
        <div class="re-field"><label>Bulan</label><input name="month" type="month" value="${month}" required></div>
        <div class="re-field"><label>Batas anggaran (IDR)</label><input name="amount" type="number" min="1" required></div>
        <div class="re-field" style="justify-content:end"><button class="re-btn primary" type="submit">Simpan anggaran</button></div>
      </form>
    </div>
    <div class="re-card"><h3>Realisasi anggaran</h3>
      ${data.budgets.length ? data.budgets.map(b => {
        const spent = totalAmount(data.transactions.filter(t =>
          t.category_id === b.category_id &&
          t.date.slice(0, 7) === b.month &&
          ['approved', 'paid'].includes(t.status)
        ));
        const pct = b.amount ? spent / b.amount * 100 : 0;
        return `<div style="margin:15px 0">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px">
            <b>${esc(categoryName(b.category_id))} · ${esc(b.month)}</b>
            <span>${money(spent)} / ${money(b.amount)}</span>
          </div>
          <div class="re-progress"><span style="width:${Math.min(100, pct)}%;background:${pct > 100 ? '#dc2626' : '#2563eb'}"></span></div>
          <div class="re-muted">${pct.toFixed(1)}% terpakai ${pct > 100 ? '· Melebihi anggaran' : ''}</div>
        </div>`;
      }).join('') : '<div class="re-empty">Belum ada anggaran.</div>'}
    </div>`;
  }

  function vendorsPage() {
    return `<div class="re-card" style="margin-bottom:14px">
      <h3>Tambah vendor</h3>
      <form class="re-form" data-form="vendor">
        <div class="re-field"><label>Nama vendor</label><input name="name" required maxlength="120"></div>
        <div class="re-field"><label>Kontak</label><input name="contact" maxlength="120"></div>
        <div class="re-field full"><label>Catatan</label><input name="notes" maxlength="500"></div>
        <div class="re-field full"><button class="re-btn primary" type="submit">Simpan vendor</button></div>
      </form>
    </div>
    <div class="re-card"><h3>Daftar vendor</h3>
      ${data.vendors.length ? `<div class="re-table-wrap"><table class="re-table">
        <thead><tr><th>Vendor</th><th>Kontak</th><th>Transaksi</th></tr></thead>
        <tbody>${data.vendors.map(v => `<tr>
          <td>${esc(v.name)}</td><td>${esc(v.contact || '-')}</td>
          <td>${data.transactions.filter(t => t.vendor_id === v.id).length}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="re-empty">Belum ada vendor.</div>'}
    </div>`;
  }

  function recurringPage() {
    return `<div class="re-card" style="margin-bottom:14px">
      <h3>Tambah pengeluaran rutin</h3>
      <form class="re-form" data-form="recurring">
        <div class="re-field full"><label>Nama pengeluaran</label><input name="title" required maxlength="120" placeholder="Contoh: Langganan internet"></div>
        <div class="re-field"><label>Nominal</label><input name="amount" type="number" min="1" required></div>
        <div class="re-field"><label>Kategori</label><select name="category_id">
          ${data.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
        </select></div>
        <div class="re-field"><label>Frekuensi</label><select name="frequency">
          <option value="monthly">Bulanan</option><option value="weekly">Mingguan</option><option value="yearly">Tahunan</option>
        </select></div>
        <div class="re-field"><label>Jadwal berikutnya</label><input name="next_date" type="date" value="${today()}" required></div>
        <div class="re-field full"><button class="re-btn primary" type="submit">Simpan jadwal</button></div>
      </form>
    </div>
    <div class="re-card"><h3>Pengeluaran rutin</h3>
      ${data.recurring.length ? data.recurring.map(r => `<div style="padding:12px 0;border-bottom:1px solid var(--line,#e5ebf1)">
        <b>${esc(r.title)}</b> · ${money(r.amount)}
        <div class="re-muted">${esc(categoryName(r.category_id))} · ${esc(r.frequency)} · Berikutnya ${formatDate(r.next_date)}</div>
        <span class="re-status ${r.active ? 'approved' : ''}">${r.active ? 'Aktif' : 'Nonaktif'}</span>
        <button class="re-btn" data-toggle-recurring="${esc(r.id)}">${r.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
      </div>`).join('') : '<div class="re-empty">Belum ada jadwal rutin.</div>'}
      <p class="re-muted">Versi awal hanya menyimpan jadwal. Pembuatan transaksi otomatis akan ditambahkan pada tahap berikutnya.</p>
    </div>`;
  }

  function reportsPage() {
    const approved = approvedExpenses();
    const categories = data.categories.map(c => ({
      name: c.name,
      total: totalAmount(approved.filter(t => t.category_id === c.id))
    })).filter(c => c.total > 0).sort((a, b) => b.total - a.total);

    const total = totalAmount(approved);

    return `<div class="re-card">
      <div class="re-head">
        <h3 style="margin:0">Laporan pengeluaran</h3>
        <button class="re-btn" data-action="export">Ekspor CSV</button>
      </div>
      <div class="re-grid">
        ${stat('Total disetujui/dibayar', money(total), 'Seluruh periode')}
        ${stat('Transaksi', approved.length, 'Pengeluaran valid')}
        ${stat('Menunggu', data.transactions.filter(t => t.status === 'pending').length, 'Pengajuan')}
        ${stat('Ditolak', data.transactions.filter(t => t.status === 'rejected').length, 'Pengajuan')}
      </div>
      <h3>Rincian per kategori</h3>
      ${categories.length ? `<div class="re-table-wrap"><table class="re-table">
        <thead><tr><th>Kategori</th><th class="re-right">Total</th><th class="re-right">Proporsi</th></tr></thead>
        <tbody>${categories.map(c => `<tr><td>${esc(c.name)}</td>
          <td class="re-right">${money(c.total)}</td>
          <td class="re-right">${total ? (c.total / total * 100).toFixed(1) : '0'}%</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="re-empty">Belum ada data laporan.</div>'}
    </div>`;
  }

  function auditPage() {
    return `<div class="re-card"><h3>Audit aktivitas</h3>
      ${data.audit.length ? `<div class="re-table-wrap"><table class="re-table">
        <thead><tr><th>Waktu</th><th>Aktivitas</th><th>Keterangan</th></tr></thead>
        <tbody>${data.audit.map(a => `<tr>
          <td>${new Date(a.created_at).toLocaleString('id-ID')}</td>
          <td>${esc(a.action)}</td><td>${esc(a.description)}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<div class="re-empty">Belum ada aktivitas.</div>'}
    </div>`;
  }

  function settingsPage() {
    return `<div class="re-card"><h3>Pengaturan Expense</h3>
      <form class="re-form" data-form="settings">
        <div class="re-field">
          <label>Batas persetujuan (IDR)</label>
          <input name="approvalLimit" type="number" min="1" value="${Number(data.settings.approvalLimit)}" required>
        </div>
        <div class="re-field">
          <label>Persetujuan otomatis</label>
          <select name="approvalRequired">
            <option value="true" ${data.settings.approvalRequired ? 'selected' : ''}>Wajib persetujuan di atas batas</option>
            <option value="false" ${!data.settings.approvalRequired ? 'selected' : ''}>Tidak wajib persetujuan</option>
          </select>
        </div>
        <div class="re-field full"><button class="re-btn primary" type="submit">Simpan pengaturan</button></div>
      </form>
      ${remote ? (hasLocalData() ? `<hr style="border:0;border-top:1px solid var(--line,#e5ebf1);margin:18px 0">
      <h3>Data lama di browser ini</h3>
      <p class="re-muted">Catatan versi lokal tetap tersimpan dan tidak diimpor otomatis ke database.</p>
      <div class="re-actions"><button class="re-btn" data-action="export-local">Ekspor data lama (CSV)</button></div>` : '') : `      <hr style="border:0;border-top:1px solid var(--line,#e5ebf1);margin:18px 0">
      <h3>Data pengembangan lokal</h3>
      <p class="re-muted">Data saat ini tersimpan pada browser dan belum tersinkronisasi antarperangkat.</p>
      <div class="re-actions">
        <button class="re-btn" data-action="export">Ekspor transaksi CSV</button>
        <button class="re-btn danger" data-action="reset">Reset seluruh data lokal</button>
      </div>`}
    </div>`;
  }

  function hasLocalData() {
    try { return !!root.localStorage.getItem(KEY); } catch (_) { return false; }
  }

  function content() {
    switch (activePage) {
      case 'transactions': return transactionsPage();
      case 'approvals': return approvalsPage();
      case 'categories': return categoriesPage();
      case 'budgets': return budgetsPage();
      case 'vendors': return vendorsPage();
      case 'recurring': return recurringPage();
      case 'reports': return reportsPage();
      case 'audit': return auditPage();
      case 'settings': return settingsPage();
      default: return dashboardPage();
    }
  }

  function render() {
    if (!host) return;

    if (remote && (loading || loadError)) {
      host.innerHTML = `${styles()}<section class="re-app"><h2 class="re-title">RADAR Expense</h2>${loading
        ? '<div class="re-card re-empty">Memuat data pengeluaran…</div>'
        : `<div class="re-notice error">Data pengeluaran tidak dapat dimuat: ${esc(loadError)}</div><button class="re-btn" data-retry>Coba lagi</button>`}</section>`;
      return;
    }

    host.innerHTML = `
      ${styles()}
      <section class="re-app">
        <header class="re-head">
          <div>
            <h2 class="re-title">RADAR Expense</h2>
            <div class="re-sub">Every Expense Under Control.</div>
          </div>
          <span class="re-status approved">EXPENSE MANAGEMENT</span>
        </header>

        ${notice ? `<div class="re-notice ${esc(notice.type)}">${esc(notice.message)}</div>` : ''}

        <div class="re-layout">
          <aside class="re-side${mobileMenu() ? ' has-menu' : ''}">
            ${mobileMenu()}
            ${NAV_ITEMS.map(([k, l, g]) => nav(k, l, g)).join('')}
          </aside>
          <main class="re-content">${content()}</main>
        </div>
        <p class="re-muted" style="margin-top:15px">
          ${remote ? 'RADAR Expense · Terhubung ke database organisasi' : 'RADAR Expense · Mode demo · Data lokal browser'}
        </p>
      </section>`;
  }

  function handleForm(form) {
    const values = Object.fromEntries(new FormData(form).entries());

    switch (form.dataset.form) {
      case 'transaction': return addTransaction(values);
      case 'category': return addCategory(values);
      case 'vendor': return addVendor(values);
      case 'budget': return addBudget(values);
      case 'recurring': return addRecurring(values);
      case 'settings':
        if (remote) return write((api, org) => api.expenseSaveSettings(org, {
          approvalLimit: Number(values.approvalLimit), approvalRequired: values.approvalRequired === 'true'
        }), 'Pengaturan berhasil disimpan.');
        data.settings.approvalLimit = Number(values.approvalLimit);
        data.settings.approvalRequired = values.approvalRequired === 'true';
        audit('settings_updated', 'Pengaturan Expense diperbarui');
        saveData();
        return showNotice('Pengaturan berhasil disimpan.');
      default: return;
    }
  }

  function bind() {
    host.addEventListener('click', event => {
      const page = event.target.closest('[data-page]');
      if (page) {
        activePage = page.dataset.page;
        notice = null;
        render();
        return;
      }

      const approve = event.target.closest('[data-approve]');
      if (approve) {
        try { updateStatus(approve.dataset.approve, 'approved'); }
        catch (e) { showNotice(e.message, 'error'); }
        return;
      }

      const reject = event.target.closest('[data-reject]');
      if (reject) {
        const reason = root.prompt('Alasan penolakan pengeluaran:');
        if (reason === null) return;
        try { updateStatus(reject.dataset.reject, 'rejected', reason); }
        catch (e) { showNotice(e.message, 'error'); }
        return;
      }

      const paid = event.target.closest('[data-paid]');
      if (paid) {
        try { markPaid(paid.dataset.paid); }
        catch (e) { showNotice(e.message, 'error'); }
        return;
      }

      const draft = event.target.closest('[data-submit-draft]');
      if (draft && remote) {
        write((api, org) => api.expenseSubmit(org, draft.dataset.submitDraft), 'Pengeluaran diajukan.');
        return;
      }

      if (event.target.closest('[data-retry]')) { open(); return; }

      const recurring = event.target.closest('[data-toggle-recurring]');
      if (recurring) {
        const item = data.recurring.find(r => r.id === recurring.dataset.toggleRecurring);
        if (item && remote) {
          write((api, org) => api.expenseSetRecurring(org, item.id, !item.active), 'Status pengeluaran rutin diperbarui.');
        } else if (item) {
          item.active = !item.active;
          audit('recurring_toggled', item.title + ' ' + (item.active ? 'diaktifkan' : 'dinonaktifkan'));
          saveData();
          showNotice('Status pengeluaran rutin diperbarui.');
        }
        return;
      }

      const action = event.target.closest('[data-action]');
      if (!action) return;

      if (action.dataset.action === 'export') exportCSV();

      if (action.dataset.action === 'export-local') {
        if (!root.confirm('Data lama di browser ini tidak terikat akun dan bisa berasal dari pengguna lain. Lanjutkan ekspor?')) return;
        const current = data;
        data = initialData();
        loadData();
        exportCSV();
        data = current;
      }

      if (action.dataset.action === 'reset') {
        if (!root.confirm('PERINGATAN: Hapus seluruh data RADAR Expense lokal di browser ini?')) return;
        data = initialData();
        saveData();
        activePage = 'dashboard';
        showNotice('Data lokal telah direset.');
      }
    });

    host.addEventListener('submit', event => {
      const form = event.target.closest('form[data-form]');
      if (!form) return;

      event.preventDefault();

      try {
        handleForm(form);
      } catch (error) {
        showNotice(error.message || 'Terjadi kesalahan.', 'error');
      }
    });

    host.addEventListener('change', event => {
      if (event.target.matches('[data-status]')) {
        filterStatus = event.target.value;
        render();
      }
      if (event.target.matches('[data-category]')) {
        filterCategory = event.target.value;
        render();
      }
    });

    host.addEventListener('input', event => {
      if (event.target.matches('[data-search]')) {
        const cursor = event.target.selectionStart;
        search = event.target.value;
        const position = cursor;
        render();
        const input = $('[data-search]', host);
        if (input) {
          input.focus();
          input.setSelectionRange(position, position);
        }
      }
    });
  }

  async function open() {
    const ctx = remote;
    loading = true; loadError = ''; render();
    try { await reload(); }
    catch (error) { if (ctx === remote) loadError = error.message || String(error); }
    if (ctx !== remote) return;
    loading = false; render();
  }

  function mount(element, options) {
    if (!element) throw new Error('RADAR Expense: elemen mount tidak ditemukan.');

    host = typeof element === 'string' ? $(element) : element;
    if (!host) throw new Error('RADAR Expense: selector tidak ditemukan.');

    remote = options && options.adapter && typeof options.adapter.expenseLoad === 'function'
      ? { api: options.adapter, orgId: options.orgId } : null;
    data = initialData();
    activePage = 'dashboard'; search = ''; filterStatus = 'all'; filterCategory = 'all';
    notice = null; loadError = ''; loading = false; saving = false;
    bind();
    if (remote) open(); else { loadData(); render(); }

    return api;
  }

  function getData() {
    return JSON.parse(JSON.stringify(data));
  }

  function clearLocalData() {
    if (!root.confirm('Hapus seluruh data lokal RADAR Expense?')) return;
    data = initialData();
    saveData();
    activePage = 'dashboard';
    render();
  }

  const api = Object.freeze({
    mount,
    refresh: render,
    getData,
    clearLocalData,
    version: '1.0.0-dev'
  });

  root.RadarExpense = api;

})(typeof window !== 'undefined' ? window : this);
