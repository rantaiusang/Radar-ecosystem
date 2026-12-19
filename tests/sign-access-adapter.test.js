// Menguji bahwa adapter melaporkan keanggotaan AKTIF yang sebenarnya (is_member), terpisah dari role tampilan Master Admin.
// Klien Supabase PALSU: bukan bukti terhadap Supabase sungguhan. Penegakan akses sebenarnya diuji di supabase/tests/sign_master.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = globalThis;
require('../portal/src/adapter-supabase.js');

const ME = { id: 'u-master', email: 'm@contoh.id', user_metadata: {} };
function fake({ admin, memberships, orgs, members }) {
  const chain = (schema, table) => {
    let cols = '';
    const api = {
      select: c => { cols = c || ''; return api; }, eq: () => api, order: () => api, in: () => api,
      limit: async () => ({ data: [], error: null }),
      single: async () => ({ data: table === 'organizations' ? orgs[0] : {}, error: null }),
      maybeSingle: async () => ({ data: table === 'admin_roles' ? (admin ? { role: 'master_admin' } : null) : null, error: null }),
      then: res => {
        let data = [];
        if (schema === 'eco' && table === 'org_members') data = /organizations\(/.test(cols) ? memberships : members;
        else if (schema === 'eco' && table === 'organizations') data = orgs;
        res({ data, error: null });
      }
    };
    return api;
  };
  return { auth: { getUser: async () => ({ data: { user: ME } }) }, from: t => chain(null, t), schema: s => ({ from: t => chain(s, t), rpc: async () => ({ data: null, error: null }) }) };
}
const O_T = { id: 'o-test', name: 'Uji', segment: 'umkm' }, O_C = { id: 'o-cust', name: 'Pelanggan', segment: 'umkm' };

test('listOrgs: Master Admin anggota aktif org uji -> is_member true; org pelanggan yang hanya terlihat -> is_member false', async () => {
  const a = window.RadarSupabaseAdapter(fake({ admin: true, memberships: [{ role_key: 'owner', organizations: O_T }], orgs: [O_T, O_C], members: [] }), {});
  const list = await a.listOrgs();
  const t = list.find(o => o.id === 'o-test'), c = list.find(o => o.id === 'o-cust');
  assert.equal(t.is_member, true);
  assert.equal(c.is_member, false, 'tidak boleh dianggap anggota walau role tampilan "owner"');
});

test('listOrgs: pengguna biasa hanya memiliki org keanggotaannya, is_member true', async () => {
  const a = window.RadarSupabaseAdapter(fake({ admin: false, memberships: [{ role_key: 'employee', organizations: O_C }], orgs: [O_C], members: [] }), {});
  const list = await a.listOrgs();
  assert.equal(list.length, 1); assert.equal(list[0].is_member, true);
});

test('getOrg: is_member hanya true untuk baris org_members berstatus active milik user sendiri', async () => {
  const mk = members => window.RadarSupabaseAdapter(fake({ admin: true, memberships: [], orgs: [O_C], members }), {});
  assert.equal((await mk([{ user_id: 'u-master', role_key: 'owner', status: 'active' }]).getOrg('o-cust')).is_member, true);
  assert.equal((await mk([{ user_id: 'u-master', role_key: 'owner', status: 'suspended' }]).getOrg('o-cust')).is_member, false, 'nonaktif');
  assert.equal((await mk([{ user_id: 'u-master', role_key: 'owner', status: 'invited' }]).getOrg('o-cust')).is_member, false, 'undangan');
  assert.equal((await mk([{ user_id: 'lain', role_key: 'owner', status: 'active' }]).getOrg('o-cust')).is_member, false, 'bukan anggota');
});

test('signEnter: galat/ketiadaan fungsi tidak melempar (audit upaya terbaik)', async () => {
  const f = fake({ admin: true, memberships: [], orgs: [], members: [] });
  f.schema = () => ({ from: () => ({ select: () => ({ limit: async () => ({ data: [], error: null }) }) }), rpc: async () => { throw new Error('function not found'); } });
  const a = window.RadarSupabaseAdapter(f, {});
  assert.equal(await a.signEnter('o-test'), null);
});

