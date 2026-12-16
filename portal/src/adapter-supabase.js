
/*
 * RADAR Business Ecosystem
 * Supabase Production Adapter
 *
 * Modules:
 * - Authentication
 * - Master Admin
 * - Organization
 * - Members & Roles
 * - Branches & Departments
 * - Subscription & Legacy Radar Nota
 * - RADAR POS Tax
 * - RADAR SIGN
 *
 * Browser uses public anon/publishable key only.
 * NEVER expose service_role key in browser.
 *
 * SQL/RLS remains the security authority.
 */

(function (root) {
  'use strict';

  const KNOWN = /(forbidden|user_limit_reached|branch_limit_reached|last_owner|only_owner_[a-z_]+|invalid_[a-z]+|member_not_found|organization_quota_reached|user_not_found|already_member|not_authenticated|org_not_found|document_not_found|recipient_not_found|document_not_pending|document_not_completed|signing_order_violation|sign_record_is_immutable)/;

  const norm = err => {
    const m = (err && err.message) || '';
    const k = m.match(KNOWN);

    if (k) return new Error(k[1]);

    if (/invalid login credentials/i.test(m)) {
      return new Error('invalid_credentials');
    }

    if (/not confirmed/i.test(m)) {
      return new Error('email_not_confirmed');
    }

    if (/row-level security|permission denied/i.test(m)) {
      return new Error('forbidden');
    }

    return new Error(m || 'unknown_error');
  };

  const ok = r => {
    if (r && r.error) throw norm(r.error);
    return r ? r.data : null;
  };

  const requireValue = (value, error) => {
    if (
      value === undefined ||
      value === null ||
      String(value).trim() === ''
    ) {
      throw new Error(error);
    }

    return value;
  };

  function RadarSupabaseAdapter(sb, cfg) {
    cfg = cfg || {};

    const L = cfg.legacy || {};
    const eco = () => sb.schema('eco');

    let ecoAvail;

    // ==========================================
    // CORE
    // ==========================================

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

      return r && r.data && r.data.user
        ? r.data.user
        : null;
    }

    const toUser = u => u ? {
      id: u.id,
      email: u.email,
      name:
        (u.user_metadata &&
          (u.user_metadata.full_name || u.user_metadata.name)) ||
        (u.email || '').split('@')[0]
    } : null;

    // ==========================================
    // MASTER ADMIN
    // ==========================================

    async function isMasterAdmin(u) {
      if (!u || !u.id) return false;

      try {
        const r = await sb.from('admin_roles')
          .select('role')
          .eq('user_id', u.id)
          .eq('role', 'master_admin')
          .maybeSingle();

        if (r && r.error) return false;

        return !!(
          r &&
          r.data &&
          r.data.role === 'master_admin'
        );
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

    // ==========================================
    // LEGACY RADAR NOTA
    // ==========================================

    async function legacyPremium() {
      if (
        !L.statusColumn ||
        !Array.isArray(L.activeValues) ||
        !L.activeValues.length
      ) {
        return null;
      }

      try {
        const r = await sb.from('subscriptions').select('*');

        if (r.error) return null;

        const now = Date.now();

        return (r.data || []).some(x =>
          L.activeValues.includes(x[L.statusColumn]) &&
          (
            !L.endColumn ||
            !x[L.endColumn] ||
            new Date(x[L.endColumn]).getTime() > now
          )
        );
      } catch (e) {
        return null;
      }
    }

    const writeBlocked = async () => {
      if (!(await ecoAvailable())) {
        throw new Error('legacy_mode');
      }
    };

    async function requireUser() {
      const u = await me();

      if (!u) throw new Error('not_authenticated');

      return u;
    }

    // ==========================================
    // RADAR SIGN HELPERS
    // ==========================================

    async function signRequireOrg(orgId) {
      requireValue(orgId, 'invalid_org_id');

      await writeBlocked();

      const u = await requireUser();

      const membership = ok(await eco()
        .from('org_members')
        .select('user_id')
        .eq('org_id', orgId)
        .eq('user_id', u.id)
        .eq('status', 'active')
        .maybeSingle());

      if (!membership) {
        throw new Error('forbidden');
      }

      return u;
    }

    // ==========================================
    // ADAPTER API
    // ==========================================

    return {
      mode: 'supabase',

      // ----------------------------------------
      // SYSTEM
      // ----------------------------------------

      async ecoMode() {
        return (await ecoAvailable()) ? 'eco' : 'legacy';
      },

      async getSession() {
        return enrichedUser(await me());
      },

      // ----------------------------------------
      // RADAR NOTA — LEGACY CLOUD ADAPTER
      // ----------------------------------------
      // Radar Nota sudah memiliki implementasi SupabaseCloud sendiri di nota.js.
      // Adapter ini hanya menyediakan factory agar app.js tidak memanggil fungsi
      // yang belum ada. Pemetaan tabel/kolom/RPC tetap mengikuti konfigurasi Nota
      // atau mekanisme pemeriksaan baca-saja milik SupabaseCloud; tidak ditebak di sini.
      notaCloud(userId, orgId) {
        requireValue(userId, 'not_authenticated');
        requireValue(orgId, 'invalid_org_id');

        const nota = root.RadarNota;
        if (!nota || typeof nota.SupabaseCloud !== 'function') {
          throw new Error('nota_module_unavailable');
        }

        const appConfig = root.RADAR_CONFIG || {};
        const notaConfig = appConfig.nota || {};

        return nota.SupabaseCloud(sb, userId, notaConfig, orgId);
      },

      // ----------------------------------------
      // AUTHENTICATION
      // ----------------------------------------

      async signIn(email, password) {
        const d = ok(await sb.auth.signInWithPassword({
          email,
          password
        }));

        return enrichedUser(d && d.user);
      },

      async signUp(email, password, fullName) {
        const d = ok(await sb.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName
            },
            emailRedirectTo:
              root.location.origin + root.location.pathname
          }
        }));

        return {
          user: await enrichedUser(d && d.user),
          session: d && d.session ? d.session : null
        };
      },

      async resetPassword(email) {
        ok(await sb.auth.resetPasswordForEmail(email, {
          redirectTo:
            root.location.origin + root.location.pathname
        }));

        return true;
      },

      async updatePassword(password) {
        requireValue(password, 'invalid_password');

        const d = ok(await sb.auth.updateUser({
          password
        }));

        return enrichedUser(d && d.user);
      },

      async signOut() {
        ok(await sb.auth.signOut());
      },

      async isMasterAdmin() {
        return isMasterAdmin(await me());
      },

      // ----------------------------------------
      // ORGANIZATIONS
      // ----------------------------------------

      async listOrgs() {
        const u = await me();

        if (!u) return [];

        if (!(await ecoAvailable())) {
          return [{
            id: 'personal',
            name: 'Ruang kerja pribadi',
            segment: 'umkm',
            role: 'owner'
          }];
        }

        const admin = await isMasterAdmin(u);

        if (admin) {
          const rows = ok(await eco().rpc(
            'master_admin_list_orgs'
          ));

          return (rows || []).map(r => ({
            id: r.id,
            name: r.name,
            segment: r.segment,
            role: 'owner',
            is_master_admin: true
          }));
        }

        // Ambil keanggotaan dan organisasi dalam dua query terpisah.
        // Relasi nested `organizations(...)` bergantung pada FK/PostgREST
        // relationship cache; pada sebagian deployment hasil relasi bisa null
        // walaupun baris membership ada. Itu membuat app mengira akun belum
        // memiliki organisasi. Query dua tahap menghindari ketergantungan itu.
        const memberships = ok(await eco()
          .from('org_members')
          .select('org_id, role_key')
          .eq('user_id', u.id)
          .eq('status', 'active')) || [];

        if (!memberships.length) return [];

        const orgIds = [...new Set(memberships
          .map(row => row.org_id)
          .filter(Boolean))];

        if (!orgIds.length) return [];

        const organizations = ok(await eco()
          .from('organizations')
          .select('id, name, segment')
          .in('id', orgIds)) || [];

        const byId = new Map(organizations.map(org => [org.id, org]));

        return memberships
          .map(member => {
            const org = byId.get(member.org_id);
            if (!org) return null;
            return {
              id: org.id,
              name: org.name,
              segment: org.segment,
              role: member.role_key
            };
          })
          .filter(Boolean);
      },

      async getOrg(id) {
        const u = await requireUser();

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
            usage: {
              tx: 0,
              storage_mb: 0
            },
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
          eco().from('organizations')
            .select('id, name, segment')
            .eq('id', id)
            .single(),

          eco().from('org_members')
            .select('user_id, role_key, status')
            .eq('org_id', id),

          eco().from('branches')
            .select('id, name')
            .eq('org_id', id),

          eco().from('departments')
            .select('id, name')
            .eq('org_id', id),

          eco().from('org_subscriptions')
            .select(
              'plan_key, status, billing_cycle, current_period_end, source'
            )
            .eq('org_id', id)
            .maybeSingle(),

          eco().from('org_addons')
            .select('kind, product_key, qty, ends_at')
            .eq('org_id', id)
        ]);

        const orgData = ok(o);

        const members = (ok(m) || []).map(x =>
          Object.assign({
            name: x.user_id === u.id
              ? toUser(u).name
              : String(x.user_id).slice(0, 8),

            email: x.user_id === u.id ? u.email : ''
          }, x)
        );

        const mine = members.find(x => x.user_id === u.id);

        return Object.assign(orgData, {
          role: mine
            ? mine.role_key
            : (admin ? 'owner' : 'employee'),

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

          usage: {
            tx: 0,
            storage_mb: 0
          },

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

      // ----------------------------------------
      // MEMBERS
      // ----------------------------------------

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

      // ----------------------------------------
      // BRANCHES & DEPARTMENTS
      // ----------------------------------------

      async addBranch(orgId, name) {
        await writeBlocked();

        ok(await eco().from('branches').insert({
          org_id: orgId,
          name
        }));
      },

      async addDepartment(orgId, name) {
        await writeBlocked();

        ok(await eco().from('departments').insert({
          org_id: orgId,
          name
        }));
      },

      async removeStructure(orgId, kind, id) {
        await writeBlocked();

        const table = kind === 'branch'
          ? 'branches'
          : 'departments';

        ok(await eco().from(table)
          .delete()
          .eq('id', id)
          .eq('org_id', orgId));
      },

      // ========================================
      // RADAR TAX
      // ========================================

      /*
       * Hitung pajak untuk transaksi POS.
       *
       * RPC yang sudah diverifikasi:
       * eco.pos_calculate_sale_taxes(
       *   p_org uuid,
       *   p_sale uuid
       * )
       *
       * Fungsi SQL/RLS tetap menentukan hak akses.
       */

      async calculateSaleTaxes(orgId, saleId) {
        requireValue(orgId, 'invalid_org_id');
        requireValue(saleId, 'invalid_sale_id');

        await writeBlocked();

        return ok(await eco().rpc(
          'pos_calculate_sale_taxes',
          {
            p_org: orgId,
            p_sale: saleId
          }
        ));
      },

      // ========================================
      // RADAR SIGN
      // ========================================

      /*
       * Buat dokumen dan unggah PDF sumber.
       *
       * Storage:
       * radar-sign/{org_id}/{document_id}/original.pdf
       *
       * Database:
       * eco.sign_documents
       */

      async signCreateDocument(options) {
        options = options || {};

        const orgId = requireValue(
          options.orgId,
          'invalid_org_id'
        );

        const title = requireValue(
          options.title,
          'invalid_document_title'
        );

        const file = requireValue(
          options.file,
          'invalid_document_file'
        );

        const u = await signRequireOrg(orgId);

        if (file.type !== 'application/pdf') {
          throw new Error('pdf_only');
        }

        if (file.size > 20 * 1024 * 1024) {
          throw new Error('file_too_large');
        }

        const documentId = root.crypto.randomUUID();

        const filePath =
          orgId + '/' + documentId + '/original.pdf';

        const upload = ok(await sb.storage
          .from('radar-sign')
          .upload(filePath, file, {
            contentType: 'application/pdf',
            upsert: false
          }));

        try {
          const row = ok(await eco()
            .from('sign_documents')
            .insert({
              id: documentId,
              org_id: orgId,
              title,
              description: options.description || null,
              source_module: options.sourceModule || null,
              source_record_id: options.sourceRecordId || null,
              document_path: filePath,
              status: 'draft',
              created_by: u.id
            })
            .select()
            .single());

          return row;
        } catch (e) {
          await sb.storage
            .from('radar-sign')
            .remove([filePath]);

          throw e;
        }
      },

      async signListDocuments(orgId) {
        await signRequireOrg(orgId);

        return ok(await eco()
          .from('sign_documents')
          .select('*')
          .eq('org_id', orgId)
          .order('created_at', {
            ascending: false
          }));
      },

      async signGetDocument(orgId, documentId) {
        await signRequireOrg(orgId);

        return ok(await eco()
          .from('sign_documents')
          .select('*')
          .eq('org_id', orgId)
          .eq('id', documentId)
          .single());
      },

      async signGetRecipients(orgId, documentId) {
        await signRequireOrg(orgId);

        return ok(await eco()
          .from('sign_recipients')
          .select('*')
          .eq('org_id', orgId)
          .eq('document_id', documentId)
          .order('signing_order', {
            ascending: true
          }));
      },

      async signGetEvents(orgId, documentId) {
        await signRequireOrg(orgId);

        return ok(await eco()
          .from('sign_events')
          .select('*')
          .eq('org_id', orgId)
          .eq('document_id', documentId)
          .order('created_at', {
            ascending: true
          }));
      },

      async signGetDocumentUrl(orgId, documentId) {
        await signRequireOrg(orgId);

        const doc = ok(await eco()
          .from('sign_documents')
          .select('document_path')
          .eq('org_id', orgId)
          .eq('id', documentId)
          .single());

        if (!doc.document_path) {
          throw new Error('document_file_not_found');
        }

        const result = ok(await sb.storage
          .from('radar-sign')
          .createSignedUrl(doc.document_path, 300));

        return result.signedUrl;
      },

      async signSendDocument(orgId, documentId, recipients) {
        await signRequireOrg(orgId);

        if (!Array.isArray(recipients) || !recipients.length) {
          throw new Error('invalid_sign_recipients');
        }

        return ok(await eco().rpc(
          'sign_send_document',
          {
            p_org: orgId,
            p_document: documentId,
            p_recipients: recipients.map((r, index) => ({
              user_id: r.user_id,
              name: r.name || null,
              email: r.email || null,
              signing_order: Number(r.signing_order || index + 1)
            }))
          }
        ));
      },

      async signDocument(options) {
        options = options || {};

        const orgId = requireValue(
          options.orgId,
          'invalid_org_id'
        );

        const documentId = requireValue(
          options.documentId,
          'invalid_document_id'
        );

        const recipientId = requireValue(
          options.recipientId,
          'invalid_recipient_id'
        );

        const method = options.method || 'typed';

        const consentText = requireValue(
          options.consentText,
          'invalid_consent_text'
        );

        await signRequireOrg(orgId);

        if (!['typed', 'drawn', 'certificate'].includes(method)) {
          throw new Error('invalid_signature_method');
        }

        return ok(await eco().rpc(
          'sign_document',
          {
            p_org: orgId,
            p_document: documentId,
            p_recipient: recipientId,
            p_method: method,
            p_consent_text: consentText
          }
        ));
      },

      async signDownloadDocument(orgId, documentId) {
        await signRequireOrg(orgId);

        const doc = ok(await eco()
          .from('sign_documents')
          .select('document_path, final_document_path')
          .eq('org_id', orgId)
          .eq('id', documentId)
          .single());

        const filePath =
          doc.final_document_path || doc.document_path;

        if (!filePath) {
          throw new Error('document_file_not_found');
        }

        const result = ok(await sb.storage
          .from('radar-sign')
          .createSignedUrl(filePath, 300));

        return result.signedUrl;
      },

      /*
       * Finalisasi dilakukan melalui Edge Function.
       * Service role hanya berada di server Edge Function.
       *
       * Nama function:
       * radar-sign-finalize
       */

      async signFinalizeDocument(orgId, documentId) {
        await signRequireOrg(orgId);

        const result = await sb.functions.invoke(
          'radar-sign-finalize',
          {
            body: {
              orgId,
              documentId
            }
          }
        );

        if (result.error) {
          throw norm(result.error);
        }

        return result.data;
      },

      // ----------------------------------------
      // WAITLIST / PRODUCTION GUARDS
      // ----------------------------------------

      async toggleWaitlist() {
        throw new Error('belum_diimplementasikan');
      },

      async simulatePlanChange() {
        throw new Error('dinonaktifkan_di_produksi');
      }
    };
  }

  // ============================================
  // BOOT
  // ============================================

  async function boot() {
    const C = root.RADAR_CONFIG || {};

    root.__bootError = null;

    if (!C.supabaseUrl || !C.supabaseAnonKey) {
      return root.RadarData;
    }

    try {
      if (!root.supabase || !root.supabase.createClient) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');

          s.src = C.supabaseJsUrl ||
            'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';

          s.onload = resolve;

          s.onerror = () => reject(
            new Error('Gagal memuat supabase-js')
          );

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
      root.__bootError =
        e && e.message
          ? e.message
          : 'Gagal memulai Supabase';
    }

    return root.RadarData;
  }

  root.RadarSupabaseAdapter = RadarSupabaseAdapter;
  root.RadarBoot = boot;

})(typeof self !== 'undefined'
  ? self
  : (typeof globalThis !== 'undefined' ? globalThis : this));
