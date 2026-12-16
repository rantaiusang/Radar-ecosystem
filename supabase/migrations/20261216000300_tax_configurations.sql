begin;

create table if not exists eco.tax_configurations (
  id uuid primary key default gen_random_uuid(),

  org_id uuid not null
    references eco.organizations(id)
    on delete cascade,

  tax_type text not null,
  tax_name text not null,

  rate numeric(12,4) not null default 0,

  calculation_method text not null default 'percentage',

  is_active boolean not null default true,

  effective_from date not null default current_date,
  effective_until date,

  description text,

  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tax_configurations_type_check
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

  constraint tax_configurations_rate_check
    check (rate >= 0),

  constraint tax_configurations_method_check
    check (
      calculation_method in ('percentage', 'fixed')
    ),

  constraint tax_configurations_dates_check
    check (
      effective_until is null
      or effective_until >= effective_from
    ),

  constraint tax_configurations_name_check
    check (length(trim(tax_name)) > 0)
);

-- Index organisasi dan jenis pajak
create index if not exists
  tax_configurations_org_type_idx
on eco.tax_configurations (
  org_id,
  tax_type,
  is_active
);

-- Index periode berlaku
create index if not exists
  tax_configurations_effective_idx
on eco.tax_configurations (
  org_id,
  effective_from,
  effective_until
);

-- Aktifkan RLS
alter table eco.tax_configurations
  enable row level security;

-- Anggota organisasi dapat membaca konfigurasi
drop policy if exists tax_configurations_member_read
  on eco.tax_configurations;

create policy tax_configurations_member_read
on eco.tax_configurations
for select
to authenticated
using (
  eco.is_org_member(org_id)
);

-- Pengelolaan hanya untuk role keuangan yang berwenang
drop policy if exists tax_configurations_finance_manage
  on eco.tax_configurations;

create policy tax_configurations_finance_manage
on eco.tax_configurations
for all
to authenticated
using (
  exists (
    select 1
    from eco.org_members m
    where m.org_id = tax_configurations.org_id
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
    where m.org_id = tax_configurations.org_id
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
on eco.tax_configurations
to authenticated;

revoke all
on eco.tax_configurations
from anon, public;

commit;
