/*
 * Adapter Supabase untuk portal — memakai proyek Supabase YANG SAMA dengan Radar Nota (Supabase Auth yang sama).
 *
 * STATUS PENGUJIAN: logika diuji dengan klien Supabase palsu (tests/adapter-supabase.test.js).
 * BELUM diuji terhadap proyek Supabase sungguhan dan belum diuji lintas-domain.
 *
 * Dua mode otomatis:
 *  - "eco" : schema eco tersedia (migration sudah dijalankan) -> organisasi, anggota, langganan terpusat.
 *  - "legacy" : schema eco BELUM ada -> hanya login + satu "ruang kerja pribadi" virtual + status Premium
 *               yang dibaca (hanya-baca) dari tabel subscriptions lama. Tidak menulis apa pun.
 *
 * Aturan keamanan: hanya URL dan anon key (publik) di browser. Service-role key TIDAK PERNAH di sini.
 * Semua izin ditegakkan database (RLS). Status Premium tidak pernah ditulis dari browser.
 */
(function (root) {
  'use strict';
  const KNOWN = /(forbidden|user_limit_reached|branch_limit_reached|last_owner|only_owner_[a-z_]+|invalid_[a-z]+|member_not_found|organization_quota_reached|user_not_found|already_member|not_authenticated)/;
  const norm = err => {
    const m = (err && err.message) || '';
    const k = m.match(KNOWN); if (k) return new Error(k[1]);
    if (/invalid login credentials/i.test(m)) return new Error('invalid_credentials');
    if (/not confirmed/i.test(m)) return new Error('email_not_confirmed');
    return new Error(m || 'unknown_error');
  };
  const ok = r => { if (r && r.error) throw norm(r.error); return r ? r.data : null; };

  function RadarSupabaseAdapter(sb, cfg) {
    cfg = cfg || {};
    const L = cfg.legacy || {};
    const eco = () => sb.schema('eco');
    let ecoAvail;
    async function ecoAvailable() {
      if (ecoAvail !== undefined) return ecoAvail;
      try { const r = await eco().from('plans').select('key').limit(1); ecoAvail = !r.error; } catch (e) { ecoAvail = false; }
      return ecoAvail;
    }
    async function me() { const r = await sb.auth.getUser(); return r && r.data && r.data.user; }
    const toUser = u => u ? { id: u.id, email: u.email, name: (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || (u.email || '').split('@')[0] } : null;

    const SUB_STATUS = ['status', 'subscription_status', 'plan_status', 'state'];
    const SUB_END = ['current_period_end', 'expires_at', 'expired_at', 'end_date', 'ends_at', 'valid_until', 'premium_until', 'period_end', 'end_at'];
    const SUB_ACTIVE = ['active', 'aktif', 'paid', 'premium', 'trialing'];
    /** Hanya-baca. value: true/false/null (null = belum dapat dipastikan). Kolom dikenali dari baris milik sendiri (RLS) atau dari config. */
    async function premiumInfo() {
      const info = { value: null, statusColumn: L.statusColumn || '', endColumn: L.endColumn || '', end: null, rows: 0, problems: [] };
      try {
        const r = await sb.from('subscriptions').select('*'); // RLS: hanya baris milik sendiri
        if (r.error) { info.problems.push('Tabel subscriptions tidak dapat dibaca: ' + r.error.message + ' (izin akses atau RLS, bukan berarti kolom tidak ada).'); return info; }
        const rows = r.data || []; info.rows = rows.length;
        if (!rows.length) { info.value = false; info.problems.push('Tidak ada baris langganan milik akun ini yang terlihat. Dianggap Free. Jika Anda sudah membayar, kemungkinan baris tersaring RLS atau belum dibuat.'); return info; }
        const keys = Object.keys(rows[0]);
        if (!info.statusColumn) info.statusColumn = SUB_STATUS.find(k => keys.includes(k)) || '';
        if (!info.endColumn) info.endColumn = SUB_END.find(k => keys.includes(k)) || '';
        const act = (L.activeValues && L.activeValues.length) ? L.activeValues : SUB_ACTIVE;
        if (!info.statusColumn) { info.problems.push('Kolom status langganan tidak dikenali. Kolom terbaca: ' + keys.join(', ') + '. Isi RADAR_CONFIG.legacy.statusColumn dan activeValues.'); return info; }
        const now = Date.now();
        let best = null;
        const live = rows.filter(x => act.includes(String(x[info.statusColumn]).toLowerCase()) || act.includes(x[info.statusColumn]));
        // tanggal perangkat hanya dipakai untuk MENYEMBUNYIKAN Premium yang tampak kedaluwarsa; penegakan sebenarnya oleh RLS dengan waktu server
        const valid = live.filter(x => !info.endColumn || !x[info.endColumn] || new Date(x[info.endColumn]).getTime() > now);
        info.value = valid.length > 0;
        best = (valid[0] || live[0] || null); if (best && info.endColumn) info.end = best[info.endColumn] || null;
        if (live.length && !valid.length) info.problems.push('Langganan ditemukan tetapi masa aktif sudah lewat (menurut jam perangkat). Status akhir tetap ditentukan server.');
        info.statusValues = rows.map(x => x[info.statusColumn]);
      } catch (e) { info.problems.push('Pemeriksaan subscriptions gagal: ' + ((e && e.message) || e)); info.value = null; }
      return info;
    }
    async function legacyPremium() { return (await premiumInfo()).value; }
    const writeBlocked = async () => { if (!(await ecoAvailable())) throw new Error('legacy_mode'); };

    return {
      mode: 'supabase',
      getClient() { return sb; },
      async ecoMode() { return (await ecoAvailable()) ? 'eco' : 'legacy'; },
      async getSession() { return toUser(await me()); },
      async signIn(email, password) {
        const d = ok(await sb.auth.signInWithPassword({ email, password }));
        return toUser(d && d.user);
      },
      async signUp(email, password, name) {
        const d = ok(await sb.auth.signUp({ email, password, options: { data: { full_name: name || '' }, emailRedirectTo: (root.location && root.location.origin) || undefined } }));
        return { user: d && d.session ? toUser(d.user) : null, needsConfirmation: !(d && d.session) };
      },
      async resetPassword(email) {
        ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: (root.location && root.location.origin) || undefined }));
      },
      async signOut() { await sb.auth.signOut(); },
      async listOrgs() {
        const u = await me();
        if (!(await ecoAvailable())) return [{ id: 'personal', name: 'Ruang kerja pribadi', segment: 'umkm', role: 'owner' }];
        const rows = ok(await eco().from('org_members').select('role_key, organizations(id, name, segment)').eq('user_id', u.id).eq('status', 'active'));
        return rows.map(r => ({ id: r.organizations.id, name: r.organizations.name, segment: r.organizations.segment, role: r.role_key }));
      },
      async getOrg(id) {
        const u = await me(), pinfo = await premiumInfo(), prem = pinfo.value;
        if (!(await ecoAvailable())) {
          return { id, name: 'Ruang kerja pribadi', segment: 'umkm', role: 'owner', legacy_only: true, legacy_premium: prem, legacy_premium_info: pinfo,
            members: [Object.assign({ user_id: u.id, role_key: 'owner', status: 'active' }, toUser(u))],
            branches: [], departments: [], addons: [], usage: { tx: 0, storage_mb: 0 }, waitlist: [], audit: [],
            sub: { plan_key: 'free', status: 'active', billing_cycle: 'monthly', current_period_end: null, source: 'legacy_nota_premium' } };
        }
        const [o, m, b, d, s, a] = await Promise.all([
          eco().from('organizations').select('id, name, segment').eq('id', id).single(),
          eco().from('org_members').select('user_id, role_key, status').eq('org_id', id),
          eco().from('branches').select('id, name').eq('org_id', id), eco().from('departments').select('id, name').eq('org_id', id),
          eco().from('org_subscriptions').select('plan_key, status, billing_cycle, current_period_end, source').eq('org_id', id).maybeSingle(),
          eco().from('org_addons').select('kind, product_key, qty, ends_at').eq('org_id', id)]);
        const members = ok(m).map(x => Object.assign({ name: x.user_id === u.id ? toUser(u).name : x.user_id.slice(0, 8), email: x.user_id === u.id ? u.email : '' }, x));
        const mine = members.find(x => x.user_id === u.id);
        // Nama/email anggota lain belum terbaca: policy profiles hanya mengizinkan profil sendiri (perlu keputusan, lihat docs).
        return Object.assign(ok(o), { role: mine ? mine.role_key : 'employee', members, branches: ok(b), departments: ok(d),
          sub: ok(s), addons: ok(a), usage: { tx: 0, storage_mb: 0 }, waitlist: [], audit: [], legacy_premium: prem, legacy_premium_info: pinfo });
      },
      async createOrg(name, segment) { await writeBlocked(); return ok(await eco().rpc('create_organization', { p_name: name, p_segment: segment })); },
      async addMember(orgId, userId, role) { await writeBlocked(); ok(await eco().rpc('add_member', { p_org: orgId, p_user: userId, p_role: role })); },
      async setMemberRole(orgId, userId, role) { await writeBlocked(); ok(await eco().rpc('set_member_role', { p_org: orgId, p_user: userId, p_role: role })); },
      async removeMember(orgId, userId) { await writeBlocked(); ok(await eco().rpc('remove_member', { p_org: orgId, p_user: userId })); },
      async addBranch(orgId, name) { await writeBlocked(); ok(await eco().from('branches').insert({ org_id: orgId, name })); },
      async addDepartment(orgId, name) { await writeBlocked(); ok(await eco().from('departments').insert({ org_id: orgId, name })); },
      async removeStructure(orgId, kind, id) { await writeBlocked(); ok(await eco().from(kind === 'branch' ? 'branches' : 'departments').delete().eq('id', id).eq('org_id', orgId)); },
      async toggleWaitlist() { throw new Error('belum_diimplementasikan'); },
      async simulatePlanChange() { throw new Error('dinonaktifkan_di_produksi'); }
    };
  }

  /** Memilih adapter Supabase. Build produksi tidak memuat adapter demo, jadi bila gagal hasilnya null dan app.js menampilkan layar galat (bukan halaman kosong). */
  async function boot() {
    const C = root.RADAR_CONFIG || {};
    root.__bootError = null;
    if (!C.supabaseUrl || !C.supabaseAnonKey) { root.__bootError = 'Konfigurasi Supabase belum lengkap.'; return root.RadarData || null; }
    try {
      if (!root.supabase || !root.supabase.createClient) {
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = C.supabaseJsUrl || 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js'; s.onload = res; s.onerror = () => rej(new Error('Gagal memuat supabase-js')); document.head.appendChild(s); });
      }
      const sb = root.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      root.RadarData = RadarSupabaseAdapter(sb, C);
    } catch (e) { root.__bootError = e.message; }
    return root.RadarData || null;
  }

  root.RadarSupabaseAdapter = RadarSupabaseAdapter;
  root.RadarBoot = boot;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
