/*
 * RADAR SIGN — modul tanda tangan elektronik internal.
 * Alur: unggah PDF → pilih penandatangan (berurutan) → kirim → tiap penandatangan
 * menandatangani (ketik / gambar + persetujuan) → dokumen selesai → unduh + sertifikat audit.
 * Penegakan akses ada di database (RLS + RPC eco.sign_*); kode ini hanya tampilan.
 * Bukan tanda tangan digital bersertifikat (PSrE); PDF asli tidak diubah.
 */
(function (root) {
  'use strict';

  const D = () => root.RadarData;
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = d => d ? new Date(d).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

  const STATUS = {
    draft: ['Draf', ''], pending: ['Menunggu tanda tangan', 'warn'],
    completed: ['Selesai', 'live'], cancelled: ['Dibatalkan', 'bad']
  };
  const EVENT = { created: 'Dokumen dibuat', sent: 'Dikirim untuk ditandatangani', signed: 'Ditandatangani', completed: 'Semua pihak selesai menandatangani', cancelled: 'Dibatalkan' };
  const ERR = {
    pdf_only: 'Hanya berkas PDF yang dapat diunggah.', file_too_large: 'Ukuran PDF maksimal 20 MB.',
    invalid_document_title: 'Judul dokumen wajib diisi.', invalid_document_file: 'Pilih berkas PDF terlebih dahulu.',
    invalid_sign_recipients: 'Penandatangan tidak valid. Pilih minimal satu anggota aktif organisasi.',
    document_not_draft: 'Dokumen sudah dikirim atau dibatalkan.', document_not_pending: 'Dokumen tidak sedang menunggu tanda tangan.',
    already_signed: 'Anda sudah menandatangani dokumen ini.', forbidden: 'Anda tidak memiliki izin untuk tindakan ini.',
    signing_order_violation: 'Belum giliran Anda: penandatangan sebelumnya belum selesai.',
    invalid_signed_name: 'Ketik nama lengkap Anda.', invalid_signature_image: 'Gambar tanda tangan Anda terlebih dahulu.',
    invalid_consent_text: 'Persetujuan wajib dicentang.', document_not_found: 'Dokumen tidak ditemukan.',
    legacy_mode: 'Organisasi ini belum memakai mode ekosistem. Radar Sign belum dapat digunakan.',
    sign_record_is_immutable: 'Catatan tanda tangan tidak dapat diubah.'
  };
  const msg = e => { const m = (e && e.message) || String(e || ''); return ERR[m] || m; };

  const S = { orgId: null, user: null, members: [], docs: [], recips: [], view: 'list', cur: null, busy: false, error: '', note: '' };
  let pad = null;

  const el = () => document.getElementById('radar-sign-root');

  async function load(orgId) {
    if (S.orgId !== orgId) { S.view = 'list'; S.cur = null; }
    S.orgId = orgId; S.error = ''; S.note = '';
    try {
      if (!D() || D().mode !== 'supabase') throw new Error('RADAR SIGN memerlukan koneksi Supabase aktif. Mode demo tidak mendukung tanda tangan.');
      const [user, org, docs, recips] = await Promise.all([
        D().getSession(), D().getOrg(orgId), D().signListDocuments(orgId), D().signListRecipients(orgId)
      ]);
      S.user = user; S.members = (org && org.members || []).filter(m => m.status !== 'inactive');
      S.docs = docs || []; S.recips = recips || [];
      if (S.view === 'detail' && S.cur) await loadDetail(S.cur.doc.id, true);
    } catch (e) { S.error = msg(e); }
    render();
  }

  async function loadDetail(id, silent) {
    const [doc, recipients, events, signatures] = await Promise.all([
      D().signGetDocument(S.orgId, id), D().signGetRecipients(S.orgId, id),
      D().signGetEvents(S.orgId, id), D().signGetSignatures(S.orgId, id)
    ]);
    S.cur = { doc, recipients: recipients || [], events: events || [], signatures: signatures || [] };
    S.view = 'detail';
    if (!silent) render();
  }

  const badge = st => { const [t, c] = STATUS[st] || [st, '']; return `<span class="badge ${c}">${esc(t)}</span>`; };
  const progress = id => { const r = S.recips.filter(x => x.document_id === id); return r.length ? r.filter(x => x.status === 'signed').length + '/' + r.length : '—'; };
  const myTurn = (doc, rs) => {
    if (!S.user || doc.status !== 'pending') return null;
    const mine = rs.find(r => r.user_id === S.user.id && r.status === 'pending');
    if (!mine) return null;
    return rs.some(r => r.signing_order < mine.signing_order && r.status !== 'signed') ? null : mine;
  };
  const memberLabel = m => m.name && m.name !== String(m.user_id).slice(0, 8) ? m.name : (m.email || ('Anggota ' + String(m.user_id).slice(0, 8)));

  function render() {
    const host = el(); if (!host) return;
    const err = S.error ? `<div class="notice warn" role="alert">${esc(S.error)}</div>` : '';
    const note = S.note ? `<div class="notice info" role="status">${esc(S.note)}</div>` : '';
    const head = `<div class="page-head"><div><span class="badge live">RADAR SIGN</span><h1>Tanda tangan dokumen</h1><p>Kirim PDF untuk ditandatangani secara berurutan dan simpan jejak audit yang tidak dapat diubah.</p></div></div>`;
    let body;
    if (S.view === 'new') body = newView();
    else if (S.view === 'detail' && S.cur) body = detailView();
    else body = listView();
    host.innerHTML = head + err + note + body;
    if (S.view === 'detail') initPad();
  }

  function listView() {
    if (S.error && !S.docs.length) return '';
    const waiting = S.docs.filter(d => d.status === 'pending' && myTurn(d, S.recips.filter(r => r.document_id === d.id)));
    const rows = S.docs.map(d => `<tr><td><strong>${esc(d.title)}</strong></td><td>${badge(d.status)}</td><td>${progress(d.id)}</td><td>${fmt(d.created_at)}</td><td><button class="btn sm" data-sign="open" data-id="${d.id}">Buka</button></td></tr>`).join('');
    return `${waiting.length ? `<section class="card stack"><h2>Menunggu tanda tangan Anda</h2>${waiting.map(d => `<div class="row between wrap" style="gap:8px"><span>${esc(d.title)}</span><button class="btn primary sm" data-sign="open" data-id="${d.id}">Tanda tangani</button></div>`).join('')}</section>` : ''}
    <section class="card stack"><div class="row between wrap" style="gap:8px"><h2>Dokumen</h2><button class="btn primary sm" data-sign="new">+ Dokumen baru</button></div>
    ${S.docs.length ? `<div style="overflow:auto"><table class="table" style="width:100%;border-collapse:collapse"><thead><tr><th>Judul</th><th>Status</th><th>Selesai</th><th>Dibuat</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">Belum ada dokumen. Unggah PDF pertama Anda untuk mulai.</p>'}</section>
    <div class="notice info">Tanda tangan elektronik di sini bersifat internal (ketik atau gambar, dengan persetujuan dan catatan waktu). Bukan tanda tangan digital bersertifikat dan tidak mengubah isi PDF.</div>`;
  }

  function newView() {
    return `<form class="card stack" data-sign-form="new"><h2>Dokumen baru</h2>
      <div class="field"><label>Judul dokumen</label><input class="input" name="title" required maxlength="200" placeholder="Perjanjian kerja sama"></div>
      <div class="field"><label>Keterangan (opsional)</label><textarea class="input" name="description" rows="3" maxlength="2000" style="padding:10px 14px"></textarea></div>
      <div class="field"><label>Berkas PDF (maks. 20 MB)</label><input class="input" type="file" name="file" accept="application/pdf" required style="padding:10px 14px"></div>
      <div class="row wrap" style="gap:8px"><button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Mengunggah…' : 'Simpan sebagai draf'}</button><button class="btn" type="button" data-sign="back">Batal</button></div></form>`;
  }

  function detailView() {
    const { doc, recipients, events, signatures } = S.cur;
    const canManage = S.user && (doc.created_by === S.user.id || S.user.isMasterAdmin || S.members.some(m => m.user_id === S.user.id && ['owner', 'org_admin'].includes(m.role_key)));
    const mine = myTurn(doc, recipients);
    let action = '';
    if (doc.status === 'draft' && canManage) action = sendForm();
    if (mine) action = signPanel(mine);
    const rec = recipients.length ? `<div style="overflow:auto"><table class="table" style="width:100%;border-collapse:collapse"><thead><tr><th>Urutan</th><th>Penandatangan</th><th>Status</th><th>Waktu</th></tr></thead><tbody>${recipients.map(r => `<tr><td>${r.signing_order}</td><td>${esc(r.name || r.email || String(r.user_id).slice(0, 8))}${r.user_id === (S.user && S.user.id) ? ' <span class="badge plan">Anda</span>' : ''}</td><td>${r.status === 'signed' ? '<span class="badge live">Sudah menandatangani</span>' : '<span class="badge warn">Menunggu</span>'}</td><td>${fmt(r.signed_at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Belum ada penandatangan.</p>';
    const tl = events.map(e => `<li style="margin:6px 0"><strong>${esc(EVENT[e.event_type] || e.event_type)}</strong> <span class="muted">· ${fmt(e.created_at)}</span></li>`).join('');
    return `<section class="card stack"><div class="row between wrap" style="gap:8px"><div><h2 style="margin:0">${esc(doc.title)}</h2>${doc.description ? `<p class="muted" style="margin-top:4px">${esc(doc.description)}</p>` : ''}</div>${badge(doc.status)}</div>
      ${doc.document_sha256 ? `<p class="faint" style="font-size:.78rem;word-break:break-all">SHA-256 dokumen: ${esc(doc.document_sha256)}</p>` : ''}
      <div class="row wrap" style="gap:8px"><button class="btn sm" data-sign="view" data-id="${doc.id}">Lihat PDF</button>
      ${doc.status === 'completed' ? `<button class="btn sm" data-sign="download" data-id="${doc.id}">Unduh PDF</button><button class="btn primary sm" data-sign="cert">Sertifikat penandatanganan</button>` : ''}
      ${canManage && ['draft', 'pending'].includes(doc.status) ? `<button class="btn sm" data-sign="cancel" data-id="${doc.id}" style="color:var(--red)">Batalkan dokumen</button>` : ''}
      <button class="btn ghost sm" data-sign="back">← Kembali</button></div></section>
      ${action}
      <section class="card stack"><h2>Penandatangan</h2>${rec}</section>
      <section class="card stack"><h2>Jejak audit</h2><ul style="list-style:none;padding:0;margin:0">${tl}</ul></section>`;
  }

  function sendForm() {
    const list = S.members.map(m => `<label class="row" style="gap:10px;padding:6px 0"><input type="checkbox" name="u" value="${esc(m.user_id)}" data-label="${esc(memberLabel(m))}" data-email="${esc(m.email || '')}"><span style="flex:1">${esc(memberLabel(m))} <span class="muted">· ${esc(m.role_key || '')}</span></span><input class="input" type="number" min="1" max="50" value="1" name="o-${esc(m.user_id)}" style="width:72px;min-height:36px" aria-label="Urutan tanda tangan"></label>`).join('');
    return `<form class="card stack" data-sign-form="send"><h2>Pilih penandatangan</h2><p class="muted" style="font-size:.88rem">Centang anggota yang harus menandatangani dan atur urutannya. Urutan 1 menandatangani lebih dulu; angka yang sama boleh menandatangani bersamaan.</p>${list || '<p class="muted">Tidak ada anggota organisasi.</p>'}<button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>Kirim untuk ditandatangani</button></form>`;
  }

  function signPanel(rec) {
    const name = (S.user && S.user.name) || '';
    return `<form class="card stack" data-sign-form="sign" data-rid="${rec.id}"><h2>Tanda tangani dokumen</h2>
      <div class="row wrap" style="gap:14px"><label class="row" style="gap:6px"><input type="radio" name="method" value="typed" checked> Ketik nama</label><label class="row" style="gap:6px"><input type="radio" name="method" value="drawn"> Gambar tanda tangan</label></div>
      <div data-sign-typed><div class="field"><label>Nama lengkap</label><input class="input" name="signedName" maxlength="120" value="${esc(name)}" autocomplete="name"></div></div>
      <div data-sign-drawn style="display:none"><canvas id="sign-pad" width="560" height="180" style="width:100%;max-width:560px;height:auto;aspect-ratio:560/180;background:#fff;border-radius:12px;touch-action:none"></canvas><div><button class="btn sm" type="button" data-sign="clear-pad">Hapus gambar</button></div></div>
      <label class="row" style="gap:10px;align-items:flex-start"><input type="checkbox" name="consent" required style="margin-top:4px"><span style="font-size:.88rem">Saya telah membaca dokumen ini dan menyetujui isinya. Saya menyatakan tanda tangan elektronik ini sah sebagai tanda tangan saya, dan saya setuju waktu serta identitas akun saya dicatat sebagai bukti.</span></label>
      <button class="btn primary" type="submit" ${S.busy ? 'disabled' : ''}>Tanda tangani</button></form>`;
  }

  function initPad() {
    const c = document.getElementById('sign-pad'); pad = null; if (!c) return;
    const ctx = c.getContext('2d'); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
    let drawing = false; pad = { c, ctx, dirty: false };
    const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    c.addEventListener('pointerdown', e => { drawing = true; c.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); });
    c.addEventListener('pointermove', e => { if (!drawing) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); pad.dirty = true; });
    ['pointerup', 'pointercancel'].forEach(t => c.addEventListener(t, () => { drawing = false; }));
  }

  async function run(fn, okNote) {
    if (S.busy) return; S.busy = true; S.error = ''; S.note = ''; render();
    try { await fn(); if (okNote) S.note = okNote; } catch (e) { S.error = msg(e); }
    S.busy = false;
    try { S.docs = await D().signListDocuments(S.orgId); S.recips = await D().signListRecipients(S.orgId); if (S.view === 'detail' && S.cur) await loadDetail(S.cur.doc.id, true); } catch (_) { /* tampilkan data terakhir */ }
    render();
  }

  async function openUrl(getUrl) {
    const w = window.open('', '_blank');
    try { const url = await getUrl(); if (w) w.location.href = url; else window.location.href = url; }
    catch (e) { if (w) w.close(); S.error = msg(e); render(); }
  }

  function certificate() {
    const { doc, recipients, signatures, events } = S.cur;
    const byRec = Object.fromEntries(signatures.map(s => [s.recipient_id, s]));
    const rows = recipients.map(r => { const s = byRec[r.id] || {}; return `<tr><td>${r.signing_order}</td><td>${esc(s.signed_name || r.name || r.email || r.user_id)}</td><td>${esc(s.method || '')}</td><td>${fmt(s.signed_at)}</td><td style="font-size:11px">${esc(r.user_id)}</td></tr>`; }).join('');
    const w = window.open('', '_blank'); if (!w) { S.error = 'Pop-up diblokir. Izinkan pop-up untuk membuka sertifikat.'; render(); return; }
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Sertifikat penandatanganan</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left}h1{font-size:20px}code{word-break:break-all}</style>
      <h1>Sertifikat penandatanganan — RADAR Sign</h1><p><strong>${esc(doc.title)}</strong><br>Status: Selesai · ${fmt(doc.completed_at)}</p><p>SHA-256 dokumen:<br><code>${esc(doc.document_sha256 || 'tidak tercatat')}</code></p>
      <table><thead><tr><th>Urutan</th><th>Penandatangan</th><th>Metode</th><th>Waktu</th><th>ID akun</th></tr></thead><tbody>${rows}</tbody></table>
      <h2 style="font-size:16px">Jejak audit</h2><ul>${events.map(e => `<li>${esc(EVENT[e.event_type] || e.event_type)} — ${fmt(e.created_at)}</li>`).join('')}</ul>
      <p style="color:#666;font-size:12px">Tanda tangan elektronik internal RADAR Sign. Bukan tanda tangan digital bersertifikat. Gunakan Cetak → Simpan sebagai PDF untuk menyimpan.</p><script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script>`);
    w.document.close();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-sign]'); if (!b || !el() || !el().contains(b)) return;
    const a = b.dataset.sign, id = b.dataset.id;
    if (a === 'new') { S.view = 'new'; S.error = ''; S.note = ''; render(); }
    else if (a === 'back') { S.view = 'list'; S.cur = null; S.error = ''; S.note = ''; render(); }
    else if (a === 'open') run(() => loadDetail(id, true));
    else if (a === 'view') openUrl(() => D().signGetDocumentUrl(S.orgId, id));
    else if (a === 'download') openUrl(() => D().signDownloadDocument(S.orgId, id));
    else if (a === 'cert') certificate();
    else if (a === 'clear-pad' && pad) { pad.ctx.clearRect(0, 0, pad.c.width, pad.c.height); pad.dirty = false; }
    else if (a === 'cancel') { if (window.confirm('Batalkan dokumen ini? Tindakan ini tidak dapat diurungkan.')) run(() => D().signCancelDocument(S.orgId, id), 'Dokumen dibatalkan.'); }
  });

  document.addEventListener('change', e => {
    const f = e.target.closest('[data-sign-form="sign"]'); if (!f || e.target.name !== 'method') return;
    const drawn = e.target.value === 'drawn';
    f.querySelector('[data-sign-typed]').style.display = drawn ? 'none' : '';
    f.querySelector('[data-sign-drawn]').style.display = drawn ? '' : 'none';
  });

  document.addEventListener('submit', e => {
    const f = e.target.closest('[data-sign-form]'); if (!f || !el() || !el().contains(f)) return;
    e.preventDefault();
    const kind = f.dataset.signForm, fd = new FormData(f);
    if (kind === 'new') {
      run(async () => {
        const doc = await D().signCreateDocument({ orgId: S.orgId, title: String(fd.get('title') || '').trim(), description: String(fd.get('description') || '').trim(), file: fd.get('file') });
        await loadDetail(doc.id, true);
      }, 'Draf dibuat. Pilih penandatangan lalu kirim.');
    } else if (kind === 'send') {
      const picked = Array.from(f.querySelectorAll('input[name="u"]:checked')).map(i => ({ user_id: i.value, name: i.dataset.label, email: i.dataset.email || null, signing_order: Number(f.elements['o-' + i.value].value || 1) }));
      if (!picked.length) { S.error = ERR.invalid_sign_recipients; render(); return; }
      run(() => D().signSendDocument(S.orgId, S.cur.doc.id, picked), 'Dokumen dikirim. Penandatangan dapat membukanya di Radar Sign.');
    } else if (kind === 'sign') {
      const method = fd.get('method') || 'typed';
      if (method === 'drawn' && !(pad && pad.dirty)) { S.error = ERR.invalid_signature_image; render(); return; }
      const opts = { orgId: S.orgId, documentId: S.cur.doc.id, recipientId: f.dataset.rid, method, signedName: String(fd.get('signedName') || '').trim(),
        signatureImage: method === 'drawn' ? pad.c.toDataURL('image/png') : null,
        consentText: 'Saya telah membaca dokumen ini dan menyetujui isinya. Saya menyatakan tanda tangan elektronik ini sah sebagai tanda tangan saya.' };
      run(() => D().signDocument(opts), 'Tanda tangan Anda tersimpan.');
    }
  });

  root.RadarSign = { mount: load, render };
})(typeof window !== 'undefined' ? window : globalThis);
