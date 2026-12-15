-- RADAR INVENTORY — fondasi persediaan organisasi (aditif; schema eco).
-- Tidak mengubah tabel Radar Nota atau tabel organisasi yang sudah ada.
begin;

create table if not exists eco.inventory_categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);
create index if not exists inventory_categories_org_idx on eco.inventory_categories(org_id);

create table if not exists eco.inventory_warehouses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  code text not null check (char_length(btrim(code)) between 1 and 20),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id)
);
create index if not exists inventory_warehouses_org_idx on eco.inventory_warehouses(org_id);

create table if not exists eco.inventory_products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,
  category_id uuid,
  sku text not null check (char_length(btrim(sku)) between 1 and 60),
  barcode text,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  unit text not null default 'pcs' check (char_length(btrim(unit)) between 1 and 20),
  min_stock numeric(18,3) not null default 0 check (min_stock >= 0),
  unit_cost bigint not null default 0 check (unit_cost >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, sku),
  unique (org_id, id),
  constraint inventory_products_category_fk foreign key (org_id, category_id)
    references eco.inventory_categories(org_id, id) on delete restrict
);
create index if not exists inventory_products_org_idx on eco.inventory_products(org_id, active);
create index if not exists inventory_products_barcode_idx on eco.inventory_products(org_id, barcode) where barcode is not null;

create table if not exists eco.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,
  product_id uuid not null,
  warehouse_id uuid not null,
  movement_type text not null check (movement_type in ('in','out','adjustment','transfer_in','transfer_out')),
  quantity_delta numeric(18,3) not null check (quantity_delta <> 0),
  unit_cost bigint not null default 0 check (unit_cost >= 0),
  reference text,
  notes text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint inventory_movements_product_fk foreign key (org_id, product_id)
    references eco.inventory_products(org_id, id),
  constraint inventory_movements_warehouse_fk foreign key (org_id, warehouse_id)
    references eco.inventory_warehouses(org_id, id)
);
create index if not exists inventory_movements_org_time_idx on eco.inventory_movements(org_id, created_at desc);
create index if not exists inventory_movements_stock_idx on eco.inventory_movements(org_id, product_id, warehouse_id);

create or replace function eco.inventory_record_movement(
  p_org uuid, p_product uuid, p_warehouse uuid, p_type text,
  p_quantity numeric, p_unit_cost bigint default 0, p_reference text default null, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = eco, pg_temp as $$
declare
  v_current numeric(18,3);
  v_delta numeric(18,3);
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not eco.has_permission(p_org, 'inventory.write') then raise exception 'forbidden'; end if;
  if not eco.org_has_product(p_org, 'inventory') then raise exception 'product_not_in_plan'; end if;
  if p_type not in ('in','out','adjustment') or p_quantity is null or p_quantity <= 0 or p_quantity > 999999999999 then
    raise exception 'invalid_inventory_movement';
  end if;
  if p_unit_cost is null or p_unit_cost < 0 then raise exception 'invalid_unit_cost'; end if;
  perform 1 from eco.inventory_products where org_id=p_org and id=p_product and active for update;
  if not found then raise exception 'inventory_product_not_found'; end if;
  perform 1 from eco.inventory_warehouses where org_id=p_org and id=p_warehouse and active;
  if not found then raise exception 'inventory_warehouse_not_found'; end if;
  select coalesce(sum(quantity_delta),0) into v_current
    from eco.inventory_movements where org_id=p_org and product_id=p_product and warehouse_id=p_warehouse;
  v_delta := case when p_type='in' then p_quantity when p_type='out' then -p_quantity else p_quantity-v_current end;
  if v_delta = 0 then raise exception 'inventory_no_change'; end if;
  if v_current + v_delta < 0 then raise exception 'inventory_insufficient_stock'; end if;
  insert into eco.inventory_movements(org_id,product_id,warehouse_id,movement_type,quantity_delta,unit_cost,reference,notes)
  values(p_org,p_product,p_warehouse,p_type,v_delta,p_unit_cost,nullif(btrim(p_reference),''),nullif(btrim(p_notes),''))
  returning id into v_id;
  insert into eco.audit_log(org_id,actor_id,action,entity,entity_id,meta)
  values(p_org,auth.uid(),'inventory.movement','inventory_product',p_product::text,
    jsonb_build_object('movement_type',p_type,'quantity_delta',v_delta,'warehouse_id',p_warehouse));
  return v_id;
end;
$$;


create or replace function eco.inventory_transfer_stock(
  p_org uuid, p_product uuid, p_from_warehouse uuid, p_to_warehouse uuid,
  p_quantity numeric, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = eco, pg_temp as $$
declare
  v_current numeric(18,3);
  v_transfer uuid := gen_random_uuid();
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not eco.has_permission(p_org, 'inventory.write') then raise exception 'forbidden'; end if;
  if not eco.org_has_product(p_org, 'inventory') then raise exception 'product_not_in_plan'; end if;
  if p_from_warehouse = p_to_warehouse then raise exception 'inventory_same_warehouse'; end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 999999999999 then raise exception 'invalid_inventory_movement'; end if;
  perform 1 from eco.inventory_products where org_id=p_org and id=p_product and active for update;
  if not found then raise exception 'inventory_product_not_found'; end if;
  perform 1 from eco.inventory_warehouses where org_id=p_org and id=p_from_warehouse and active;
  if not found then raise exception 'inventory_warehouse_not_found'; end if;
  perform 1 from eco.inventory_warehouses where org_id=p_org and id=p_to_warehouse and active;
  if not found then raise exception 'inventory_warehouse_not_found'; end if;
  select coalesce(sum(quantity_delta),0) into v_current from eco.inventory_movements
    where org_id=p_org and product_id=p_product and warehouse_id=p_from_warehouse;
  if v_current < p_quantity then raise exception 'inventory_insufficient_stock'; end if;
  insert into eco.inventory_movements(org_id,product_id,warehouse_id,movement_type,quantity_delta,reference,notes)
  values
    (p_org,p_product,p_from_warehouse,'transfer_out',-p_quantity,v_transfer::text,nullif(btrim(p_notes),'')),
    (p_org,p_product,p_to_warehouse,'transfer_in',p_quantity,v_transfer::text,nullif(btrim(p_notes),''));
  insert into eco.audit_log(org_id,actor_id,action,entity,entity_id,meta)
  values(p_org,auth.uid(),'inventory.transfer','inventory_product',p_product::text,
    jsonb_build_object('quantity',p_quantity,'from_warehouse',p_from_warehouse,'to_warehouse',p_to_warehouse,'transfer_id',v_transfer));
  return v_transfer;
end;
$$;

alter table eco.inventory_categories enable row level security;
alter table eco.inventory_warehouses enable row level security;
alter table eco.inventory_products enable row level security;
alter table eco.inventory_movements enable row level security;

drop policy if exists inventory_categories_read on eco.inventory_categories;
create policy inventory_categories_read on eco.inventory_categories for select to authenticated using (eco.is_member(org_id));
drop policy if exists inventory_categories_write on eco.inventory_categories;
create policy inventory_categories_write on eco.inventory_categories for all to authenticated
  using (eco.has_permission(org_id,'inventory.write') and eco.org_has_product(org_id,'inventory')) with check (eco.has_permission(org_id,'inventory.write') and eco.org_has_product(org_id,'inventory'));

drop policy if exists inventory_warehouses_read on eco.inventory_warehouses;
create policy inventory_warehouses_read on eco.inventory_warehouses for select to authenticated using (eco.is_member(org_id));
drop policy if exists inventory_warehouses_write on eco.inventory_warehouses;
create policy inventory_warehouses_write on eco.inventory_warehouses for all to authenticated
  using (eco.has_permission(org_id,'inventory.write') and eco.org_has_product(org_id,'inventory')) with check (eco.has_permission(org_id,'inventory.write') and eco.org_has_product(org_id,'inventory'));

drop policy if exists inventory_products_read on eco.inventory_products;
create policy inventory_products_read on eco.inventory_products for select to authenticated using (eco.is_member(org_id));
drop policy if exists inventory_products_write on eco.inventory_products;
create policy inventory_products_write on eco.inventory_products for all to authenticated
  using (eco.has_permission(org_id,'inventory.write') and eco.org_has_product(org_id,'inventory')) with check (eco.has_permission(org_id,'inventory.write') and eco.org_has_product(org_id,'inventory'));

drop policy if exists inventory_movements_read on eco.inventory_movements;
create policy inventory_movements_read on eco.inventory_movements for select to authenticated using (eco.is_member(org_id));

revoke all on eco.inventory_categories, eco.inventory_warehouses, eco.inventory_products, eco.inventory_movements from anon;
grant select, insert, update, delete on eco.inventory_categories, eco.inventory_warehouses, eco.inventory_products to authenticated;
grant select on eco.inventory_movements to authenticated;
revoke all on function eco.inventory_record_movement(uuid,uuid,uuid,text,numeric,bigint,text,text) from public, anon;
grant execute on function eco.inventory_record_movement(uuid,uuid,uuid,text,numeric,bigint,text,text) to authenticated;
revoke all on function eco.inventory_transfer_stock(uuid,uuid,uuid,uuid,numeric,text) from public, anon;
grant execute on function eco.inventory_transfer_stock(uuid,uuid,uuid,uuid,numeric,text) to authenticated;

commit;
