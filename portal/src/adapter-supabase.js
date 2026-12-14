/*
 * Adapter Supabase — KERANGKA, BELUM DIUJI terhadap proyek Supabase sungguhan.
 * Dibuat agar UI cukup berganti `window.RadarData` tanpa perubahan lain. Status: belum dihubungkan, belum dibundel
 * ke portal/dist, dan tidak ada tes otomatis. Langkah aktivasi ada di docs/INTEGRASI.md.
 *
 * Aturan keamanan:
 *  - Hanya anon key + URL (publik) yang boleh ada di browser. Service-role key TIDAK PERNAH di sini.
 *  - Semua pemeriksaan izin dilakukan database (RLS + fungsi eco.*). Cek di UI hanya untuk tampilan.
 *  - Status langganan hanya dibaca. Mengubahnya wajib lewat Edge Function server setelah pembayaran terverifikasi.
 *  - Schema "eco" harus di-expose di Supabase (Settings > API > Exposed schemas).
 *
 * Pemakaian (contoh):
 *   const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);   // supabase-js v2, di-load terpisah
 *   window.RadarData = RadarSupabaseAdapter(sb);
 */
window.RadarSupabaseAdapter = function (sb) {
  const eco = () => sb.schema('eco');
  const ok = ({ data, error }) => { if (error) throw new Error((error.message || '').replace(/^.*?(forbidden|user_limit_reached|branch_limit_reached|last_owner|only_owner_[a-z_]+|invalid_[a-z]+|member_not_found|organization_quota_reached|user_not_found).*$/s, '$1')); return data; };
  return {
    mode: 'supabase',
    async getSession() { const { data } = await sb.auth.getUser(); const u = data && data.user; return u ? { id: u.id, email: u.email, name: (u.user_metadata && u.user_metadata.name) || u.email } : null; },
    async signIn(email) { ok(await sb.auth.signInWithOtp({ email })); return null; /* sesi muncul setelah tautan magic-link dibuka */ },
    async signOut() { await sb.auth.signOut(); },
    async listOrgs() {
      const me = (await sb.auth.getUser()).data.user.id;
      const rows = ok(await eco().from('org_members').select('role_key, organizations(id, name, segment)').eq('user_id', me).eq('status', 'active'));
      return rows.map(r => ({ id: r.organizations.id, name: r.organizations.name, segment: r.organizations.segment, role: r.role_key }));
    },
    async createOrg(name, segment) { return ok(await eco().rpc('create_organization', { p_name: name, p_segment: segment })); },
    async addMember(orgId, userId, role) { ok(await eco().rpc('add_member', { p_org: orgId, p_user: userId, p_role: role })); /* undangan via email perlu Edge Function (auth admin) — belum dibuat */ },
    async setMemberRole(orgId, userId, role) { ok(await eco().rpc('set_member_role', { p_org: orgId, p_user: userId, p_role: role })); },
    async removeMember(orgId, userId) { ok(await eco().rpc('remove_member', { p_org: orgId, p_user: userId })); },
    async addBranch(orgId, name) { ok(await eco().from('branches').insert({ org_id: orgId, name })); },
    async addDepartment(orgId, name) { ok(await eco().from('departments').insert({ org_id: orgId, name })); },
    async removeStructure(orgId, kind, id) { ok(await eco().from(kind === 'branch' ? 'branches' : 'departments').delete().eq('id', id).eq('org_id', orgId)); },
    async getOrg(id) {
      const [o, m, b, d, s, a] = await Promise.all([
        eco().from('organizations').select('id, name, segment').eq('id', id).single(),
        eco().from('org_members').select('user_id, role_key, status').eq('org_id', id),
        eco().from('branches').select('id, name').eq('org_id', id), eco().from('departments').select('id, name').eq('org_id', id),
        eco().from('org_subscriptions').select('plan_key, status, billing_cycle, current_period_end, source').eq('org_id', id).maybeSingle(),
        eco().from('org_addons').select('kind, product_key, qty, ends_at').eq('org_id', id)]);
      // TODO: nama/email anggota membutuhkan tabel profil yang dapat dibaca sesama anggota (belum ada; lihat docs/INTEGRASI.md).
      return Object.assign(ok(o), { role: null /* TODO: peran saya */, members: ok(m).map(x => Object.assign({ name: x.user_id, email: '' }, x)),
        branches: ok(b), departments: ok(d), sub: ok(s), addons: ok(a), usage: { tx: 0, storage_mb: 0 }, waitlist: [], audit: [] });
    },
    async toggleWaitlist() { throw new Error('belum_diimplementasikan'); },
    async simulatePlanChange() { throw new Error('dinonaktifkan_di_produksi'); }
  };
};
