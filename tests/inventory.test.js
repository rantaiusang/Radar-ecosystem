const test = require('node:test');
const assert = require('node:assert/strict');
const store = new Map();
globalThis.localStorage = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k,v) { store.set(k,String(v)); },
  removeItem(k) { store.delete(k); }
};
globalThis.self = globalThis;
require('../portal/src/inventory.js');
const I = globalThis.RadarInventory;
const ctx = { orgId:'inventory-test-org', D:{mode:'mock'}, render(){}, toast(message,error){ this.lastToast={message,error:!!error}; } };
const form = (kind, values) => ({ dataset:{form:kind}, querySelector(selector){ const name=(selector.match(/name="([^"]+)/)||[])[1]; return {value:values[name] == null ? '' : String(values[name])}; } });
const tick = () => new Promise(resolve=>setImmediate(resolve));

test('inventory demo memuat ringkasan dan data contoh per organisasi', async () => {
  I.reset(); I.view(ctx); await tick();
  const html=I.view(ctx);
  assert.match(html,/RADAR Inventory/);
  assert.match(html,/Total barang/);
  assert.match(html,/Beras Premium 5 kg/);
});

test('stok keluar tidak boleh membuat stok negatif', async () => {
  const bad=form('inv-movement',{type:'out',product_id:'p-rice',warehouse_id:'wh-main',to_warehouse_id:'',quantity:999,unit_cost:0,notes:'uji stok negatif'});
  await I.submit(bad,ctx);
  assert.equal(ctx.lastToast.error,true);
  assert.match(ctx.lastToast.message,/Stok tidak cukup/);
});

test('pergerakan stok dan transfer antar gudang dicatat di kartu stok', async () => {
  const out=form('inv-movement',{type:'out',product_id:'p-rice',warehouse_id:'wh-main',to_warehouse_id:'',quantity:2,unit_cost:68000,notes:'uji keluar'});
  await I.submit(out,ctx);
  assert.equal(ctx.lastToast.error,false);
  let html=I.view(ctx);
  assert.match(html,/uji keluar/);
  const transfer=form('inv-movement',{type:'transfer',product_id:'p-rice',warehouse_id:'wh-main',to_warehouse_id:'wh-store',quantity:3,unit_cost:0,notes:'uji transfer'});
  await I.submit(transfer,ctx);
  html=I.view(ctx);
  assert.match(html,/uji transfer/);
  assert.match(html,/Transfer keluar/);
  assert.match(html,/Transfer masuk/);
});
