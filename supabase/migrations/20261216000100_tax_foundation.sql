
-- RADAR TAX FOUNDATION V1
-- Internal tax register; not an e-Faktur/e-Bupot filing integration.

begin;

create schema if not exists eco;

create table if not exists eco.tax_records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,
  record_number text not null,

  tax_type text not null check (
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

  direction text not null check (
    direction in ('payable', 'creditable', 'withheld', 'paid')
  ),

  transaction_date date not null,
  counterparty text,
  tax_id_number text,
  description text not null,

  tax_base numeric(20,2) not null default 0
    check (tax_base >= 0),

  rate numeric(8,4) not null default 0
    check (rate >= 0 and rate <= 100),

  tax_amount numeric(20,2) not null default 0
    check (tax_amount >= 0),

  status text not null default 'draft'
    check (status in ('draft', 'review', 'reported', 'paid', 'void')),

  reference_number text,
  notes text,

  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tax_records_org_number_unique
    unique (org_id, record_number),

  constraint tax_records_org_id_id_unique
    unique (org_id, id)
);

create index if not exists tax_records_org_date_idx
  on eco.tax_records(org_id, transaction_date desc);

create index if not exists tax_records_org_type_status_idx
  on eco.tax_records(org_id, tax_type, status);

alter table eco.tax_records enable row level security;

drop policy if exists tax_records_member_read
  on eco.tax_records;

create policy tax_records_member_read
  on eco.tax_records
  for select
  to authenticated
  using (eco.is_org_member(org_id));

drop policy if exists tax_records_finance_manage
  on eco.tax_records;

create policy tax_records_finance_manage
  on eco.tax_records
  for all
  to authenticated
  using (
    exists (
      select 1
      from eco.org_members m
      where m.org_id = tax_records.org_id
        and m.user_id = (select auth.uid())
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
      where m.org_id = tax_records.org_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role_key in (
          'owner',
          'org_admin',
          'finance_manager',
          'accountant'
        )
    )
  );

revoke all on eco.tax_records from anon, public;
revoke all on eco.tax_records from authenticated;

grant select, insert, update, delete
  on eco.tax_records to authenticated;

commit;
