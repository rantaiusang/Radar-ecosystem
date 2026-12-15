// Menguji portal/src/adapter-supabase.js dengan klien Supabase PALSU. Bukan bukti terhadap Supabase sungguhan.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = globalThis;
require('../portal/src/adapter-supabase.js');

const U = { id: 'u-1', email: 'andi@contoh.id', user_metadata: { full_name: 'Andi Pratama' } };
function fake({ ecoAvailable = false, subs = [], signIn, calls = [] } = {}) {
  const chain = (table, schema) => {
    const q = { _t: table, _s: schema };
    const api = {
      select: () => api, eq: () => api, limit: async () => ({ data: [], error: ecoAvailable || schema !== 'eco' ? null : { message: 'The schema must be one of the following: public' } }),
      then: res => res({ data: table === 'subscriptions' && !schema ? subs : [], error: null }),
      insert: async () => { calls.push(['insert', schema, table]); return { error: null }; },
      delete: () => api, single: async () => ({ data: {}, error: null }), maybeSingle: async () => ({ data: null, error: null })
    };
    return api;
  };
  return { calls,
    auth: { getUser: async () => ({ data: { user: U } }), signOut: async () => { calls.push(['signOut']); },
      signInWithPassword: async c => signIn ? signIn(c) : ({ data: { user: U }, error: null }) },
    from: t => chain(t, null),
    schema: s => ({ from: t => chain(t, s), rpc: async (n, a) => { calls.push(['rpc', s, n]); return { data: 'x', error: null }; } }) };
}
const L = { statusColumn: 'status', activeValues: ['active'], endColumn: 'current_period_end' };
const future = new Date(Date.now() + 864e5 * 5).toISOString(), past = new Date(Date.now() - 864e5).toISOString();

test('signIn memakai signInWithPassword dan memetakan galat', async () => {
  let a = window.RadarSupabaseAdapter(fake(), {});
  assert.equal((await a.signIn('a@b.id', 'x')).email, 'andi@contoh.id');
  a = window.RadarSupabaseAdapter(fake({ signIn: async () => ({ data: null, error: { message: 'Invalid login credentials' } }) }), {});
  await assert.rejects(() => a.signIn('a@b.id', 'salah'), /invalid_credentials/);
  a = window.RadarSupabaseAdapter(fake({ signIn: async () => ({ data: null, error: { message: 'Email not confirmed' } }) }), {});
  await assert.rejects(() => a.signIn('a@b.id', 'x'), /email_not_confirmed/);
});

test('mode legacy: tanpa schema eco -> ruang kerja pribadi virtual, tanpa menulis apa pun', async () => {
  const f = fake({ ecoAvailable: false, subs: [{ status: 'active', current_period_end: future }] });
  const a = window.RadarSupabaseAdapter(f, { legacy: L });
  assert.equal(await a.ecoMode(), 'legacy');
  const orgs = await a.listOrgs();
  assert.equal(orgs.length, 1); assert.equal(orgs[0].id, 'personal');
  const o = await a.getOrg('personal');
  assert.equal(o.legacy_only, true); assert.equal(o.legacy_premium, true); assert.equal(o.sub.source, 'legacy_nota_premium'); assert.equal(o.sub.plan_key, 'free');
  for (const fn of [() => a.createOrg('Toko', 'umkm'), () => a.addMember('personal', 'u', 'sales'), () => a.setMemberRole('personal', 'u', 'sales'),
    () => a.removeMember('personal', 'u'), () => a.addBranch('personal', 'x'), () => a.addDepartment('personal', 'x'), () => a.removeStructure('personal', 'branch', '1')])
    await assert.rejects(fn, /legacy_mode/);
  assert.deepEqual(f.calls.filter(c => c[0] !== 'signOut'), [], 'tidak ada insert/rpc yang terkirim');
  await assert.rejects(() => a.simulatePlanChange(), /dinonaktifkan/);
});

test('status Premium dibaca hanya-baca: aktif / kedaluwarsa / dibatalkan / tak dikonfigurasi', async () => {
  const prem = async (subs, legacy) => (await window.RadarSupabaseAdapter(fake({ subs }), { legacy }).getOrg('personal')).legacy_premium;
  assert.equal(await prem([{ status: 'active', current_period_end: future }], L), true);
  assert.equal(await prem([{ status: 'active', current_period_end: past }], L), false);
  assert.equal(await prem([{ status: 'canceled', current_period_end: future }], L), false);
  assert.equal(await prem([], L), false);
  assert.equal(await prem([{ status: 'active', current_period_end: future }], undefined), true, 'tanpa config: kolom dikenali dari baris nyata (kolom ada di server), nilai aktif dari daftar kandidat');
  assert.equal(await prem([{ foo: 'x', bar: 1 }], undefined), null, 'kolom status tidak dikenali = tidak diketahui, bukan ditebak');
  assert.equal(await prem([{ status: 'active' }], { statusColumn: 'status', activeValues: ['active'] }), true);
});

test('mode eco: penulisan lewat RPC server, bukan tabel langganan', async () => {
  const f = fake({ ecoAvailable: true });
  const a = window.RadarSupabaseAdapter(f, { legacy: L });
  assert.equal(await a.ecoMode(), 'eco');
  await a.createOrg('Toko Berkah', 'umkm'); await a.addMember('o', 'u', 'sales'); await a.setMemberRole('o', 'u', 'cashier'); await a.removeMember('o', 'u');
  assert.deepEqual(f.calls.filter(c => c[0] === 'rpc').map(c => c[2]), ['create_organization', 'add_member', 'set_member_role', 'remove_member']);
  assert.ok(!f.calls.some(c => c[2] === 'org_subscriptions'), 'adapter tidak pernah menulis langganan');
});

test('boot: tanpa url/anon key tetap mock, tidak menyentuh jaringan', async () => {
  window.RADAR_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: '' };
  window.RadarData = { mode: 'mock' };
  assert.equal((await window.RadarBoot()).mode, 'mock');
  window.RADAR_CONFIG = {}; assert.equal((await window.RadarBoot()).mode, 'mock');
});

test('keamanan: tidak ada service-role key / secret di sumber portal', () => {
  const fs = require('node:fs'), path = require('node:path');
  const dir = path.join(__dirname, '..', 'portal', 'src');
  for (const f of fs.readdirSync(dir)) {
    const t = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.ok(!/service_role\s*[:=]\s*['"]/i.test(t) && !/eyJ[A-Za-z0-9_-]{20,}\./.test(t), `${f}: ada kandidat secret/JWT`);
  }
});
