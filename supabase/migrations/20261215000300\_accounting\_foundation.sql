
-- ============================================================
-- RADAR ACCOUNTING FOUNDATION V1
-- Migration: 20261215000300_accounting_foundation.sql
--
-- Modul:
--   1. Chart of Accounts
--   2. Accounting Periods
--   3. Journal Entries
--   4. Journal Lines
--   5. Accounting Settings
--   6. Accounting Audit Logs
--
-- Prinsip:
--   - Double-entry bookkeeping
--   - Debit harus sama dengan kredit
--   - Data terisolasi berdasarkan org_id
--   - RLS aktif
--   - Jurnal posted tidak dapat diedit langsung
--   - Posting jurnal melalui RPC
--
-- Tidak mengubah tabel RADAR Nota dan Inventory.
-- ============================================================

begin;

create schema if not exists eco;

-- ------------------------------------------------------------
-- 1. CHART OF ACCOUNTS
-- ------------------------------------------------------------

create table if not exists eco.accounting_accounts (
  id uuid primary key default gen_random_uuid(),

  org_id uuid not null
    references eco.organizations(id) on delete cascade,

  code text not null,
  name text not null,

  account_type text not null
    check (account_type in (
      'asset',
      'liability',
      'equity',
      'revenue',
      'expense'
    )),

  normal_balance text not null
    check (normal_balance in ('debit', 'credit')),

  parent_id uuid,

  is_system boolean not null default false,
  is_active boolean not null default true,

  description text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint accounting_accounts_code_unique
    unique (org_id, code),

  constraint accounting_accounts_org_id_id_unique
    unique (org_id, id),

  constraint accounting_accounts_parent_fk
    foreign key (org_id, parent_id)
    references eco.accounting_accounts(org_id, id)
);

create index if not exists accounting_accounts_org_idx
  on eco.accounting_accounts(org_id);

create index if not exists accounting_accounts_type_idx
  on eco.accounting_accounts(org_id, account_type);


-- ------------------------------------------------------------
-- 2. ACCOUNTING PERIODS
-- ------------------------------------------------------------

create table if not exists eco.accounting_periods (
  id uuid primary key default gen_random_uuid(),

  org_id uuid not null
    references eco.organizations(id) on delete cascade,

  name text not null,

  start_date date not null,
  end_date date not null,

  status text not null default 'open'
    check (status in ('open', 'closed')),

  closed_at timestamptz,
  closed_by uuid references auth.users(id),

  created_at timestamptz not null default now(),

  constraint accounting_periods_dates_check
    check (end_date >= start_date),

  constraint accounting_periods_org_id_id_unique
    unique (org_id, id),

  constraint accounting_periods_name_unique
    unique (org_id, name),

  constraint accounting_periods_no_duplicate_start
    unique (org_id, start_date)
);

create index if not exists accounting_periods_org_dates_idx
  on eco.accounting_periods(org_id, start_date, end_date);


-- ------------------------------------------------------------
-- 3. ACCOUNTING JOURNALS
-- ------------------------------------------------------------

create table if not exists eco.accounting_journals (
  id uuid primary key default gen_random_uuid(),

  org_id uuid not null
    references eco.organizations(id) on delete cascade,

  period_id uuid not null,

  journal_number text not null,

  journal_date date not null,

  description text not null,

  reference_type text,
  reference_id uuid,

  status text not null default 'draft'
    check (status in ('draft', 'posted', 'void')),

  total_debit numeric(20,2) not null default 0,
  total_credit numeric(20,2) not null default 0,

  created_by uuid references auth.users(id),
  posted_by uuid references auth.users(id),
  posted_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint accounting_journals_number_unique
    unique (org_id, journal_number),

  constraint accounting_journals_org_id_id_unique
    unique (org_id, id),

  constraint accounting_journals_period_fk
    foreign key (org_id, period_id)
    references eco.accounting_periods(org_id, id),

  constraint accounting_journals_totals_check
    check (
      total_debit >= 0
      and total_credit >= 0
    ),

  constraint accounting_journals_posted_metadata_check
    check (
      status <> 'posted'
      or (
        posted_at is not null
        and posted_by is not null
      )
    )
);

create index if not exists accounting_journals_org_date_idx
  on eco.accounting_journals(org_id, journal_date desc);

create index if not exists accounting_journals_status_idx
  on eco.accounting_journals(org_id, status);


-- ------------------------------------------------------------
-- 4. JOURNAL LINES
-- ------------------------------------------------------------

create table if not exists eco.accounting_journal_lines (
  id uuid primary key default gen_random_uuid(),

  org_id uuid not null,
  journal_id uuid not null,
  account_id uuid not null,

  description text,

  debit numeric(20,2) not null default 0,
  credit numeric(20,2) not null default 0,

  line_order integer not null default 1,

  created_at timestamptz not null default now(),

  constraint accounting_journal_lines_amount_check
    check (
      debit >= 0
      and credit >= 0
      and not (debit > 0 and credit > 0)
      and (debit > 0 or credit > 0)
    ),

  constraint accounting_journal_lines_journal_fk
    foreign key (org_id, journal_id)
    references eco.accounting_journals(org_id, id)
    on delete cascade,

  constraint accounting_journal_lines_account_fk
    foreign key (org_id, account_id)
    references eco.accounting_accounts(org_id, id)
);

create index if not exists accounting_journal_lines_journal_idx
  on eco.accounting_journal_lines(org_id, journal_id);

create index if not exists accounting_journal_lines_account_idx
  on eco.accounting_journal_lines(org_id, account_id);


-- ------------------------------------------------------------
-- 5. ACCOUNTING SETTINGS
-- ------------------------------------------------------------

create table if not exists eco.accounting_settings (
  org_id uuid primary key
    references eco.organizations(id) on delete cascade,

  base_currency text not null default 'IDR'
    check (base_currency ~ '^[A-Z]{3}$'),

  fiscal_year_start_month integer not null default 1
    check (fiscal_year_start_month between 1 and 12),

  accounting_method text not null default 'accrual'
    check (accounting_method in ('accrual', 'cash')),

  journal_prefix text not null default 'JU',

  next_journal_number bigint not null default 1
    check (next_journal_number > 0),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- ------------------------------------------------------------
-- 6. AUDIT LOGS
-- ------------------------------------------------------------

create table if not exists eco.accounting_audit_logs (
  id uuid primary key default gen_random_uuid(),

  org_id uuid not null
    references eco.organizations(id) on delete cascade,

  actor_id uuid references auth.users(id),

  action text not null,

  entity_type text not null,
  entity_id uuid,

  metadata jsonb not null default '{}'::jsonb,

  created_at timestamptz not null default now()
);

create index if not exists accounting_audit_logs_org_date_idx
  on eco.accounting_audit_logs(org_id, created_at desc);


-- ------------------------------------------------------------
-- 7. UPDATED_AT TRIGGER
-- ------------------------------------------------------------

create or replace function eco.accounting_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists accounting_accounts_updated_at
  on eco.accounting_accounts;

create trigger accounting_accounts_updated_at
before update on eco.accounting_accounts
for each row execute function eco.accounting_set_updated_at();

drop trigger if exists accounting_journals_updated_at
  on eco.accounting_journals;

create trigger accounting_journals_updated_at
before update on eco.accounting_journals
for each row execute function eco.accounting_set_updated_at();

drop trigger if exists accounting_settings_updated_at
  on eco.accounting_settings;

create trigger accounting_settings_updated_at
before update on eco.accounting_settings
for each row execute function eco.accounting_set_updated_at();


-- ------------------------------------------------------------
-- 8. PROTECT POSTED JOURNALS
-- ------------------------------------------------------------

create or replace function eco.accounting_protect_posted_journal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('posted', 'void') then
    raise exception 'accounting_journal_locked';
  end if;

  return new;
end;
$$;

drop trigger if exists accounting_journal_protect
  on eco.accounting_journals;

create trigger accounting_journal_protect
before update or delete on eco.accounting_journals
for each row execute function eco.accounting_protect_posted_journal();


-- ------------------------------------------------------------
-- 9. PROTECT JOURNAL LINES
-- ------------------------------------------------------------

create or replace function eco.accounting_protect_journal_lines()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_journal uuid;
  v_status text;
begin
  v_org := coalesce(new.org_id, old.org_id);
  v_journal := coalesce(new.journal_id, old.journal_id);

  select j.status
    into v_status
  from eco.accounting_journals j
  where j.org_id = v_org
    and j.id = v_journal;

  if v_status is distinct from 'draft' then
    raise exception 'accounting_journal_lines_locked';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists accounting_journal_lines_protect
  on eco.accounting_journal_lines;

create trigger accounting_journal_lines_protect
before insert or update or delete
on eco.accounting_journal_lines
for each row execute function eco.accounting_protect_journal_lines();


-- ------------------------------------------------------------
-- 10. JOURNAL BALANCE VALIDATION
-- ------------------------------------------------------------

create or replace function eco.accounting_validate_journal(
  p_org_id uuid,
  p_journal_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_debit numeric(20,2);
  v_credit numeric(20,2);
  v_count integer;
begin
  select
    coalesce(sum(l.debit), 0),
    coalesce(sum(l.credit), 0),
    count(*)
  into v_debit, v_credit, v_count
  from eco.accounting_journal_lines l
  where l.org_id = p_org_id
    and l.journal_id = p_journal_id;

  if v_count < 2 then
    raise exception 'accounting_journal_requires_two_lines';
  end if;

  if v_debit <= 0 or v_credit <= 0 then
    raise exception 'accounting_journal_amount_invalid';
  end if;

  if v_debit <> v_credit then
    raise exception 'accounting_journal_unbalanced: debit %, credit %',
      v_debit, v_credit;
  end if;

  return true;
end;
$$;


-- ------------------------------------------------------------
-- 11. POST JOURNAL RPC
-- ------------------------------------------------------------

create or replace function eco.accounting_post_journal(
  p_org_id uuid,
  p_journal_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_journal eco.accounting_journals%rowtype;
  v_period eco.accounting_periods%rowtype;
  v_debit numeric(20,2);
  v_credit numeric(20,2);
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  if not eco.is_org_admin(p_org_id) then
    raise exception 'forbidden';
  end if;

  select *
    into v_journal
  from eco.accounting_journals
  where org_id = p_org_id
    and id = p_journal_id
  for update;

  if not found then
    raise exception 'accounting_journal_not_found';
  end if;

  if v_journal.status <> 'draft' then
    raise exception 'accounting_journal_not_draft';
  end if;

  select *
    into v_period
  from eco.accounting_periods
  where org_id = p_org_id
    and id = v_journal.period_id
  for update;

  if not found or v_period.status <> 'open' then
    raise exception 'accounting_period_closed';
  end if;

  if v_journal.journal_date < v_period.start_date
     or v_journal.journal_date > v_period.end_date then
    raise exception 'accounting_journal_date_outside_period';
  end if;

  perform eco.accounting_validate_journal(
    p_org_id,
    p_journal_id
  );

  select
    sum(debit),
    sum(credit)
  into v_debit, v_credit
  from eco.accounting_journal_lines
  where org_id = p_org_id
    and journal_id = p_journal_id;

  update eco.accounting_journals
  set
    status = 'posted',
    total_debit = v_debit,
    total_credit = v_credit,
    posted_by = auth.uid(),
    posted_at = now()
  where org_id = p_org_id
    and id = p_journal_id;

  insert into eco.accounting_audit_logs (
    org_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  values (
    p_org_id,
    auth.uid(),
    'journal.post',
    'journal',
    p_journal_id,
    jsonb_build_object(
      'debit', v_debit,
      'credit', v_credit
    )
  );

  return jsonb_build_object(
    'success', true,
    'journal_id', p_journal_id,
    'status', 'posted',
    'total_debit', v_debit,
    'total_credit', v_credit
  );
end;
$$;


-- ------------------------------------------------------------
-- 12. CLOSE ACCOUNTING PERIOD RPC
-- ------------------------------------------------------------

create or replace function eco.accounting_close_period(
  p_org_id uuid,
  p_period_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period eco.accounting_periods%rowtype;
  v_drafts integer;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  if not eco.is_org_admin(p_org_id) then
    raise exception 'forbidden';
  end if;

  select *
    into v_period
  from eco.accounting_periods
  where org_id = p_org_id
    and id = p_period_id
  for update;

  if not found then
    raise exception 'accounting_period_not_found';
  end if;

  if v_period.status <> 'open' then
    raise exception 'accounting_period_already_closed';
  end if;

  select count(*)
    into v_drafts
  from eco.accounting_journals
  where org_id = p_org_id
    and period_id = p_period_id
    and status = 'draft';

  if v_drafts > 0 then
    raise exception 'accounting_period_has_draft_journals';
  end if;

  update eco.accounting_periods
  set
    status = 'closed',
    closed_at = now(),
    closed_by = auth.uid()
  where org_id = p_org_id
    and id = p_period_id;

  insert into eco.accounting_audit_logs (
    org_id,
    actor_id,
    action,
    entity_type,
    entity_id
  )
  values (
    p_org_id,
    auth.uid(),
    'period.close',
    'period',
    p_period_id
  );

  return jsonb_build_object(
    'success', true,
    'period_id', p_period_id,
    'status', 'closed'
  );
end;
$$;


-- ------------------------------------------------------------
-- 13. ROW LEVEL SECURITY
-- ------------------------------------------------------------

alter table eco.accounting_accounts enable row level security;
alter table eco.accounting_periods enable row level security;
alter table eco.accounting_journals enable row level security;
alter table eco.accounting_journal_lines enable row level security;
alter table eco.accounting_settings enable row level security;
alter table eco.accounting_audit_logs enable row level security;


-- ACCOUNTS

drop policy if exists accounting_accounts_select
  on eco.accounting_accounts;

create policy accounting_accounts_select
on eco.accounting_accounts
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists accounting_accounts_insert
  on eco.accounting_accounts;

create policy accounting_accounts_insert
on eco.accounting_accounts
for insert to authenticated
with check (eco.is_org_admin(org_id));

drop policy if exists accounting_accounts_update
  on eco.accounting_accounts;

create policy accounting_accounts_update
on eco.accounting_accounts
for update to authenticated
using (eco.is_org_admin(org_id))
with check (eco.is_org_admin(org_id));


-- PERIODS

drop policy if exists accounting_periods_select
  on eco.accounting_periods;

create policy accounting_periods_select
on eco.accounting_periods
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists accounting_periods_insert
  on eco.accounting_periods;

create policy accounting_periods_insert
on eco.accounting_periods
for insert to authenticated
with check (eco.is_org_admin(org_id));


-- JOURNALS

drop policy if exists accounting_journals_select
  on eco.accounting_journals;

create policy accounting_journals_select
on eco.accounting_journals
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists accounting_journals_insert
  on eco.accounting_journals;

create policy accounting_journals_insert
on eco.accounting_journals
for insert to authenticated
with check (
  eco.is_org_admin(org_id)
  and created_by = auth.uid()
  and status = 'draft'
);


-- JOURNAL LINES

drop policy if exists accounting_journal_lines_select
  on eco.accounting_journal_lines;

create policy accounting_journal_lines_select
on eco.accounting_journal_lines
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists accounting_journal_lines_insert
  on eco.accounting_journal_lines;

create policy accounting_journal_lines_insert
on eco.accounting_journal_lines
for insert to authenticated
with check (
  eco.is_org_admin(org_id)
  and exists (
    select 1
    from eco.accounting_journals j
    where j.id = journal_id
      and j.org_id = org_id
      and j.status = 'draft'
  )
);


-- SETTINGS

drop policy if exists accounting_settings_select
  on eco.accounting_settings;

create policy accounting_settings_select
on eco.accounting_settings
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists accounting_settings_insert
  on eco.accounting_settings;

create policy accounting_settings_insert
on eco.accounting_settings
for insert to authenticated
with check (eco.is_org_admin(org_id));

drop policy if exists accounting_settings_update
  on eco.accounting_settings;

create policy accounting_settings_update
on eco.accounting_settings
for update to authenticated
using (eco.is_org_admin(org_id))
with check (eco.is_org_admin(org_id));


-- AUDIT LOGS

drop policy if exists accounting_audit_logs_select
  on eco.accounting_audit_logs;

create policy accounting_audit_logs_select
on eco.accounting_audit_logs
for select to authenticated
using (eco.is_org_member(org_id));


-- ------------------------------------------------------------
-- 14. PRIVILEGES
-- ------------------------------------------------------------

grant usage on schema eco to authenticated;

grant select, insert, update
on eco.accounting_accounts
to authenticated;

grant select, insert
on eco.accounting_periods
to authenticated;

grant select, insert
on eco.accounting_journals
to authenticated;

grant select, insert
on eco.accounting_journal_lines
to authenticated;

grant select, insert, update
on eco.accounting_settings
to authenticated;

grant select
on eco.accounting_audit_logs
to authenticated;

revoke all on function eco.accounting_validate_journal(uuid, uuid)
from public, authenticated;

grant execute on function eco.accounting_post_journal(uuid, uuid)
to authenticated;

grant execute on function eco.accounting_close_period(uuid, uuid)
to authenticated;


-- ------------------------------------------------------------
-- 15. VALIDATION
-- ------------------------------------------------------------

do $$
begin
  if to_regclass('eco.organizations') is null then
    raise exception 'eco.organizations tidak ditemukan';
  end if;

  if to_regclass('eco.org_members') is null then
    raise exception 'eco.org_members tidak ditemukan';
  end if;

  if to_regprocedure('eco.is_org_member(uuid)') is null then
    raise exception 'eco.is_org_member(uuid) tidak ditemukan';
  end if;

  if to_regprocedure('eco.is_org_admin(uuid)') is null then
    raise exception 'eco.is_org_admin(uuid) tidak ditemukan';
  end if;
end;
$$;

commit;

-- ============================================================
-- RADAR ACCOUNTING FOUNDATION V1
-- Migration selesai.
-- ============================================================
