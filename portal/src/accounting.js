
/*
 * RADAR ACCOUNTING
 * Internal module for RADAR Business Ecosystem.
 *
 * File: portal/src/accounting.js
 *
 * Requires:
 *   window.RadarData
 *
 * Adapter methods required:
 *   accountingListAccounts(orgId)
 *   accountingListPeriods(orgId)
 *   accountingListJournals(orgId)
 *   accountingCreateAccount(orgId, data)
 *   accountingCreatePeriod(orgId, data)
 *   accountingCreateJournal(orgId, data)
 *   accountingAddJournalLine(orgId, journalId, data)
 *   accountingPostJournal(orgId, journalId)
 *   accountingGetLedger(orgId, accountId, from, to)
 *   accountingGetTrialBalance(orgId, from, to)
 *   accountingGetProfitLoss(orgId, from, to)
 *   accountingGetBalanceSheet(orgId, date)
 */

(function (root) {
  'use strict';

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

  const money = value => new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(Number(value || 0));

  const number = value => new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2
  }).format(Number(value || 0));

  const date = value => {
    if (!value) return '-';
    return new Date(value + 'T00:00:00').toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  };

  const TYPES = {
    asset: 'Aset',
    liability: 'Kewajiban',
    equity: 'Modal',
    revenue: 'Pendapatan',
    expense: 'Beban'
  };

  const state = {
    orgId: null,
    root: null,
    page: 'dashboard',
    accounts: [],
    periods: [],
    journals: [],
    ledger: [],
    report: null,
    loading: false,
    error: '',
    success: '',
    selectedAccount: '',
    from: '',
    to: '',
    busy: false
  };

  function adapter() {
    const D = root.RadarData;
    if (!D) throw new Error('radar_data_unavailable');
    return D;
  }

  function method(name) {
    const D = adapter();
    if (typeof D[name] !== 'function') {
      throw new Error('accounting_adapter_missing:' + name);
    }
    return D[name].bind(D);
  }

  function notify(message, type) {
    state.success = type === 'success' ? message : '';
    state.error = type === 'error' ? message : '';
  }

  function formatError(error) {
    const code = String(error && error.message || error || '');

    const messages = {
      forbidden: 'Anda tidak memiliki izin untuk tindakan ini.',
      authentication_required: 'Silakan login kembali.',
      accounting_journal_unbalanced: 'Total debit dan kredit belum seimbang.',
      accounting_journal_requires_two_lines: 'Jurnal harus memiliki minimal dua baris.',
      accounting_journal_not_draft: 'Jurnal bukan berstatus draft.',
      accounting_period_closed: 'Periode pembukuan sudah ditutup.',
      accounting_journal_date_outside_period: 'Tanggal jurnal di luar periode pembukuan.',
      accounting_journal_locked: 'Jurnal sudah diposting atau dikunci.',
      accounting_journal_not_found: 'Jurnal tidak ditemukan.',
      accounting_adapter_missing: 'Fungsi adapter Accounting belum tersedia.'
    };

    for (const key of Object.keys(messages)) {
      if (code.includes(key)) return messages[key];
    }

    return code || 'Terjadi kesalahan. Silakan coba lagi.';
  }

  async function load() {
    state.loading = true;
    state.error = '';
    render();

    try {
      const [accounts, periods, journals] = await Promise.all([
        method('accountingListAccounts')(state.orgId),
        method('accountingListPeriods')(state.orgId),
        method('accountingListJournals')(state.orgId)
      ]);

      state.accounts = Array.isArray(accounts) ? accounts : [];
      state.periods = Array.isArray(periods) ? periods : [];
      state.journals = Array.isArray(journals) ? journals : [];
    } catch (error) {
      state.error = formatError(error);
    } finally {
      state.loading = false;
      render();
    }
  }

  function navItem(key, label, icon) {
    return `
      <button type="button"
        class="ra-nav ${state.page === key ? 'active' : ''}"
        data-page="${key}">
        <span>${icon}</span>
        <span>${label}</span>
      </button>`;
  }

  const NAV_ITEMS = [['dashboard', 'Ringkasan', '▦', 'dashboard'], ['accounts', 'Daftar Akun', '▤', 'list'], ['periods', 'Periode', '◷', 'calendar'],
    ['journals', 'Jurnal Umum', '⇄', 'swap'], ['ledger', 'Buku Besar', '▥', 'book'], ['reports', 'Laporan Keuangan', '▧', 'chart']];
  // Desktop: sidebar vertikal (tetap). HP: dropdown bersama (RadarNavMenu) menggantikan baris yang harus digeser.
  function mobileMenu() {
    const NM = typeof window !== 'undefined' && window.RadarNavMenu;
    return NM ? NM.html({ id: 'nm-accounting', label: 'Menu RADAR Accounting', cls: 'ra-mobile-menu',
      items: NAV_ITEMS.map(([k, l, , ic]) => ({ key: k, label: l, icon: ic, data: { page: k }, active: state.page === k })) }) : '';
  }

  function shell(content) {
    return `
      <section class="radar-accounting">
        <style>
          .radar-accounting {
            color:var(--text,#172b42);
            font-family:inherit;
            width:100%;
          }
          .ra-header {
            display:flex;align-items:center;justify-content:space-between;
            gap:12px;flex-wrap:wrap;margin-bottom:20px;
          }
          .ra-title {font-size:23px;font-weight:750;margin:0}
          .ra-subtitle {font-size:13px;color:var(--muted,#64748b);margin-top:5px}
          .ra-badge {
            display:inline-flex;padding:5px 10px;border-radius:20px;
            font-size:11px;font-weight:700;background:#e8f7ef;color:#147a46;
          }
          .ra-layout {
            display:grid;grid-template-columns:205px minmax(0,1fr);gap:18px;
          }
          .ra-sidebar,.ra-card {
            background:var(--surface,#fff);
            border:1px solid var(--line,#e5ebf1);
            border-radius:14px;
          }
          .ra-sidebar {padding:9px;height:max-content}
          .ra-nav {
            width:100%;border:0;background:transparent;color:inherit;
            display:flex;gap:10px;align-items:center;text-align:left;
            padding:11px 12px;border-radius:9px;cursor:pointer;
            font:inherit;font-size:13px;margin:2px 0;
          }
          .ra-nav.active {background:#eaf2ff;color:#1756a5;font-weight:700}
          .ra-sidebar .nm {display:none}
          .ra-content {min-width:0}
          .ra-grid {
            display:grid;grid-template-columns:repeat(4,minmax(0,1fr));
            gap:12px;margin-bottom:16px;
          }
          .ra-card {padding:16px;min-width:0}
          .ra-stat-label {font-size:12px;color:var(--muted,#64748b)}
          .ra-stat-value {font-size:21px;font-weight:750;margin-top:8px;overflow-wrap:anywhere}
          .ra-card-title {font-size:15px;font-weight:700;margin:0 0 13px}
          .ra-table-wrap {overflow:auto}
          .ra-table {width:100%;border-collapse:collapse;font-size:12px}
          .ra-table th,.ra-table td {
            padding:11px 10px;border-bottom:1px solid var(--line,#e5ebf1);
            text-align:left;white-space:nowrap;
          }
          .ra-table th {color:var(--muted,#64748b);font-weight:650;background:#f8fafc}
          .ra-right {text-align:right!important}
          .ra-muted {color:var(--muted,#64748b)}
          .ra-btn {
            border:1px solid var(--line,#dbe3ec);border-radius:9px;
            padding:9px 13px;background:#fff;color:inherit;
            cursor:pointer;font:inherit;font-size:12px;font-weight:650;
          }
          .ra-btn.primary {background:#1756a5;border-color:#1756a5;color:#fff}
          .ra-btn:disabled {opacity:.5;cursor:not-allowed}
          .ra-actions {display:flex;gap:8px;flex-wrap:wrap}
          .ra-form {
            display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
            gap:12px;margin-bottom:16px;
          }
          .ra-field {display:flex;flex-direction:column;gap:6px}
          .ra-field.full {grid-column:1/-1}
          .ra-field label {font-size:12px;font-weight:650}
          .ra-field input,.ra-field select {
            width:100%;box-sizing:border-box;min-height:39px;
            border:1px solid var(--line,#dbe3ec);border-radius:8px;
            padding:8px 10px;background:var(--surface,#fff);color:inherit;
            font:inherit;font-size:13px;
          }
          .ra-message {
            padding:11px 13px;border-radius:9px;font-size:12px;
            margin-bottom:13px;
          }
          .ra-error {background:#fff0f0;color:#a52c2c}
          .ra-success {background:#eaf8ef;color:#167346}
          .ra-empty {padding:24px;text-align:center;color:var(--muted,#64748b);font-size:13px}
          .ra-section-head {
            display:flex;justify-content:space-between;align-items:center;
            flex-wrap:wrap;gap:10px;margin-bottom:13px;
          }
          .ra-status {
            display:inline-flex;padding:4px 8px;border-radius:20px;
            font-size:10px;font-weight:700;background:#f1f5f9;color:#475569;
          }
          .ra-status.posted {background:#e8f7ef;color:#147a46}
          .ra-status.draft {background:#fff7e6;color:#946200}
          @media(max-width:760px) {
            .ra-layout {grid-template-columns:1fr}
            .ra-sidebar .nm {display:block}
            .ra-sidebar {padding:0;border:0;background:transparent}
            .ra-sidebar .ra-nav {display:none}
            .ra-sidebar:not(.has-menu) {display:flex;overflow-x:auto;gap:3px;padding:9px;border:1px solid var(--line,#e5ebf1);background:var(--surface,#fff)}
            .ra-sidebar:not(.has-menu) .ra-nav {display:flex;width:auto;white-space:nowrap}
            .ra-sidebar .nm {margin:0}
            .ra-grid {grid-template-columns:repeat(2,minmax(0,1fr))}
            .ra-stat-value {font-size:17px}
          }
          @media(max-width:430px) {
            .ra-form {grid-template-columns:1fr}
            .ra-field.full {grid-column:auto}
          }
        </style>

        <div class="ra-header">
          <div>
            <h2 class="ra-title">RADAR Accounting</h2>
            <div class="ra-subtitle">Pusat pengelolaan dan laporan keuangan organisasi.</div>
          </div>
          <span class="ra-badge">ACCOUNTING</span>
        </div>

        ${state.error ? `<div class="ra-message ra-error">${esc(state.error)}</div>` : ''}
        ${state.success ? `<div class="ra-message ra-success">${esc(state.success)}</div>` : ''}

        <div class="ra-layout">
          <aside class="ra-sidebar${mobileMenu() ? ' has-menu' : ''}">
            ${mobileMenu()}
            ${NAV_ITEMS.map(([k, l, g]) => navItem(k, l, g)).join('')}
          </aside>
          <main class="ra-content">${content}</main>
        </div>
      </section>`;
  }

  function stat(label, value, note) {
    return `
      <div class="ra-card">
        <div class="ra-stat-label">${label}</div>
        <div class="ra-stat-value">${value}</div>
        <div class="ra-stat-label" style="margin-top:6px">${note || ''}</div>
      </div>`;
  }

  function dashboard() {
    const posted = state.journals.filter(j => j.status === 'posted');
    const drafts = state.journals.filter(j => j.status === 'draft');
    const debit = posted.reduce((n, j) => n + Number(j.total_debit || 0), 0);
    const credit = posted.reduce((n, j) => n + Number(j.total_credit || 0), 0);

    return `
      <div class="ra-grid">
        ${stat('Total akun', number(state.accounts.length), 'Chart of Accounts')}
        ${stat('Jurnal diposting', number(posted.length), 'Transaksi tercatat')}
        ${stat('Jurnal draft', number(drafts.length), 'Menunggu posting')}
        ${stat('Total debit', money(debit), 'Jurnal posted')}
      </div>

      <div class="ra-card" style="margin-bottom:14px">
        <h3 class="ra-card-title">Ringkasan pembukuan</h3>
        <div class="ra-grid" style="margin:0">
          ${stat('Total kredit', money(credit), 'Jurnal posted')}
          ${stat('Periode terbuka', number(state.periods.filter(p => p.status === 'open').length), 'Periode aktif')}
          ${stat('Periode ditutup', number(state.periods.filter(p => p.status === 'closed').length), 'Arsip pembukuan')}
          ${stat('Selisih debit/kredit', money(debit - credit), 'Harus nol')}
        </div>
      </div>

      <div class="ra-card">
        <div class="ra-section-head">
          <h3 class="ra-card-title" style="margin:0">Jurnal terbaru</h3>
          <button class="ra-btn" data-page="journals">Lihat semua</button>
        </div>
        ${journalTable(state.journals.slice(0, 8))}
      </div>`;
  }

  function journalTable(rows) {
    if (!rows.length) return '<div class="ra-empty">Belum ada jurnal. Buat jurnal pertama organisasi Anda.</div>';

    return `
      <div class="ra-table-wrap">
        <table class="ra-table">
          <thead><tr>
            <th>Nomor</th><th>Tanggal</th><th>Deskripsi</th>
            <th>Status</th><th class="ra-right">Debit</th>
          </tr></thead>
          <tbody>
            ${rows.map(j => `
              <tr>
                <td>${esc(j.journal_number)}</td>
                <td>${date(j.journal_date)}</td>
                <td>${esc(j.description)}</td>
                <td><span class="ra-status ${esc(j.status)}">${esc(j.status)}</span></td>
                <td class="ra-right">${money(j.total_debit)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  function accountsPage() {
    return `
      <div class="ra-card" style="margin-bottom:14px">
        <div class="ra-section-head">
          <h3 class="ra-card-title" style="margin:0">Tambah akun</h3>
        </div>
        <form class="ra-form" data-form="account">
          <div class="ra-field">
            <label>Kode akun</label>
            <input name="code" required maxlength="30" placeholder="Contoh: 1101">
          </div>
          <div class="ra-field">
            <label>Nama akun</label>
            <input name="name" required maxlength="120" placeholder="Contoh: Kas">
          </div>
          <div class="ra-field">
            <label>Kelompok akun</label>
            <select name="account_type" required>
              ${Object.entries(TYPES).map(([k,v]) => `<option value="${k}">${v}</option>`).join('')}
            </select>
          </div>
          <div class="ra-field">
            <label>Saldo normal</label>
            <select name="normal_balance" required>
              <option value="debit">Debit</option>
              <option value="credit">Kredit</option>
            </select>
          </div>
          <div class="ra-field full">
            <label>Keterangan</label>
            <input name="description" maxlength="500" placeholder="Opsional">
          </div>
          <div class="ra-field full">
            <button class="ra-btn primary" type="submit">Simpan akun</button>
          </div>
        </form>
      </div>

      <div class="ra-card">
        <h3 class="ra-card-title">Chart of Accounts</h3>
        <div class="ra-table-wrap">
          <table class="ra-table">
            <thead><tr><th>Kode</th><th>Nama akun</th><th>Kelompok</th><th>Saldo normal</th><th>Status</th></tr></thead>
            <tbody>
              ${state.accounts.length ? state.accounts.map(a => `
                <tr>
                  <td>${esc(a.code)}</td>
                  <td>${esc(a.name)}</td>
                  <td>${esc(TYPES[a.account_type] || a.account_type)}</td>
                  <td>${esc(a.normal_balance)}</td>
                  <td>${a.is_active ? 'Aktif' : 'Nonaktif'}</td>
                </tr>`).join('') : '<tr><td colspan="5" class="ra-empty">Belum ada akun.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function periodsPage() {
    return `
      <div class="ra-card" style="margin-bottom:14px">
        <h3 class="ra-card-title">Buat periode pembukuan</h3>
        <form class="ra-form" data-form="period">
          <div class="ra-field full">
            <label>Nama periode</label>
            <input name="name" required placeholder="Contoh: Januari 2027">
          </div>
          <div class="ra-field">
            <label>Tanggal mulai</label>
            <input name="start_date" type="date" required>
          </div>
          <div class="ra-field">
            <label>Tanggal selesai</label>
            <input name="end_date" type="date" required>
          </div>
          <div class="ra-field full">
            <button class="ra-btn primary" type="submit">Buat periode</button>
          </div>
        </form>
      </div>
      <div class="ra-card">
        <h3 class="ra-card-title">Daftar periode</h3>
        <div class="ra-table-wrap">
          <table class="ra-table">
            <thead><tr><th>Nama</th><th>Mulai</th><th>Selesai</th><th>Status</th></tr></thead>
            <tbody>
              ${state.periods.length ? state.periods.map(p => `
                <tr>
                  <td>${esc(p.name)}</td><td>${date(p.start_date)}</td>
                  <td>${date(p.end_date)}</td><td>${esc(p.status)}</td>
                </tr>`).join('') : '<tr><td colspan="4" class="ra-empty">Belum ada periode.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function journalsPage() {
    const activePeriods = state.periods.filter(p => p.status === 'open');
    const activeAccounts = state.accounts.filter(a => a.is_active !== false);

    return `
      <div class="ra-card" style="margin-bottom:14px">
        <h3 class="ra-card-title">Buat jurnal umum</h3>
        ${!activePeriods.length ? '<div class="ra-message ra-error">Buat periode pembukuan terbuka terlebih dahulu.</div>' : ''}
        ${activeAccounts.length < 2 ? '<div class="ra-message ra-error">Minimal dua akun aktif diperlukan untuk membuat jurnal.</div>' : ''}
        <form class="ra-form" data-form="journal">
          <div class="ra-field">
            <label>Nomor jurnal</label>
            <input name="journal_number" required placeholder="JU-2027-0001">
          </div>
          <div class="ra-field">
            <label>Tanggal jurnal</label>
            <input name="journal_date" type="date" required>
          </div>
          <div class="ra-field full">
            <label>Periode</label>
            <select name="period_id" required>
              ${activePeriods.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="ra-field full">
            <label>Deskripsi</label>
            <input name="description" required maxlength="500" placeholder="Keterangan transaksi">
          </div>
          <div class="ra-field">
            <label>Akun debit</label>
            <select name="debit_account" required>
              ${activeAccounts.map(a => `<option value="${esc(a.id)}">${esc(a.code)} — ${esc(a.name)}</option>`).join('')}
            </select>
          </div>
          <div class="ra-field">
            <label>Akun kredit</label>
            <select name="credit_account" required>
              ${activeAccounts.map(a => `<option value="${esc(a.id)}">${esc(a.code)} — ${esc(a.name)}</option>`).join('')}
            </select>
          </div>
          <div class="ra-field">
            <label>Nominal (IDR)</label>
            <input name="amount" type="number" min="1" step="0.01" required placeholder="100000">
          </div>
          <div class="ra-field">
            <label>Keterangan baris</label>
            <input name="line_description" maxlength="250" placeholder="Opsional">
          </div>
          <div class="ra-field full">
            <button class="ra-btn primary" type="submit"
              ${!activePeriods.length || activeAccounts.length < 2 ? 'disabled' : ''}>
              Simpan jurnal draft
            </button>
          </div>
        </form>
        <p class="ra-muted" style="font-size:11px">
          Jurnal disimpan sebagai draft. Periksa kembali sebelum melakukan posting.
        </p>
      </div>
      <div class="ra-card">
        <h3 class="ra-card-title">Daftar jurnal</h3>
        ${journalTable(state.journals)}
        ${state.journals.some(j => j.status === 'draft') ? `
          <div class="ra-actions" style="margin-top:14px">
            ${state.journals.filter(j => j.status === 'draft').map(j => `
              <button class="ra-btn primary" data-post="${esc(j.id)}">
                Posting ${esc(j.journal_number)}
              </button>`).join('')}
          </div>` : ''}
      </div>`;
  }

  function ledgerPage() {
    return `
      <div class="ra-card" style="margin-bottom:14px">
        <h3 class="ra-card-title">Buku besar</h3>
        <form class="ra-form" data-form="ledger">
          <div class="ra-field full">
            <label>Pilih akun</label>
            <select name="account_id" required>
              <option value="">Pilih akun</option>
              ${state.accounts.map(a => `<option value="${esc(a.id)}" ${state.selectedAccount === a.id ? 'selected' : ''}>${esc(a.code)} — ${esc(a.name)}</option>`).join('')}
            </select>
          </div>
          <div class="ra-field">
            <label>Dari tanggal</label>
            <input name="from" type="date" value="${esc(state.from)}">
          </div>
          <div class="ra-field">
            <label>Sampai tanggal</label>
            <input name="to" type="date" value="${esc(state.to)}">
          </div>
          <div class="ra-field full">
            <button class="ra-btn primary" type="submit">Tampilkan buku besar</button>
          </div>
        </form>
      </div>
      <div class="ra-card">
        <h3 class="ra-card-title">Mutasi akun</h3>
        <div class="ra-table-wrap">
          <table class="ra-table">
            <thead><tr><th>Tanggal</th><th>Jurnal</th><th>Keterangan</th><th class="ra-right">Debit</th><th class="ra-right">Kredit</th></tr></thead>
            <tbody>
              ${state.ledger.length ? state.ledger.map(l => `
                <tr>
                  <td>${date(l.journal_date)}</td>
                  <td>${esc(l.journal_number)}</td>
                  <td>${esc(l.description || l.line_description || '')}</td>
                  <td class="ra-right">${money(l.debit)}</td>
                  <td class="ra-right">${money(l.credit)}</td>
                </tr>`).join('') : '<tr><td colspan="5" class="ra-empty">Pilih akun untuk melihat mutasi.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function reportsPage() {
    return `
      <div class="ra-card">
        <h3 class="ra-card-title">Laporan keuangan</h3>
        <form class="ra-form" data-form="reports">
          <div class="ra-field">
            <label>Dari tanggal</label>
            <input name="from" type="date" value="${esc(state.from)}">
          </div>
          <div class="ra-field">
            <label>Sampai tanggal</label>
            <input name="to" type="date" value="${esc(state.to)}">
          </div>
          <div class="ra-field full">
            <button class="ra-btn primary" type="submit">Buat laporan</button>
          </div>
        </form>
        <div class="ra-actions">
          <button class="ra-btn" data-report="trial">Neraca saldo</button>
          <button class="ra-btn" data-report="profit">Laba rugi</button>
          <button class="ra-btn" data-report="balance">Neraca</button>
        </div>
      </div>
      <div class="ra-card" style="margin-top:14px">
        <h3 class="ra-card-title">Hasil laporan</h3>
        ${renderReport(state.report)}
      </div>`;
  }

  function renderReport(report) {
    if (!report) return '<div class="ra-empty">Pilih jenis laporan untuk menampilkan data.</div>';

    if (Array.isArray(report)) {
      if (!report.length) return '<div class="ra-empty">Tidak ada data laporan.</div>';
      const keys = Object.keys(report[0]);
      return `
        <div class="ra-table-wrap"><table class="ra-table">
          <thead><tr>${keys.map(k => `<th>${esc(k)}</th>`).join('')}</tr></thead>
          <tbody>${report.map(row => `<tr>${keys.map(k => `<td>${esc(row[k])}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>`;
    }

    return `<pre style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px">${esc(JSON.stringify(report, null, 2))}</pre>`;
  }

  function pageContent() {
    if (state.loading) return '<div class="ra-card ra-empty">Memuat data Accounting...</div>';

    switch (state.page) {
      case 'accounts': return accountsPage();
      case 'periods': return periodsPage();
      case 'journals': return journalsPage();
      case 'ledger': return ledgerPage();
      case 'reports': return reportsPage();
      default: return dashboard();
    }
  }

  function render() {
    if (!state.root) return;
    state.root.innerHTML = shell(pageContent());
  }

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  async function submit(form) {
    const data = formData(form);
    state.busy = true;

    try {
      if (form.dataset.form === 'account') {
        if (!data.code.trim() || !data.name.trim()) throw new Error('Kode dan nama akun wajib diisi.');

        await method('accountingCreateAccount')(state.orgId, {
          code: data.code.trim(),
          name: data.name.trim(),
          account_type: data.account_type,
          normal_balance: data.normal_balance,
          description: data.description.trim() || null
        });

        notify('Akun berhasil dibuat.', 'success');
      }

      if (form.dataset.form === 'period') {
        if (data.end_date < data.start_date) throw new Error('Tanggal selesai tidak boleh sebelum tanggal mulai.');

        await method('accountingCreatePeriod')(state.orgId, {
          name: data.name.trim(),
          start_date: data.start_date,
          end_date: data.end_date
        });

        notify('Periode pembukuan berhasil dibuat.', 'success');
      }

      if (form.dataset.form === 'journal') {
        const amount = Number(data.amount);

        if (!Number.isFinite(amount) || amount <= 0) throw new Error('Nominal jurnal harus lebih besar dari nol.');
        if (data.debit_account === data.credit_account) throw new Error('Akun debit dan kredit tidak boleh sama.');

        const journalId = await method('accountingCreateJournal')(state.orgId, {
          period_id: data.period_id,
          journal_number: data.journal_number.trim(),
          journal_date: data.journal_date,
          description: data.description.trim()
        });

        await method('accountingAddJournalLine')(state.orgId, journalId, {
          account_id: data.debit_account,
          debit: amount,
          credit: 0,
          description: data.line_description || null,
          line_order: 1
        });

        await method('accountingAddJournalLine')(state.orgId, journalId, {
          account_id: data.credit_account,
          debit: 0,
          credit: amount,
          description: data.line_description || null,
          line_order: 2
        });

        notify('Jurnal draft berhasil disimpan. Silakan periksa sebelum posting.', 'success');
      }

      if (form.dataset.form === 'ledger') {
        state.selectedAccount = data.account_id;
        state.from = data.from;
        state.to = data.to;
        state.ledger = await method('accountingGetLedger')(
          state.orgId, data.account_id, data.from || null, data.to || null
        );
      }

      if (form.dataset.form === 'reports') {
        state.from = data.from;
        state.to = data.to;
        notify('Periode laporan diperbarui.', 'success');
      }

      await load();
    } catch (error) {
      notify(formatError(error), 'error');
      render();
    } finally {
      state.busy = false;
    }
  }

  async function postJournal(id) {
    if (!root.confirm('Posting jurnal ini? Jurnal yang sudah diposting akan terkunci.')) return;

    try {
      await method('accountingPostJournal')(state.orgId, id);
      notify('Jurnal berhasil diposting.', 'success');
      await load();
    } catch (error) {
      notify(formatError(error), 'error');
      render();
    }
  }

  async function makeReport(type) {
    try {
      if (type === 'trial') {
        state.report = await method('accountingGetTrialBalance')(
          state.orgId, state.from || null, state.to || null
        );
      } else if (type === 'profit') {
        state.report = await method('accountingGetProfitLoss')(
          state.orgId, state.from || null, state.to || null
        );
      } else if (type === 'balance') {
        state.report = await method('accountingGetBalanceSheet')(
          state.orgId, state.to || null
        );
      }
      render();
    } catch (error) {
      notify(formatError(error), 'error');
      render();
    }
  }

  function bind() {
    if (!state.root || state.root.dataset.accountingBound === '1') return;
    state.root.dataset.accountingBound = '1';

    state.root.addEventListener('click', async event => {
      const nav = event.target.closest('[data-page]');
      if (nav) {
        state.page = nav.dataset.page;
        state.error = '';
        state.success = '';
        render();
        return;
      }

      const post = event.target.closest('[data-post]');
      if (post) {
        await postJournal(post.dataset.post);
        return;
      }

      const report = event.target.closest('[data-report]');
      if (report) await makeReport(report.dataset.report);
    });

    state.root.addEventListener('submit', async event => {
      const form = event.target.closest('form[data-form]');
      if (!form) return;
      event.preventDefault();
      if (state.busy) return;
      await submit(form);
    });
  }

  async function mount(element, orgId) {
    if (!element) throw new Error('accounting_mount_element_required');
    if (!orgId) throw new Error('accounting_org_id_required');

    state.root = element;
    state.orgId = orgId;
    state.page = 'dashboard';
    state.error = '';
    state.success = '';
    // Jangan bawa data organisasi sebelumnya.
    Object.assign(state, { accounts: [], periods: [], journals: [], ledger: [], report: null, selectedAccount: '', from: '', to: '' });

    bind();
    await load();
  }

  async function refresh() {
    if (!state.orgId) throw new Error('accounting_not_mounted');
    await load();
  }

  root.RadarAccounting = Object.freeze({
    mount,
    refresh,
    getState() {
      return {
        orgId: state.orgId,
        page: state.page,
        accounts: state.accounts.length,
        periods: state.periods.length,
        journals: state.journals.length
      };
    }
  });

})(typeof window !== 'undefined' ? window : this);
