/*
 * RADAR Business Ecosystem — Supabase adapter with server-verified Master Admin.
 * Browser uses only the public publishable/anon key. Never put service_role here.
 * Master Admin status is read from public.admin_roles; actual access is enforced by SQL/RLS.
 */
(function (root) {
  'use strict';

  const KNOWN = /(forbidden|user_limit_reached|branch_limit_reached|last_owner|only_owner_[a-z_]+|invalid_[a-z]+|member_not_found|organization_quota_reached|user_not_found|already_member|not_authenticated|org_not_found)/;

  const norm = err => {
    const m = (err && err.message) || '';
    const k = m.match(KNOWN);
    if (k) return new Error(k[1]);
    if (/invalid login credentials/i.test(m)) return new Error('invalid_credentials');
    if (/not confirmed/i.test(m)) return new Error('email_not_confirmed');
    return new Error(m || 'unknown_error');
  };

  const ok = r => {
    if (r && r.error) throw norm(r.error);
    return r ? r.data : null;
  };

  function RadarSupabaseAdapter(sb, cfg) {
    cfg = cfg || {};
    const L = cfg.legacy || {};
    const eco = () => sb.schema('eco');
    let ecoAvail;

    async function ecoAvailable() {
      if (ecoAvail !== undefined) return ecoAvail;
      try {
        const r = await eco().from('plans').select('key').limit(1);
        ecoAvail = !r.error;
      } catch (e) {
        ecoAvail = false;
      }
      return ecoAvail;
    }

    async function me() {
      const r = await sb.auth.getUser();
      return r && r.data && r.data.user ? r.data.user : null;
    }

    const toUser = u => u ? {
      id: u.id,
      email: u.email,
      name: (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name))
        || (u.email || '').split('@')[0]
    } : null;

    // This read is only a UI hint. SQL functions/RLS remain the authority.
    async function isMasterAdmin(u) {
      if (!u || !u.id) return false;
      try {
        const r = await sb.from('admin_roles')
          .select('role')
          .eq('user_id', u.id)
          .eq('role', 'master_admin')
          .maybeSingle();
        if (r && r.error) return false;
        return !!(r && r.data && r.data.role === 'master_admin');
      } catch (e) {
        return false;
      }
    }

    async function enrichedUser(u) {
      const v = toUser(u);
      if (!v) return null;
      v.isMasterAdmin = await isMasterAdmin(u);
      return v;
    }

    /** true / false / null; read-only status from the legacy Radar Nota subscriptions table. */
    async function legacyPremium() {
      if (!L.statusColumn || !Array.isArray(L.activeValues) || !L.activeValues.length) return null;
      try {
        const r = await sb.from('subscriptions').select('*');
        if (r.error) return null;
        const now = Date.now();
        return (r.data || []).some(x =>
          L.activeValues.includes(x[L.statusColumn]) &&
          (!L.endColumn || !x[L.endColumn] || new Date(x[L.endColumn]).getTime() > now)
        );
      } catch (e) {
        return null;
      }
    }

    const writeBlocked = async () => {
      if (!(await ecoAvailable())) throw new Error('legacy_mode');
    };

    return {
      mode: 'supabase',

      async ecoMode() {
        return (await ecoAvailable()) ? 'eco' : 'legacy';
      },

      async getSession() {
        return enrichedUser(await me());
      },

      async signIn(email, password) {
        const d = ok(await sb.auth.signInWithPassword({ email, password }));
        return enrichedUser(d && d.user);
      },

      async signUp(email, password, fullName) {
        const d = ok(await sb.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName },
            emailRedirectTo: root.location.origin + root.location.pathname
          }
        }));
        return {
          user: await enrichedUser(d && d.user),
          session: d && d.session ? d.session : null
        };
      },

      async resetPassword(email) {
        ok(await sb.auth.resetPasswordForEmail(email, {
          redirectTo: root.location.origin + root.location.pathname
        }));
        return true;
      },

      async signOut() {
        ok(await sb.auth.signOut());
      },

      async isMasterAdmin() {
        return isMasterAdmin(await me());
      },

      async listOrgs() {
        const u = await me();
        if (!u) return [];
        if (!(await ecoAvailable())) {
          return [{ id: 'personal', name: 'Ruang kerja pribadi', segment: 'umkm', role: 'owner' }];
        }

        const admin = await isMasterAdmin(u);
        if (admin) {
          const rows = ok(await eco().rpc('master_admin_list_orgs'));
          return (rows || []).map(r => ({
            id: r.id,
            name: r.name,
            segment: r.segment,
            role: 'owner',
            is_master_admin: true
          }));
        }

        const rows = ok(await eco().from('org_members')
          .select('role_key, organizations(id, name, segment)')
          .eq('user_id', u.id)
          .eq('status', 'active'));

        return (rows || []).filter(r => r.organizations).map(r => ({
          id: r.organizations.id,
          name: r.organizations.name,
          segment: r.organizations.segment,
          role: r.role_key
        }));
      },

      async getOrg(id) {
        const u = await me();
        if (!u) throw new Error('not_authenticated');

        const [prem, admin, hasEco] = await Promise.all([
          legacyPremium(),
          isMasterAdmin(u),
          ecoAvailable()
        ]);

        if (!hasEco) {
          return {
            id,
            name: 'Ruang kerja pribadi',
            segment: 'umkm',
            role: 'owner',
            legacy_only: true,
            is_master_admin: admin,
            legacy_premium: prem,
            members: [{
              user_id: u.id,
              role_key: 'owner',
              status: 'active',
              name: toUser(u).name,
              email: u.email
            }],
            branches: [],
            departments: [],
            addons: [],
            usage: { tx: 0, storage_mb: 0 },
            waitlist: [],
            audit: [],
            sub: {
              plan_key: 'free',
              status: 'active',
              billing_cycle: 'monthly',
              current_period_end: null,
              source: 'legacy_nota_premium'
            }
          };
        }

        const [o, m, b, d, s, a] = await Promise.all([
          eco().from('organizations').select('id, name, segment').eq('id', id).single(),
          eco().from('org_members').select('user_id, role_key, status').eq('org_id', id),
          eco().from('branches').select('id, name').eq('org_id', id),
          eco().from('departments').select('id, name').eq('org_id', id),
          eco().from('org_subscriptions')
            .select('plan_key, status, billing_cycle, current_period_end, source')
            .eq('org_id', id).maybeSingle(),
          eco().from('org_addons')
            .select('kind, product_key, qty, ends_at')
            .eq('org_id', id)
        ]);

        const orgData = ok(o);
        const members = (ok(m) || []).map(x => Object.assign({
          name: x.user_id === u.id ? toUser(u).name : String(x.user_id).slice(0, 8),
          email: x.user_id === u.id ? u.email : ''
        }, x));
        const mine = members.find(x => x.user_id === u.id);

        return Object.assign(orgData, {
          role: mine ? mine.role_key : (admin ? 'owner' : 'employee'),
          is_master_admin: admin,
          members,
          branches: ok(b) || [],
          departments: ok(d) || [],
          sub: ok(s) || {
            plan_key: 'free',
            status: 'active',
            billing_cycle: 'monthly',
            current_period_end: null,
            source: 'missing_subscription'
          },
          addons: ok(a) || [],
          usage: { tx: 0, storage_mb: 0 },
          waitlist: [],
          audit: [],
          legacy_premium: prem
        });
      },

      async createOrg(name, segment) {
        await writeBlocked();
        return ok(await eco().rpc('create_organization', {
          p_name: name,
          p_segment: segment
        }));
      },

      async addMember(orgId, emailOrUserId, role) {
        await writeBlocked();
        const u = await me();
        if (await isMasterAdmin(u)) {
          ok(await eco().rpc('master_admin_add_member', {
            p_org: orgId,
            p_email: emailOrUserId,
            p_role: role
          }));
          return;
        }
        ok(await eco().rpc('add_member', {
          p_org: orgId,
          p_user: emailOrUserId,
          p_role: role
        }));
      },

      async setMemberRole(orgId, userId, role) {
        await writeBlocked();
        ok(await eco().rpc('set_member_role', {
          p_org: orgId,
          p_user: userId,
          p_role: role
        }));
      },

      async removeMember(orgId, userId) {
        await writeBlocked();
        ok(await eco().rpc('remove_member', {
          p_org: orgId,
          p_user: userId
        }));
      },

      async addBranch(orgId, name) {
        await writeBlocked();
        ok(await eco().from('branches').insert({ org_id: orgId, name }));
      },

      async addDepartment(orgId, name) {
        await writeBlocked();
        ok(await eco().from('departments').insert({ org_id: orgId, name }));
      },

      async removeStructure(orgId, kind, id) {
        await writeBlocked();
        const table = kind === 'branch' ? 'branches' : 'departments';
        ok(await eco().from(table).delete().eq('id', id).eq('org_id', orgId));
      },

      async toggleWaitlist() {
        throw new Error('belum_diimplementasikan');
      },

      async simulatePlanChange() {
        throw new Error('dinonaktifkan_di_produksi');
      }
    };
  }

  async function boot() {
    const C = root.RADAR_CONFIG || {};
    root.__bootError = null;
    if (!C.supabaseUrl || !C.supabaseAnonKey) return root.RadarData;

    try {
      if (!root.supabase || !root.supabase.createClient) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = C.supabaseJsUrl
            || 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
          s.onload = resolve;
          s.onerror = () => reject(new Error('Gagal memuat supabase-js'));
          document.head.appendChild(s);
        });
      }

      const sb = root.supabase.createClient(
        C.supabaseUrl,
        C.supabaseAnonKey,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false
          }
        }
      );

      root.RadarSupabaseClient = sb;
      root.RadarData = RadarSupabaseAdapter(sb, C);
    } catch (e) {
      root.__bootError = e && e.message ? e.message : 'Gagal memulai Supabase';
    }
    return root.RadarData;
  }

  root.RadarSupabaseAdapter = RadarSupabaseAdapter;
  root.RadarBoot = boot;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
