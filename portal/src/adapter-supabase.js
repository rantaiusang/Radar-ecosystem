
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
    if (['PGRST202', 'PGRST205', '42P01'].includes(err && err.code)) {
      return new Error('Tabel atau fungsi belum ada di database Supabase (migration modul ini belum dijalankan): ' + m);
    }

    const d = m.match(/(product_not_in_plan|inventory_[a-z_]+|invalid_inventory_movement|invalid_unit_cost|accounting_[a-z_]+)/);
    if (d) return new Error(d[1]);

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

    // "Schema/tabel eco memang tidak ada" = mode legacy. Galat lain (jaringan, izin,
    // token) TIDAK boleh diam-diam menjadi ruang kerja pribadi berpaket Free.
    const isMissingSchema = e =>
      ['PGRST106', 'PGRST205', '42P01', '3F000'].includes(e && e.code) ||
      /schema must be one of|invalid schema|could not find the table|(relation|schema) .* does not exist/i
        .test((e && e.message) || '');

    async function ecoAvailable() {
      if (ecoAvail !== undefined) return ecoAvail;

      const r = await eco().from('plans').select('key').limit(1);
      if (r.error && !isMissingSchema(r.error)) throw norm(r.error);

      ecoAvail = !r.error;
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

    // Hasil pemeriksaan role disimpan singkat per user agar satu refresh tidak mengulang query,
    // dan HANYA hasil yang berhasil dibaca yang disimpan. Galat tidak pernah di-cache.
    const ADMIN_TTL_MS = 60 * 1000;
    let adminCache = null;     // { id, value, at }
    let adminInflight = null;  // { id, promise }

    function clearAdminCache() { adminCache = null; adminInflight = null; }

    async function queryAdminRole(userId) {
      // Satu percobaan ulang untuk galat jaringan sementara. Galat izin/skema tidak diulang.
      for (let attempt = 0; attempt < 2; attempt++) {
        let r;
        try {
          r = await sb.from('admin_roles')
            .select('role')
            .eq('user_id', userId)
            .eq('role', 'master_admin')
            .maybeSingle();
        } catch (e) {
          if (attempt === 0) continue;
          return { value: false, error: (e && e.message) || String(e) };
        }
        if (r && r.error) {
          const transient = /failed to fetch|networkerror|load failed|timeout/i.test(r.error.message || '');
          if (attempt === 0 && transient) continue;
          return { value: false, error: r.error.message || r.error.code || 'query_admin_roles_gagal' };
        }
        return { value: !!(r && r.data && r.data.role === 'master_admin'), error: null };
      }
      return { value: false, error: 'query_admin_roles_gagal' };
    }

    // { value: boolean, error: string|null }
    // error != null berarti role TIDAK DAPAT DIPERIKSA; itu berbeda dengan "bukan Master Admin".
    async function masterAdminStatus(u) {
      if (!u || !u.id) return { value: false, error: null };
      if (adminCache && adminCache.id === u.id && Date.now() - adminCache.at < ADMIN_TTL_MS) {
        return { value: adminCache.value, error: null };
      }
      if (adminInflight && adminInflight.id === u.id) return adminInflight.promise;
      const id = u.id;
      const promise = queryAdminRole(id).then(res => {
        if (!res.error) adminCache = { id, value: res.value, at: Date.now() };
        return res;
      }).finally(() => { if (adminInflight && adminInflight.promise === promise) adminInflight = null; });
      adminInflight = { id, promise };
      return promise;
    }

    // Untuk keputusan yang menentukan jalur tulis: galat TIDAK dianggap admin (aman),
    // tetapi dicatat ke console agar tidak diam-diam.
    async function isMasterAdmin(u) {
      const r = await masterAdminStatus(u);
      if (r.error && root.console) root.console.warn('[RADAR] Role Master Admin tidak dapat diperiksa:', r.error);
      return r.value;
    }

    async function enrichedUser(u) {
      const v = toUser(u);

      if (!v) return null;

      const r = await masterAdminStatus(u);
      v.isMasterAdmin = r.value;
      // Diisi hanya bila query admin_roles gagal, supaya UI bisa menampilkan pesan yang jelas.
      v.masterAdminError = r.error || null;

      return v;
    }

    // ==========================================
    // LEGACY RADAR NOTA
    // ==========================================

    // Kandidat nama kolom/nilai sama dengan yang dipakai modul Radar Nota.
    // status: active | expired | canceled | inactive | none | unknown
    const SUB_STATUS = ['status', 'subscription_status', 'plan_status', 'state'];
    const SUB_END = ['current_period_end', 'expires_at', 'expired_at', 'end_date', 'ends_at', 'valid_until', 'premium_until', 'period_end', 'end_at'];
    const SUB_ACTIVE = ['active', 'aktif', 'paid', 'premium', 'trialing'];
    const SUB_EXPIRED = ['expired', 'kedaluwarsa', 'ended'];
    const SUB_CANCELED = ['canceled', 'cancelled', 'dibatalkan'];
    const SUB_INACTIVE = ['inactive', 'nonaktif', 'free', 'pending', 'unpaid'];

    async function legacyPremium(userId) {
      const result = (status, value) => ({ status, value });
      try {
        const r = await sb.from('subscriptions').select('*');
        if (r.error) return result('unknown', null);

        // Master Admin bisa melihat baris orang lain lewat RLS: saring menurut kolom pemilik yang ada.
        const owner = x => x.user_id || x.profile_id || x.owner_id || x.uid;
        const rows = (r.data || []).filter(x => !owner(x) || owner(x) === userId);
        const configured = !!(L.statusColumn && L.activeValues && L.activeValues.length);
        // Tanpa konfigurasi, "tidak ada baris" belum tentu berarti bukan Premium.
        if (!rows.length) return result('none', configured ? false : null);

        const states = rows.map(x => {
          const col = configured ? L.statusColumn : SUB_STATUS.find(k => k in x);
          if (!col || !(col in x)) return 'unknown';
          const v = configured ? x[col] : String(x[col]).toLowerCase();
          const endCol = L.endColumn || SUB_END.find(k => k in x);
          const end = endCol ? x[endCol] : null;
          const ended = !!end && new Date(end).getTime() <= Date.now();
          const plan = String(x.plan || x.plan_key || x.tier || '').toLowerCase();
          if ((configured ? L.activeValues : SUB_ACTIVE).includes(v)) {
            if (plan === 'free' || plan === 'gratis') return 'inactive';
            return ended ? 'expired' : 'active';
          }
          const low = String(v).toLowerCase();
          if (SUB_EXPIRED.includes(low)) return 'expired';
          if (SUB_CANCELED.includes(low)) return 'canceled';
          if (SUB_INACTIVE.includes(low)) return 'inactive';
          return configured ? 'inactive' : 'unknown';
        });

        const status = ['active', 'unknown', 'expired', 'canceled', 'inactive'].find(k => states.includes(k));
        return result(status, status === 'active' ? true : status === 'unknown' ? null : false);
      } catch (e) {
        return result('unknown', null);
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
    // BACA DATA MODUL
    // ==========================================

    // Supabase membatasi 1000 baris per permintaan; baca sampai habis.
    async function selectAll(table, columns, orgId, order) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = ok(await eco().from(table).select(columns).eq('org_id', orgId)
          .order(order, { ascending: true }).range(from, from + 999)) || [];
        out.push(...rows);
        if (rows.length < 1000) return out;
      }
    }

    const REF_PREFIX = 'No. referensi: ';
    function splitRef(text) {
      const lines = String(text || '').split('\n');
      if (!lines[0].startsWith(REF_PREFIX)) return { reference: '', description: text || '' };
      return { reference: lines[0].slice(REF_PREFIX.length), description: lines.slice(1).join('\n') };
    }

    const round2 = n => Math.round(n * 100) / 100;

    async function postedLines(orgId, from, to) {
      await writeBlocked();
      const [journals, lines] = await Promise.all([
        selectAll('accounting_journals', 'id, journal_number, journal_date, description, status', orgId, 'journal_date'),
        selectAll('accounting_journal_lines', 'id, journal_id, account_id, description, debit, credit, line_order', orgId, 'id')
      ]);
      const posted = new Map(journals
        .filter(j => j.status === 'posted' && (!from || j.journal_date >= from) && (!to || j.journal_date <= to))
        .map(j => [j.id, j]));
      return lines.filter(l => posted.has(l.journal_id))
        .map(l => Object.assign({ journal: posted.get(l.journal_id) }, l))
        .sort((a, b) => a.journal.journal_date.localeCompare(b.journal.journal_date) ||
          a.journal.journal_number.localeCompare(b.journal.journal_number));
    }

    async function accountTotals(orgId, from, to) {
      const [lines, accounts] = await Promise.all([
        postedLines(orgId, from, to),
        selectAll('accounting_accounts', 'id, code, name, account_type', orgId, 'code')
      ]);
      return accounts.map(a => {
        const mine = lines.filter(l => l.account_id === a.id);
        return { code: a.code, name: a.name, type: a.account_type, count: mine.length,
          debit: mine.reduce((s, l) => s + Number(l.debit), 0), credit: mine.reduce((s, l) => s + Number(l.credit), 0) };
      }).filter(a => a.count);
    }

    // ==========================================
    // ADAPTER API
    // ==========================================

    const notaClouds = new Map();

    return {
      mode: 'supabase',

      notaCloud(userId, orgId) {
        const key = userId + '|' + orgId;
        if (!notaClouds.has(key)) {
          notaClouds.set(key, root.RadarNota.SupabaseCloud(sb, userId, cfg.nota, orgId));
        }
        return notaClouds.get(key);
      },

      // ----------------------------------------
      // SYSTEM
      // ----------------------------------------

      async ecoMode() {
        return (await ecoAvailable()) ? 'eco' : 'legacy';
      },

      async getSession() {
        const r = await sb.auth.getUser();
        const e = r && r.error;
        // Jaringan putus bukan berarti sesi habis: jangan diam-diam menampilkan layar masuk.
        if (e && (e.name === 'AuthRetryableFetchError' || /failed to fetch|networkerror|load failed/i.test(e.message || ''))) {
          throw new Error('Sesi tidak dapat diperiksa: ' + e.message);
        }
        return enrichedUser(r && r.data && r.data.user ? r.data.user : null);
      },

      // Keluar dari tab lain, token tidak bisa diperbarui, atau tautan pemulihan.
      onAuthChange(handler) {
        if (!sb.auth.onAuthStateChange) return;
        // setTimeout: supabase-js melarang memanggil API auth langsung di dalam callback.
        sb.auth.onAuthStateChange((event, session) => {
          clearAdminCache();
          setTimeout(() => handler(event, session && session.user ? session.user.id : null), 0);
        });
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
        clearAdminCache();
        ok(await sb.auth.signOut());
        notaClouds.clear();
      },

      async isMasterAdmin() {
        return isMasterAdmin(await me());
      },

      // ----------------------------------------
      // ORGANIZATIONS
      // ----------------------------------------

      async listOrgs() {
        const u = await me();

        // Sesi tidak terbaca bukan berarti "belum punya organisasi".
        if (!u) throw new Error('not_authenticated');

        if (!(await ecoAvailable())) {
          return [{
            id: 'personal',
            name: 'Ruang kerja pribadi',
            segment: 'umkm',
            role: 'owner'
          }];
        }

        const admin = await isMasterAdmin(u);

        // Membership aktif milik user adalah sumber daftar organisasi yang
        // paling spesifik dan tetap tersedia untuk Master Admin. Jangan
        // mengandalkan daftar lintas organisasi: policy RLS dapat membatasi
        // query organizations meskipun akun memiliki role master_admin.
        const memberships = ok(await eco()
          .from('org_members')
          .select('role_key, organizations(id, name, segment)')
          .eq('user_id', u.id)
          .eq('status', 'active')) || [];

        const byId = new Map();
        memberships.filter(r => r.organizations).forEach(r => {
          const o = r.organizations;
          byId.set(o.id, {
            id: o.id,
            name: o.name,
            segment: o.segment,
            role: r.role_key,
            is_master_admin: admin,
            is_member: true   // dari org_members.status='active' milik user sendiri
          });
        });

        // Untuk Master Admin, tambahkan organisasi lain yang memang terlihat
        // oleh RLS. Jika query ini gagal/kosong, membership aktif di atas tetap
        // dipakai; kegagalan query tambahan tidak boleh mengosongkan homepage.
        if (admin) {
          let listError = null;
          try {
            const visible = await eco()
              .from('organizations')
              .select('id, name, segment')
              .order('name', { ascending: true });
            if (visible.error) listError = visible.error.message || visible.error.code || 'query_organizations_gagal';
            else if (Array.isArray(visible.data)) {
              visible.data.forEach(o => {
                if (!byId.has(o.id)) byId.set(o.id, {
                  id: o.id, name: o.name, segment: o.segment,
                  role: 'owner', is_master_admin: true,
                  is_member: false   // hanya terlihat lewat hak Master Admin, BUKAN anggota; 'role' di atas hanya untuk tampilan lama
                });
              });
            }
          } catch (e) { listError = (e && e.message) || String(e); }
          // Membership tetap dipakai bila ada. Tetapi bila tidak ada satu pun organisasi DAN
          // daftar lintas organisasi gagal dibaca, itu galat, bukan "belum punya organisasi".
          if (listError && !byId.size) {
            throw new Error('Master Admin terdeteksi, tetapi daftar organisasi tidak dapat dibaca: ' + listError);
          }
        }

        return Array.from(byId.values()).sort((a, b) =>
          String(a.name || '').localeCompare(String(b.name || ''), 'id')
        );
      },

      async getOrg(id) {
        const u = await requireUser();

        const [prem, admin, hasEco] = await Promise.all([
          legacyPremium(u.id),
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
            legacy_premium: prem.value,
            legacy_premium_status: prem.status,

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
          // Keanggotaan AKTIF yang sebenarnya (bukan role palsu untuk Master Admin). Dipakai gating tampilan Radar Sign.
          is_member: members.some(x => x.user_id === u.id && x.status === 'active'),
          members,
          branches: ok(b) || [],
          departments: ok(d) || [],

          // null = baris langganan tidak terbaca/belum ada; UI menampilkannya apa adanya.
          sub: ok(s) || null,

          addons: ok(a) || [],

          usage: {
            tx: 0,
            storage_mb: 0
          },

          waitlist: [],
          audit: [],
          legacy_premium: prem.value,
          legacy_premium_status: prem.status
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

      // Audit akses Master Admin ke Sign (usulan P4). Upaya terbaik: bila fungsi belum ada atau gagal,
      // Sign tetap berjalan. Penegakan akses ada di database (policy RESTRICTIVE + trigger), bukan di sini.
      async signEnter(orgId) {
        try {
          const r = await eco().rpc('sign_enter', { p_org: orgId });
          return r && !r.error ? r.data : null;
        } catch (e) { return null; }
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

      // ========================================
      // INVENTORY (migration 20261215000100)
      // ========================================

      async inventoryLoad(orgId) {
        requireValue(orgId, 'invalid_org_id');
        await writeBlocked();
        const [products, warehouses, categories, movements] = await Promise.all([
          selectAll('inventory_products', 'id, sku, barcode, name, unit, min_stock, unit_cost, category_id, active', orgId, 'name'),
          selectAll('inventory_warehouses', 'id, name, code, active', orgId, 'name'),
          selectAll('inventory_categories', 'id, name', orgId, 'name'),
          selectAll('inventory_movements', 'id, product_id, warehouse_id, movement_type, quantity_delta, unit_cost, reference, notes, created_at', orgId, 'created_at')
        ]);
        return {
          products: products.map(p => Object.assign({}, p, { cost: Number(p.unit_cost || 0), barcode: p.barcode || '' })),
          warehouses: warehouses.filter(w => w.active !== false),
          categories,
          movements: movements.map(m => Object.assign({}, m, { type: m.movement_type }))
        };
      },

      async inventorySaveProduct(orgId, p) {
        await writeBlocked();
        let categoryId = null;
        const categoryName = (p.category_name || '').trim();
        if (categoryName) {
          const list = await selectAll('inventory_categories', 'id, name', orgId, 'name');
          const found = list.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
          categoryId = found ? found.id : ok(await eco().from('inventory_categories')
            .insert({ org_id: orgId, name: categoryName }).select('id').single()).id;
        }
        const r = await eco().from('inventory_products').insert({
          org_id: orgId, category_id: categoryId, sku: p.sku, barcode: p.barcode || null, name: p.name,
          unit: p.unit || 'pcs', min_stock: p.min_stock || 0, unit_cost: Math.round(p.cost || 0)
        });
        if (r.error && r.error.code === '23505') throw new Error('SKU sudah digunakan.');
        ok(r);
      },

      async inventoryAddWarehouse(orgId, w) {
        await writeBlocked();
        const code = (w.code || w.name.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'GDG').toUpperCase();
        const r = await eco().from('inventory_warehouses').insert({ org_id: orgId, name: w.name, code });
        if (r.error && r.error.code === '23505') throw new Error('Kode gudang sudah digunakan.');
        ok(r);
      },

      async inventoryRecordMovement(orgId, m) {
        await writeBlocked();
        ok(await eco().rpc('inventory_record_movement', {
          p_org: orgId, p_product: m.product_id, p_warehouse: m.warehouse_id, p_type: m.type,
          p_quantity: m.quantity, p_unit_cost: Math.round(m.unit_cost || 0), p_reference: null, p_notes: m.notes || null
        }));
      },

      async inventoryTransferStock(orgId, m) {
        await writeBlocked();
        requireValue(m.to_warehouse_id, 'Pilih gudang tujuan.');
        ok(await eco().rpc('inventory_transfer_stock', {
          p_org: orgId, p_product: m.product_id, p_from_warehouse: m.warehouse_id,
          p_to_warehouse: m.to_warehouse_id, p_quantity: m.quantity, p_notes: m.notes || null
        }));
      },

      // ========================================
      // TAX (migration 20261216000100)
      // ========================================

      async taxList(orgId) {
        requireValue(orgId, 'invalid_org_id');
        await writeBlocked();
        return (await selectAll('tax_records', '*', orgId, 'transaction_date')).reverse();
      },

      async taxCreate(orgId, data) {
        await writeBlocked();
        const u = await requireUser();
        const row = {};
        Object.keys(data).forEach(k => { row[k] = data[k] === '' ? null : data[k]; });
        ok(await eco().from('tax_records').insert(Object.assign(row, { org_id: orgId, created_by: u.id })));
      },

      // ========================================
      // ACCOUNTING (migration 20261215000300)
      // ========================================

      async accountingListAccounts(orgId) {
        await writeBlocked();
        return selectAll('accounting_accounts', '*', orgId, 'code');
      },

      async accountingListPeriods(orgId) {
        await writeBlocked();
        return (await selectAll('accounting_periods', '*', orgId, 'start_date')).reverse();
      },

      async accountingListJournals(orgId) {
        await writeBlocked();
        return (await selectAll('accounting_journals', '*', orgId, 'journal_date')).reverse();
      },

      async accountingCreateAccount(orgId, data) {
        await writeBlocked();
        const r = await eco().from('accounting_accounts').insert(Object.assign({}, data, { org_id: orgId }));
        if (r.error && r.error.code === '23505') throw new Error('Kode akun sudah digunakan.');
        ok(r);
      },

      async accountingCreatePeriod(orgId, data) {
        await writeBlocked();
        const r = await eco().from('accounting_periods').insert(Object.assign({}, data, { org_id: orgId }));
        if (r.error && r.error.code === '23505') throw new Error('Nama atau tanggal mulai periode sudah dipakai.');
        ok(r);
      },

      async accountingCreateJournal(orgId, data) {
        await writeBlocked();
        const u = await requireUser();
        const r = await eco().from('accounting_journals')
          .insert(Object.assign({}, data, { org_id: orgId, created_by: u.id })).select('id').single();
        if (r.error && r.error.code === '23505') throw new Error('Nomor jurnal sudah digunakan.');
        return ok(r).id;
      },

      async accountingAddJournalLine(orgId, journalId, line) {
        await writeBlocked();
        ok(await eco().from('accounting_journal_lines')
          .insert(Object.assign({}, line, { org_id: orgId, journal_id: journalId })));
      },

      async accountingPostJournal(orgId, journalId) {
        await writeBlocked();
        ok(await eco().rpc('accounting_post_journal', { p_org_id: orgId, p_journal_id: journalId }));
      },

      async accountingGetLedger(orgId, accountId, from, to) {
        const lines = await postedLines(orgId, from, to);
        return lines.filter(l => l.account_id === accountId).map(l => ({
          journal_date: l.journal.journal_date, journal_number: l.journal.journal_number,
          description: l.journal.description, line_description: l.description,
          debit: Number(l.debit), credit: Number(l.credit)
        }));
      },

      async accountingGetTrialBalance(orgId, from, to) {
        return (await accountTotals(orgId, from, to)).map(a => ({
          Kode: a.code, Akun: a.name, Debit: round2(a.debit), Kredit: round2(a.credit), Saldo: round2(a.debit - a.credit)
        }));
      },

      async accountingGetProfitLoss(orgId, from, to) {
        const rows = (await accountTotals(orgId, from, to))
          .filter(a => a.type === 'revenue' || a.type === 'expense')
          .map(a => ({ Kode: a.code, Akun: a.name, Kelompok: a.type === 'revenue' ? 'Pendapatan' : 'Beban',
            Jumlah: round2(a.type === 'revenue' ? a.credit - a.debit : a.debit - a.credit) }));
        if (rows.length) {
          rows.push({ Kode: '', Akun: 'Laba (rugi) bersih', Kelompok: '',
            Jumlah: round2(rows.reduce((s, r) => s + (r.Kelompok === 'Beban' ? -r.Jumlah : r.Jumlah), 0)) });
        }
        return rows;
      },

      async accountingGetBalanceSheet(orgId, to) {
        const totals = await accountTotals(orgId, null, to);
        const names = { asset: 'Aset', liability: 'Kewajiban', equity: 'Modal' };
        const rows = totals.filter(a => names[a.type]).map(a => ({ Kode: a.code, Akun: a.name, Kelompok: names[a.type],
          Jumlah: round2(a.type === 'asset' ? a.debit - a.credit : a.credit - a.debit) }));
        const earnings = totals.filter(a => a.type === 'revenue' || a.type === 'expense')
          .reduce((s, a) => s + a.credit - a.debit, 0);
        if (rows.length || earnings) {
          rows.push({ Kode: '', Akun: 'Laba (rugi) berjalan', Kelompok: 'Modal', Jumlah: round2(earnings) });
        }
        return rows;
      },

      // ========================================
      // EXPENSE (migration 20261215000400-000700)
      // ========================================

      async expenseLoad(orgId) {
        requireValue(orgId, 'invalid_org_id');
        await writeBlocked();
        const [categories, vendors, transactions, budgets, recurring, settings, audit] = await Promise.all([
          selectAll('expense_categories', 'id, name, color, is_active', orgId, 'name'),
          selectAll('expense_vendors', 'id, name, contact_name, notes, is_active', orgId, 'name'),
          selectAll('expense_transactions', '*', orgId, 'transaction_date'),
          selectAll('expense_budgets', 'id, category_id, period_start, amount', orgId, 'period_start'),
          selectAll('expense_recurring', 'id, title, amount, category_id, frequency, next_date, is_active', orgId, 'next_date'),
          eco().from('expense_settings').select('approval_required, approval_limit').eq('org_id', orgId).maybeSingle(),
          eco().from('expense_audit_logs').select('id, action, metadata, created_at').eq('org_id', orgId)
            .order('created_at', { ascending: false }).limit(200)
        ]);
        const s = ok(settings);
        return {
          version: 1,
          categories: categories.filter(c => c.is_active !== false),
          vendors: vendors.map(v => ({ id: v.id, name: v.name, contact: v.contact_name || '', notes: v.notes || '' })),
          transactions: transactions.reverse().map(t => ({
            id: t.id, title: t.title, amount: Number(t.amount), date: t.transaction_date,
            category_id: t.category_id, vendor_id: t.vendor_id, payment_method: t.payment_method,
            description: splitRef(t.description).description, reference: t.reference_number || splitRef(t.description).reference, status: t.status,
            rejection_reason: t.rejection_reason, created_by: t.created_by
          })),
          budgets: budgets.map(b => ({ id: b.id, category_id: b.category_id, month: String(b.period_start).slice(0, 7), amount: Number(b.amount) })),
          recurring: recurring.map(r => ({ id: r.id, title: r.title, amount: Number(r.amount), category_id: r.category_id,
            frequency: r.frequency, next_date: r.next_date, active: r.is_active })),
          audit: (ok(audit) || []).map(a => ({ id: a.id, action: a.action, created_at: a.created_at,
            description: [a.metadata && a.metadata.transaction_number, a.metadata && (a.metadata.new_status || a.metadata.status)].filter(Boolean).join(' · ') })),
          settings: { currency: 'IDR', approvalRequired: s ? s.approval_required : true, approvalLimit: s ? Number(s.approval_limit) : 1000000 }
        };
      },

      async expenseCreate(orgId, t) {
        await writeBlocked();
        // Database melarang client mengubah transaksi (migration 000700) dan RPC buat tidak menerima
        // nomor referensi, jadi referensi disimpan sebagai baris pertama catatan.
        const description = [t.reference ? REF_PREFIX + t.reference : '', t.description || ''].filter(Boolean).join('\n');
        const id = ok(await eco().rpc('expense_create_transaction', {
          p_org_id: orgId, p_title: t.title, p_category_id: t.category_id, p_amount: t.amount,
          p_transaction_date: t.date, p_vendor_id: t.vendor_id || null,
          p_description: description || null, p_payment_method: t.payment_method || 'cash'
        }));
        try {
          ok(await eco().rpc('expense_submit_transaction', { p_org_id: orgId, p_transaction_id: id }));
        } catch (e) {
          throw new Error('Pengeluaran tersimpan sebagai draft tetapi belum diajukan: ' + e.message);
        }
        return id;
      },

      async expenseSubmit(orgId, id) {
        await writeBlocked();
        ok(await eco().rpc('expense_submit_transaction', { p_org_id: orgId, p_transaction_id: id }));
      },

      async expenseDecide(orgId, id, status, reason) {
        await writeBlocked();
        ok(status === 'approved'
          ? await eco().rpc('expense_approve_transaction', { p_org_id: orgId, p_transaction_id: id, p_note: null })
          : await eco().rpc('expense_reject_transaction', { p_org_id: orgId, p_transaction_id: id, p_reason: reason }));
      },

      async expenseMarkPaid(orgId, id) {
        await writeBlocked();
        ok(await eco().rpc('expense_mark_paid', { p_org_id: orgId, p_transaction_id: id, p_reference_number: null }));
      },

      async expenseAddCategory(orgId, name) {
        await writeBlocked();
        const u = await requireUser();
        const r = await eco().from('expense_categories').insert({ org_id: orgId, name, created_by: u.id });
        if (r.error && r.error.code === '23505') throw new Error('Kategori sudah tersedia.');
        ok(r);
      },

      async expenseAddVendor(orgId, v) {
        await writeBlocked();
        const u = await requireUser();
        ok(await eco().from('expense_vendors').insert({ org_id: orgId, name: v.name, contact_name: v.contact || null, notes: v.notes || null, created_by: u.id }));
      },

      async expenseSaveBudget(orgId, b) {
        await writeBlocked();
        const u = await requireUser();
        const [y, m] = b.month.split('-').map(Number);
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        ok(await eco().from('expense_budgets').upsert({
          org_id: orgId, category_id: b.category_id, period_start: b.month + '-01', period_end: b.month + '-' + last,
          amount: b.amount, created_by: u.id
        }, { onConflict: 'org_id,category_id,period_start,period_end' }));
      },

      async expenseAddRecurring(orgId, r) {
        await writeBlocked();
        const u = await requireUser();
        ok(await eco().from('expense_recurring').insert({
          org_id: orgId, title: r.title, amount: r.amount, category_id: r.category_id, frequency: r.frequency,
          start_date: r.next_date, next_date: r.next_date, created_by: u.id
        }));
      },

      async expenseSetRecurring(orgId, id, active) {
        await writeBlocked();
        ok(await eco().from('expense_recurring').update({ is_active: active }).eq('org_id', orgId).eq('id', id));
      },

      async expenseSaveSettings(orgId, s) {
        await writeBlocked();
        ok(await eco().from('expense_settings').upsert({
          org_id: orgId, approval_required: s.approvalRequired, approval_limit: s.approvalLimit
        }, { onConflict: 'org_id' }));
      },

      // ----------------------------------------
      // WAITLIST / PRODUCTION GUARDS
      // ----------------------------------------

      async toggleWaitlist() {
        throw new Error('belum_diimplementasikan');
      },

      // Katalog paket dan produk produksi: eco.plans dan eco.products (hanya-baca). Gagal baca = galat, TANPA fallback.
      async loadCatalog() {
        if (!(await ecoAvailable())) throw new Error('catalog_unavailable: schema eco belum tersedia');
        const [p, pr] = await Promise.all([
          eco().from('plans').select('key, name, price_monthly, trial_days, features, is_active'),
          eco().from('products').select('*')
        ]);
        const plans = ok(p), products = ok(pr);
        if (!Array.isArray(plans) || !plans.length) throw new Error('catalog_plans_empty');
        if (!Array.isArray(products) || !products.length) throw new Error('catalog_products_empty');
        return { plans, products };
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
      // Dibaca sebelum createClient karena supabase-js menghapus hash setelah memprosesnya.
      const hash = (root.location && root.location.hash) || '';
      root.__authRecovery = /type=recovery/.test(hash);
      const hashError = /error_description=([^&]+)/.exec(hash);
      root.__authLinkError = hashError ? decodeURIComponent(hashError[1].replace(/\+/g, ' ')) : null;

      if (!root.supabase || !root.supabase.createClient) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');

          s.src = C.supabaseJsUrl ||
            'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';

          const timer = setTimeout(() => reject(new Error('Waktu habis memuat supabase-js')), 15000);
          s.onload = () => { clearTimeout(timer); resolve(); };

          s.onerror = () => {
            clearTimeout(timer);
            reject(new Error('Gagal memuat supabase-js'));
          };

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
            detectSessionInUrl: true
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
