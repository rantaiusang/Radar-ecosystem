/*
 * Adapter data MOCK — seluruh data di sini DUMMY dan hanya hidup di localStorage browser.
 * Antarmuka (async) sama dengan adapter-supabase.js sehingga UI tidak perlu berubah saat dihubungkan.
 * PENTING: di mode ini perubahan langganan hanyalah simulasi. Di produksi status langganan
 * hanya boleh berasal dari server (verifikasi pembayaran), tidak pernah dari browser.
 */
(function (root) {
  'use strict';
  const KEY = 'radar.mock.v1';
  const E = root.RadarEnt;
  const day = 864e5;
  const iso = ms => new Date(Date.now() + ms).toISOString();
  const uid = () => 'u_' + Math.random().toString(36).slice(2, 10);

  function seed() {
    const me = { id: 'u_me', name: 'Andi Pratama', email: 'andi@contoh.id' };
    return {
      user: me, signedIn: false,
      people: {
        u_me: me,
        u_sari: { id: 'u_sari', name: 'Sari Wulandari', email: 'sari@contoh.id' },
        u_budi: { id: 'u_budi', name: 'Budi Santoso', email: 'budi@contoh.id' },
        u_rina: { id: 'u_rina', name: 'Rina Maharani', email: 'rina@contoh.id' },
        u_dewi: { id: 'u_dewi', name: 'Dewi Lestari', email: 'dewi@contoh.id' },
        u_joko: { id: 'u_joko', name: 'Joko Widodo Putra', email: 'joko@contoh.id' },
        u_tia: { id: 'u_tia', name: 'Tia Anggraini', email: 'tia@contoh.id' },
        u_eko: { id: 'u_eko', name: 'Eko Prasetyo', email: 'eko@contoh.id' }
      },
      orgs: [
        { id: 'o_warung', name: 'Warung Sari Rasa', segment: 'umkm', my_role: 'owner',
          sub: { plan_key: 'starter', status: 'trialing', billing_cycle: 'monthly', current_period_end: iso(9 * day), source: 'native' },
          addons: [],
          members: [{ user_id: 'u_me', role_key: 'owner', status: 'active' }, { user_id: 'u_sari', role_key: 'cashier', status: 'active' }],
          branches: [], departments: [], usage: { tx: 212, storage_mb: 140 }, waitlist: [] },
        { id: 'o_maju', name: 'CV Maju Distribusi', segment: 'business', my_role: 'finance_manager',
          sub: { plan_key: 'professional', status: 'active', billing_cycle: 'yearly', current_period_end: iso(142 * day), source: 'native' },
          addons: [{ kind: 'extra_users', qty: 2 }],
          members: [
            { user_id: 'u_budi', role_key: 'owner', status: 'active' }, { user_id: 'u_me', role_key: 'finance_manager', status: 'active' },
            { user_id: 'u_rina', role_key: 'accountant', status: 'active' }, { user_id: 'u_dewi', role_key: 'sales', status: 'active' },
            { user_id: 'u_joko', role_key: 'inventory_staff', status: 'active' }, { user_id: 'u_tia', role_key: 'auditor', status: 'invited' }],
          branches: [{ id: 'b1', name: 'Kantor Pusat Surabaya' }], departments: [{ id: 'd1', name: 'Penjualan' }, { id: 'd2', name: 'Gudang' }],
          usage: { tx: 3890, storage_mb: 2210 }, waitlist: [] },
        { id: 'o_group', name: 'Radar Group Holdings', segment: 'corporate', my_role: 'owner',
          sub: { plan_key: 'enterprise', status: 'active', billing_cycle: 'yearly', current_period_end: iso(301 * day), source: 'native' },
          addons: [],
          members: [{ user_id: 'u_me', role_key: 'owner', status: 'active' }, { user_id: 'u_eko', role_key: 'org_admin', status: 'active' },
            { user_id: 'u_rina', role_key: 'hr_manager', status: 'active' }, { user_id: 'u_dewi', role_key: 'finance_manager', status: 'active' }],
          branches: [{ id: 'b1', name: 'Jakarta HQ' }, { id: 'b2', name: 'Surabaya' }, { id: 'b3', name: 'Denpasar' }],
          departments: [{ id: 'd1', name: 'Keuangan' }, { id: 'd2', name: 'HR' }, { id: 'd3', name: 'Operasional' }],
          usage: { tx: 18420, storage_mb: 9100 }, waitlist: [] }
      ],
      audit: [], notesSeen: []
    };
  }

  let db;
  function load() {
    try { db = JSON.parse(root.localStorage.getItem(KEY)); } catch (e) { db = null; }
    if (!db || !db.orgs) db = seed();
  }
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage bisa tidak tersedia */ } }
  load();

  const clone = x => JSON.parse(JSON.stringify(x));
  const org = id => { const o = db.orgs.find(x => x.id === id); if (!o) throw new Error('org_not_found'); return o; };
  const effRole = o => o.role_override || o.my_role;
  function need(o, perm) { if (!E.can(effRole(o), perm)) throw new Error('forbidden'); }
  function log(o, action, meta) {
    db.audit.unshift({ org_id: o.id, actor: db.user.name, action, meta: meta || {}, at: new Date().toISOString() });
    db.audit = db.audit.slice(0, 200);
  }
  function view(o) {
    const c = clone(o);
    c.role = effRole(o);
    c.members = c.members.map(m => Object.assign({}, m, db.people[m.user_id] || { name: m.user_id, email: '' }));
    c.audit = db.audit.filter(a => a.org_id === o.id).slice(0, 30);
    return c;
  }

  root.RadarData = {
    mode: 'mock',
    // Katalog demo berbentuk baris database (dipetakan oleh E.applyCatalog), hanya untuk mode mock.
    async loadCatalog() { return clone(E.DEMO_CATALOG); },
    async getSession() { return db.signedIn ? clone(db.user) : null; },
    async signIn(email) {
      if (!/^\S+@\S+\.\S+$/.test(email || '')) throw new Error('invalid_email');
      db.signedIn = true; save(); return clone(db.user);
    },
    async signOut() { db.signedIn = false; save(); },
    async listOrgs() { return db.orgs.map(o => ({ id: o.id, name: o.name, segment: o.segment, role: effRole(o) })); },
    async getOrg(id) { return view(org(id)); },
    async createOrg(name, segment) {
      name = (name || '').trim();
      if (name.length < 2 || name.length > 120) throw new Error('invalid_name');
      if (!E.SEGMENTS[segment]) throw new Error('invalid_segment');
      if (db.orgs.length >= 10) throw new Error('organization_quota_reached');
      const o = { id: 'o_' + uid(), name, segment, my_role: 'owner',
        sub: { plan_key: 'free', status: 'active', billing_cycle: 'monthly', current_period_end: null, source: 'native' },
        addons: [], members: [{ user_id: 'u_me', role_key: 'owner', status: 'active' }], branches: [], departments: [],
        usage: { tx: 0, storage_mb: 0 }, waitlist: [] };
      db.orgs.push(o); log(o, 'org.create', { segment }); save(); return o.id;
    },
    async addMember(orgId, email, roleKey) {
      const o = org(orgId); need(o, 'members.manage');
      if (!/^\S+@\S+\.\S+$/.test(email || '')) throw new Error('invalid_email');
      if (!E.getRole(roleKey)) throw new Error('invalid_role');
      if (roleKey === 'owner' && effRole(o) !== 'owner') throw new Error('only_owner_can_grant_owner');
      const ent = E.resolve(o.sub, o.addons);
      if (!E.underLimit(ent.limits.users, o.members.length)) throw new Error('user_limit_reached');
      let p = Object.values(db.people).find(x => x.email.toLowerCase() === email.toLowerCase());
      if (!p) { p = { id: uid(), name: email.split('@')[0], email }; db.people[p.id] = p; }
      if (o.members.some(m => m.user_id === p.id)) throw new Error('already_member');
      o.members.push({ user_id: p.id, role_key: roleKey, status: 'invited' });
      log(o, 'member.add', { email, role: roleKey }); save();
    },
    async setMemberRole(orgId, userId, roleKey) {
      const o = org(orgId); need(o, 'roles.manage');
      const m = o.members.find(x => x.user_id === userId); if (!m) throw new Error('member_not_found');
      if (!E.getRole(roleKey)) throw new Error('invalid_role');
      const isOwner = effRole(o) === 'owner';
      if ((roleKey === 'owner' || m.role_key === 'owner') && !isOwner) throw new Error('only_owner_can_change_owner');
      if (m.role_key === 'owner' && roleKey !== 'owner' && o.members.filter(x => x.role_key === 'owner' && x.status === 'active').length < 2) throw new Error('last_owner');
      const from = m.role_key; m.role_key = roleKey;
      if (userId === 'u_me' && o.my_role === from) o.my_role = roleKey;
      log(o, 'member.role', { user: userId, from, to: roleKey }); save();
    },
    async removeMember(orgId, userId) {
      const o = org(orgId); need(o, 'members.manage');
      const m = o.members.find(x => x.user_id === userId); if (!m) throw new Error('member_not_found');
      if (m.role_key === 'owner' && effRole(o) !== 'owner') throw new Error('only_owner_can_change_owner');
      if (m.role_key === 'owner' && o.members.filter(x => x.role_key === 'owner' && x.status === 'active').length < 2) throw new Error('last_owner');
      o.members = o.members.filter(x => x.user_id !== userId); log(o, 'member.remove', { user: userId }); save();
    },
    async addBranch(orgId, name) {
      const o = org(orgId); need(o, 'org.manage'); name = (name || '').trim();
      if (!name) throw new Error('invalid_name');
      const ent = E.resolve(o.sub, o.addons);
      if (!E.underLimit(ent.limits.branches, o.branches.length)) throw new Error('branch_limit_reached');
      o.branches.push({ id: uid(), name }); log(o, 'branch.add', { name }); save();
    },
    async addDepartment(orgId, name) {
      const o = org(orgId); need(o, 'org.manage'); name = (name || '').trim();
      if (!name) throw new Error('invalid_name');
      o.departments.push({ id: uid(), name }); log(o, 'department.add', { name }); save();
    },
    async removeStructure(orgId, kind, id) {
      const o = org(orgId); need(o, 'org.manage');
      const k = kind === 'branch' ? 'branches' : 'departments';
      o[k] = o[k].filter(x => x.id !== id); log(o, kind + '.remove', { id }); save();
    },
    async toggleWaitlist(orgId, productKey) {
      const o = org(orgId); const i = o.waitlist.indexOf(productKey);
      if (i >= 0) o.waitlist.splice(i, 1); else o.waitlist.push(productKey); save();
      return o.waitlist.includes(productKey);
    },
    // SIMULASI saja — di produksi diganti alur pembayaran + webhook server.
    async simulatePlanChange(orgId, planKey) {
      const o = org(orgId); need(o, 'billing.manage');
      const pl = E.getPlan(planKey);
      if (!pl || !pl.is_active) throw new Error('invalid_plan');   // paket tidak ada / nonaktif tidak boleh dipilih
      o.sub = { plan_key: planKey, status: 'active', billing_cycle: o.sub.billing_cycle || 'monthly',
        current_period_end: planKey === 'free' ? null : iso(30 * day), source: 'native' };
      log(o, 'subscription.simulated', { plan: planKey }); save();
    },
    // Hanya untuk menguji tampilan hak akses di prototipe.
    async devSetRole(orgId, roleKey) { const o = org(orgId); o.role_override = roleKey === o.my_role ? undefined : roleKey; save(); },
    async devReset() { root.localStorage.removeItem(KEY); load(); }
  };
})(typeof self !== 'undefined' ? self : this);
