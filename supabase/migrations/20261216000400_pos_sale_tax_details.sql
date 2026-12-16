begin;

-- Pastikan relasi komposit tersedia
create unique index if not exists
  pos_sales_org_id_id_unique
on eco.pos_sales (org_id, id);

create unique index if not exists
  tax_configurations_org_id_id_unique
on eco.tax_configurations (org_id, id);

-- Tabel rincian pajak POS
create table if not exists eco.pos_sale_tax_details (
  id uuid primary key default gen_random_uuid(),

  org_id uuid not null,
  sale_id uuid not null,
  tax_configuration_id uuid not null,

  tax_type text not null,
  tax_name text not null,

  tax_base numeric(20,2) not null default 0,
  rate numeric(12,4) not null default 0,
  tax_amount numeric(20,2) not null default 0,

  created_at timestamptz not null default now(),

  constraint pos_sale_tax_details_sale_fk
    foreign key (org_id, sale_id)
    references eco.pos_sales (org_id, id)
    on delete cascade,

  constraint pos_sale_tax_details_config_fk
    foreign key (org_id, tax_configuration_id)
    references eco.tax_configurations (org_id, id),

  constraint pos_sale_tax_details_type_check
    check (
      tax_type in (
        'ppn_keluaran',
        'ppn_masukan',
        'pph21',
        'pph23',
        'pph_final',
        'pph25',
        'other'
      )
    ),

  constraint pos_sale_tax_details_base_check
    check (tax_base >= 0),

  constraint pos_sale_tax_details_rate_check
    check (rate >= 0),

  constraint pos_sale_tax_details_amount_check
    check (tax_amount >= 0),

  constraint pos_sale_tax_details_name_check
    check (length(trim(tax_name)) > 0),

  constraint pos_sale_tax_details_unique
    unique (org_id, sale_id, tax_configuration_id)
);

-- Index pencarian transaksi
create index if not exists
  pos_sale_tax_details_sale_idx
on eco.pos_sale_tax_details (org_id, sale_id);

-- Index pencarian jenis pajak
create index if not exists
  pos_sale_tax_details_type_idx
on eco.pos_sale_tax_details (org_id, tax_type);

-- RLS
alter table eco.pos_sale_tax_details
  enable row level security;

-- Anggota organisasi dapat membaca
create policy pos_sale_tax_details_member_read
on eco.pos_sale_tax_details
for select
to authenticated
using (
  eco.is_org_member(org_id)
);

-- Pengelolaan oleh role keuangan
create policy pos_sale_tax_details_finance_manage
on eco.pos_sale_tax_details
for all
to authenticated
using (
  exists (
    select 1
    from eco.org_members m
    where m.org_id = pos_sale_tax_details.org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role_key in (
        'owner',
        'org_admin',
        'finance_manager',
        'accountant'
      )
  )
)
with check (
  exists (
    select 1
    from eco.org_members m
    where m.org_id = pos_sale_tax_details.org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role_key in (
        'owner',
        'org_admin',
        'finance_manager',
        'accountant'
      )
  )
);

grant select, insert, update, delete
on eco.pos_sale_tax_details
to authenticated;

revoke all
on eco.pos_sale_tax_details
from anon, public;

commit;
