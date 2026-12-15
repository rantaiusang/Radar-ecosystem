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
  const KNOWN = /(forbidden|user_limit_reached|branch_limit_reached|last_owner|only_owner_[a-z_]+|invalid_[a-z]+|member_not_found|organization_quota_reached|user_not_found|already_member|not_authenticated|product_not_in_plan)/;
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
    const C = cfg;
    const eco = () => sb.schema('eco');
    let ecoAvail;
    async function ecoAvailable() {
      if (ecoAvail !== undefined) return ecoAvail;
      try { const r = await eco().from('plans').select('key').limit(1); ecoAvail = !r.error; } catch (e) { ecoAvail = false; }
      return ecoAvail;
    }
    async function me() { const r = await sb.auth.getUser(); return r && r.data && r.data.user; }
    const toUser = u => u ? { id: u.id, email: u.email, name: (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || (u.email || '').split('@')[0] } : null;

    /** true / false / null (null = tidak diketahui: pemetaan kolom belum dikonfigurasi atau tabel tak terbaca). Hanya-baca. */
    async function legacyPremium() {
      try {
        const r = await sb.from('subscriptions').select('*'); // RLS: hanya baris milik sendiri
        if (r.error) return null;
        const rows = r.data || [];
        if (!rows.length) return false;
        // Hanya mengenali nama kolom konvensional yang benar-benar hadir pada baris.
        const statusColumn = L.statusColumn || ['status','subscription_status','state'].find(k => Object.prototype.hasOwnProperty.call(rows[0],k));
        if (!statusColumn) return null;
        const activeValues = Array.isArray(L.activeValues) && L.activeValues.length ? L.activeValues : ['active'];
        const endColumn = L.endColumn || ['current_period_end','expires_at','end_date'].find(k => Object.prototype.hasOwnProperty.call(rows[0],k));
        const now = Date.now();
        return rows.some(x => activeValues.includes(x[statusColumn]) &&
          (!endColumn || !x[endColumn] || new Date(x[endColumn]).getTime() > now));
      } catch (e) { return null; }
    }

    const writeBlocked = async () => { if (!(await ecoAvailable())) throw new Error('legacy_mode'); };

    return {
      mode: 'supabase',
      notaCloud(userId, orgId) { if (!root.RadarNota) throw new Error('Modul Radar Nota belum termuat'); return root.RadarNota.SupabaseCloud(sb, userId, C.nota || {}, orgId); },
      async ecoMode() { return (await ecoAvailable()) ? 'eco' : 'legacy'; },
      async getSession() { return toUser(await me()); },
      async signIn(email, password) {
        const d = ok(await sb.auth.signInWithPassword({ email, password }));
        return toUser(d && d.user);
      },
      async signUp(email, password, fullName) {
        const d = ok(await sb.auth.signUp({ email, password, options: {
          data: { full_name: fullName },
          emailRedirectTo: root.location.origin + root.location.pathname
        } }));
        return { user: toUser(d && d.user), session: d && d.session ? d.session : null };
      },
      async resetPassword(email) {
        ok(await sb.auth.resetPasswordForEmail(email, {
          redirectTo: root.location.origin + root.location.pathname
        }));
        return true;
      },
      async signOut() { ok(await sb.auth.signOut()); },
      async listOrgs() {
        const u = await me();
        if (!(await ecoAvailable())) return [{ id: 'personal', name: 'Ruang kerja pribadi', segment: 'umkm', role: 'owner' }];
        const rows = ok(await eco().from('org_members').select('role_key, organizations(id, name, segment)').eq('user_id', u.id).eq('status', 'active'));
        return rows.map(r => ({ id: r.organizations.id, name: r.organizations.name, segment: r.organizations.segment, role: r.role_key }));
      },
      async getOrg(id) {
        const u = await me(), prem = await legacyPremium();
        if (!(await ecoAvailable())) {
          return { id, name: 'Ruang kerja pribadi', segment: 'umkm', role: 'owner', legacy_only: true, legacy_premium: prem,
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
          sub: ok(s), addons: ok(a), usage: { tx: 0, storage_mb: 0 }, waitlist: [], audit: [], legacy_premium: prem });
      },
      async createOrg(name, segment) { await writeBlocked(); return ok(await eco().rpc('create_organization', { p_name: name, p_segment: segment })); },
      async addMember(orgId, userId, role) { await writeBlocked(); ok(await eco().rpc('add_member', { p_org: orgId, p_user: userId, p_role: role })); },
      async setMemberRole(orgId, userId, role) { await writeBlocked(); ok(await eco().rpc('set_member_role', { p_org: orgId, p_user: userId, p_role: role })); },
      async removeMember(orgId, userId) { await writeBlocked(); ok(await eco().rpc('remove_member', { p_org: orgId, p_user: userId })); },
      async addBranch(orgId, name) { await writeBlocked(); ok(await eco().from('branches').insert({ org_id: orgId, name })); },
      async addDepartment(orgId, name) { await writeBlocked(); ok(await eco().from('departments').insert({ org_id: orgId, name })); },
      async removeStructure(orgId, kind, id) { await writeBlocked(); ok(await eco().from(kind === 'branch' ? 'branches' : 'departments').delete().eq('id', id).eq('org_id', orgId)); },
      async inventoryLoad(orgId) {
        await writeBlocked();
        const [c,w,p,m] = await Promise.all([
          eco().from('inventory_categories').select('id, name').eq('org_id',orgId).order('name'),
          eco().from('inventory_warehouses').select('id, name, code, active').eq('org_id',orgId).eq('active',true).order('name'),
          eco().from('inventory_products').select('id, category_id, sku, barcode, name, unit, min_stock, unit_cost, active').eq('org_id',orgId).order('name'),
          eco().from('inventory_movements').select('id, product_id, warehouse_id, movement_type, quantity_delta, unit_cost, reference, notes, created_at').eq('org_id',orgId).order('created_at',{ascending:false}).limit(1000)
        ]);
        return { categories:ok(c)||[], warehouses:ok(w)||[],
          products:(ok(p)||[]).map(x=>Object.assign({},x,{cost:Number(x.unit_cost||0)})),
          movements:(ok(m)||[]).map(x=>Object.assign({},x,{type:x.movement_type,quantity_delta:Number(x.quantity_delta)})) };
      },
      async inventorySaveProduct(orgId, product) {
        await writeBlocked();
        let categoryId=null;
        if(product.category_name){
          let c=ok(await eco().from('inventory_categories').select('id').eq('org_id',orgId).ilike('name',product.category_name).maybeSingle());
          if(!c)c=ok(await eco().from('inventory_categories').insert({org_id:orgId,name:product.category_name}).select('id').single());
          categoryId=c.id;
        }
        const row={org_id:orgId,category_id:categoryId,sku:product.sku,barcode:product.barcode||null,name:product.name,unit:product.unit,min_stock:product.min_stock,unit_cost:product.cost||0,active:true};
        ok(await eco().from('inventory_products').insert(row));
      },
      async inventoryAddWarehouse(orgId, warehouse) {
        await writeBlocked();
        ok(await eco().from('inventory_warehouses').insert({org_id:orgId,name:warehouse.name,code:warehouse.code||('WH-'+Date.now().toString().slice(-6))}));
      },
      async inventoryRecordMovement(orgId, movement) {
        await writeBlocked();
        ok(await eco().rpc('inventory_record_movement',{p_org:orgId,p_product:movement.product_id,p_warehouse:movement.warehouse_id,p_type:movement.type,p_quantity:movement.quantity,p_unit_cost:movement.unit_cost||0,p_reference:null,p_notes:movement.notes||null}));
      },
      async inventoryTransferStock(orgId, movement) {
        await writeBlocked();
        ok(await eco().rpc('inventory_transfer_stock',{p_org:orgId,p_product:movement.product_id,p_from_warehouse:movement.warehouse_id,p_to_warehouse:movement.to_warehouse_id,p_quantity:movement.quantity,p_notes:movement.notes||null}));
      },
      async toggleWaitlist() { throw new Error('belum_diimplementasikan'); },
      async simulatePlanChange() { throw new Error('dinonaktifkan_di_produksi'); }
    };
  }

  /** Memilih adapter. Tanpa konfigurasi Supabase (url + anon key) -> tetap mock, sehingga deploy Vercel yang ada tidak berubah. */
  async function boot() {
    const C = root.RADAR_CONFIG || {};
    root.__bootError = null;
    if (!C.supabaseUrl || !C.supabaseAnonKey) return root.RadarData;
    try {
      if (!root.supabase || !root.supabase.createClient) {
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = C.supabaseJsUrl || 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js'; s.onload = res; s.onerror = () => rej(new Error('Gagal memuat supabase-js')); document.head.appendChild(s); });
      }
      const sb = root.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
      root.RadarData = RadarSupabaseAdapter(sb, C);
    } catch (e) { root.__bootError = e.message; }
    return root.RadarData;
  }

  root.RadarSupabaseAdapter = RadarSupabaseAdapter;
  root.RadarBoot = boot;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
