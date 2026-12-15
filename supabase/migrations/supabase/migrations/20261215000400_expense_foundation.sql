
-- ============================================================
-- RADAR EXPENSE FOUNDATION
-- RADAR Business Ecosystem
-- Schema: eco
-- Migration: 20261215000400
--
-- Independent module.
-- Does not modify Nota, Inventory, or Accounting.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 0. DEPENDENCY VALIDATION
-- ------------------------------------------------------------

do $$
begin
  if to_regclass('eco.organizations') is null then
    raise exception 'Required table eco.organizations not found';
  end if;

  if to_regprocedure('eco.is_org_member(uuid)') is null then
    raise exception 'Required function eco.is_org_member(uuid) not found';
  end if;

  if to_regprocedure('eco.is_org_admin(uuid)') is null then
    raise exception 'Required function eco.is_org_admin(uuid) not found';
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 1. CATEGORIES
-- ------------------------------------------------------------

create table if not exists eco.expense_categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  name text not null
    check (char_length(btrim(name)) between 1 and 80),

  description text,
  color text not null default '#64748b',
  is_active boolean not null default true,
  is_system boolean not null default false,

  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint expense_categories_org_id_id_unique
    unique (org_id, id),

  constraint expense_categories_org_name_unique
    unique (org_id, name)
);

create index if not exists expense_categories_org_idx
  on eco.expense_categories(org_id, is_active);

-- ------------------------------------------------------------
-- 2. VENDORS
-- ------------------------------------------------------------

create table if not exists eco.expense_vendors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  name text not null
    check (char_length(btrim(name)) between 1 and 150),

  contact_name text,
  email text,
  phone text,
  address text,
  tax_number text,
  notes text,

  is_active boolean not null default true,

  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint expense_vendors_org_id_id_unique
    unique (org_id, id)
);

create index if not exists expense_vendors_org_idx
  on eco.expense_vendors(org_id, is_active);

create index if not exists expense_vendors_name_idx
  on eco.expense_vendors(org_id, name);

-- ------------------------------------------------------------
-- 3. EXPENSE TRANSACTIONS
-- ------------------------------------------------------------

create table if not exists eco.expense_transactions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  transaction_number text not null,
  title text not null
    check (char_length(btrim(title)) between 1 and 150),

  description text,

  category_id uuid not null,
  vendor_id uuid,

  transaction_date date not null default current_date,

  amount numeric(20,2) not null
    check (amount > 0),

  currency text not null default 'IDR'
    check (currency ~ '^[A-Z]{3}$'),

  payment_method text not null default 'cash'
    check (
      payment_method in (
        'cash',
        'bank_transfer',
        'debit_card',
        'credit_card',
        'e_wallet',
        'other'
      )
    ),

  reference_number text,

  status text not null default 'draft'
    check (
      status in (
        'draft',
        'pending',
        'approved',
        'rejected',
        'paid',
        'void'
      )
    ),

  rejection_reason text,

  created_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,

  paid_by uuid references auth.users(id),
  paid_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint expense_transactions_org_id_id_unique
    unique (org_id, id),

  constraint expense_transactions_number_unique
    unique (org_id, transaction_number),

  constraint expense_transactions_category_fk
    foreign key (org_id, category_id)
    references eco.expense_categories(org_id, id),

  constraint expense_transactions_vendor_fk
    foreign key (org_id, vendor_id)
    references eco.expense_vendors(org_id, id),

  constraint expense_transactions_approval_metadata_check
    check (
      status not in ('approved', 'paid')
      or (
        approved_by is not null
        and approved_at is not null
      )
    ),

  constraint expense_transactions_paid_metadata_check
    check (
      status <> 'paid'
      or (
        paid_by is not null
        and paid_at is not null
      )
    )
);

create index if not exists expense_transactions_org_date_idx
  on eco.expense_transactions(org_id, transaction_date desc);

create index if not exists expense_transactions_org_status_idx
  on eco.expense_transactions(org_id, status);

create index if not exists expense_transactions_category_idx
  on eco.expense_transactions(org_id, category_id);

create index if not exists expense_transactions_vendor_idx
  on eco.expense_transactions(org_id, vendor_id);

create index if not exists expense_transactions_creator_idx
  on eco.expense_transactions(org_id, created_by);

-- ------------------------------------------------------------
-- 4. ATTACHMENTS
-- File binary data will be stored in private Supabase Storage.
-- This table stores metadata and object location.
-- ------------------------------------------------------------

create table if not exists eco.expense_attachments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  transaction_id uuid not null,

  bucket_name text not null default 'radar-expense',
  object_path text not null,

  original_filename text not null,
  mime_type text not null,
  file_size bigint not null
    check (file_size > 0),

  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),

  constraint expense_attachments_org_id_id_unique
    unique (org_id, id),

  constraint expense_attachments_transaction_fk
    foreign key (org_id, transaction_id)
    references eco.expense_transactions(org_id, id)
    on delete cascade,

  constraint expense_attachments_object_unique
    unique (bucket_name, object_path)
);

create index if not exists expense_attachments_transaction_idx
  on eco.expense_attachments(org_id, transaction_id);

-- ------------------------------------------------------------
-- 5. BUDGETS
-- ------------------------------------------------------------

create table if not exists eco.expense_budgets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  category_id uuid not null,

  budget_name text,
  period_start date not null,
  period_end date not null,

  amount numeric(20,2) not null
    check (amount > 0),

  currency text not null default 'IDR'
    check (currency ~ '^[A-Z]{3}$'),

  alert_threshold numeric(5,2) not null default 80
    check (alert_threshold > 0 and alert_threshold <= 100),

  is_active boolean not null default true,

  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint expense_budgets_dates_check
    check (period_end >= period_start),

  constraint expense_budgets_org_id_id_unique
    unique (org_id, id),

  constraint expense_budgets_category_fk
    foreign key (org_id, category_id)
    references eco.expense_categories(org_id, id),

  constraint expense_budgets_period_unique
    unique (org_id, category_id, period_start, period_end)
);

create index if not exists expense_budgets_org_period_idx
  on eco.expense_budgets(org_id, period_start, period_end);

-- ------------------------------------------------------------
-- 6. APPROVALS
-- ------------------------------------------------------------

create table if not exists eco.expense_approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  transaction_id uuid not null,

  approval_level integer not null default 1
    check (approval_level > 0),

  approver_id uuid references auth.users(id) on delete set null,

  status text not null default 'pending'
    check (
      status in ('pending', 'approved', 'rejected', 'cancelled')
    ),

  decision_note text,
  decided_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint expense_approvals_org_id_id_unique
    unique (org_id, id),

  constraint expense_approvals_transaction_fk
    foreign key (org_id, transaction_id)
    references eco.expense_transactions(org_id, id)
    on delete cascade,

  constraint expense_approvals_level_unique
    unique (org_id, transaction_id, approval_level),

  constraint expense_approvals_decision_check
    check (
      status not in ('approved', 'rejected')
      or decided_at is not null
    )
);

create index if not exists expense_approvals_org_status_idx
  on eco.expense_approvals(org_id, status);

create index if not exists expense_approvals_approver_idx
  on eco.expense_approvals(approver_id, status);

-- ------------------------------------------------------------
-- 7. RECURRING EXPENSES
-- ------------------------------------------------------------

create table if not exists eco.expense_recurring (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  title text not null
    check (char_length(btrim(title)) between 1 and 150),

  description text,
  category_id uuid not null,
  vendor_id uuid,

  amount numeric(20,2) not null
    check (amount > 0),

  currency text not null default 'IDR'
    check (currency ~ '^[A-Z]{3}$'),

  frequency text not null
    check (
      frequency in ('weekly', 'monthly', 'quarterly', 'yearly')
    ),

  start_date date not null,
  next_date date not null,
  end_date date,

  is_active boolean not null default true,

  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint expense_recurring_org_id_id_unique
    unique (org_id, id),

  constraint expense_recurring_category_fk
    foreign key (org_id, category_id)
    references eco.expense_categories(org_id, id),

  constraint expense_recurring_vendor_fk
    foreign key (org_id, vendor_id)
    references eco.expense_vendors(org_id, id),

  constraint expense_recurring_dates_check
    check (end_date is null or end_date >= start_date)
);

create index if not exists expense_recurring_org_next_idx
  on eco.expense_recurring(org_id, next_date)
  where is_active = true;

-- ------------------------------------------------------------
-- 8. AUDIT LOGS
-- ------------------------------------------------------------

create table if not exists eco.expense_audit_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references eco.organizations(id) on delete cascade,

  actor_id uuid references auth.users(id) on delete set null,

  action text not null,
  entity_type text not null,
  entity_id uuid,

  metadata jsonb not null default '{}'::jsonb,

  created_at timestamptz not null default now()
);

create index if not exists expense_audit_org_created_idx
  on eco.expense_audit_logs(org_id, created_at desc);

create index if not exists expense_audit_entity_idx
  on eco.expense_audit_logs(org_id, entity_type, entity_id);

-- ------------------------------------------------------------
-- 9. SETTINGS
-- ------------------------------------------------------------

create table if not exists eco.expense_settings (
  org_id uuid primary key
    references eco.organizations(id) on delete cascade,

  currency text not null default 'IDR'
    check (currency ~ '^[A-Z]{3}$'),

  approval_required boolean not null default true,

  approval_limit numeric(20,2) not null default 1000000
    check (approval_limit > 0),

  allow_recurring boolean not null default true,

  attachment_required boolean not null default false,

  max_attachment_size bigint not null default 10485760
    check (max_attachment_size > 0),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 10. UPDATED_AT TRIGGER
-- ------------------------------------------------------------

create or replace function eco.expense_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists expense_categories_updated_at
  on eco.expense_categories;

create trigger expense_categories_updated_at
before update on eco.expense_categories
for each row execute function eco.expense_set_updated_at();

drop trigger if exists expense_vendors_updated_at
  on eco.expense_vendors;

create trigger expense_vendors_updated_at
before update on eco.expense_vendors
for each row execute function eco.expense_set_updated_at();

drop trigger if exists expense_transactions_updated_at
  on eco.expense_transactions;

create trigger expense_transactions_updated_at
before update on eco.expense_transactions
for each row execute function eco.expense_set_updated_at();

drop trigger if exists expense_budgets_updated_at
  on eco.expense_budgets;

create trigger expense_budgets_updated_at
before update on eco.expense_budgets
for each row execute function eco.expense_set_updated_at();

drop trigger if exists expense_approvals_updated_at
  on eco.expense_approvals;

create trigger expense_approvals_updated_at
before update on eco.expense_approvals
for each row execute function eco.expense_set_updated_at();

drop trigger if exists expense_recurring_updated_at
  on eco.expense_recurring;

create trigger expense_recurring_updated_at
before update on eco.expense_recurring
for each row execute function eco.expense_set_updated_at();

drop trigger if exists expense_settings_updated_at
  on eco.expense_settings;

create trigger expense_settings_updated_at
before update on eco.expense_settings
for each row execute function eco.expense_set_updated_at();

-- ------------------------------------------------------------
-- 11. AUDIT TRIGGER FOR TRANSACTIONS
-- ------------------------------------------------------------

create or replace function eco.expense_audit_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_id uuid;
  v_action text;
  v_metadata jsonb;
begin
  if tg_op = 'DELETE' then
    v_org_id := old.org_id;
    v_id := old.id;
    v_action := 'transaction_deleted';
    v_metadata := jsonb_build_object(
      'transaction_number', old.transaction_number,
      'status', old.status,
      'amount', old.amount
    );
  elsif tg_op = 'INSERT' then
    v_org_id := new.org_id;
    v_id := new.id;
    v_action := 'transaction_created';
    v_metadata := jsonb_build_object(
      'transaction_number', new.transaction_number,
      'status', new.status,
      'amount', new.amount
    );
  else
    v_org_id := new.org_id;
    v_id := new.id;
    v_action := 'transaction_updated';
    v_metadata := jsonb_build_object(
      'old_status', old.status,
      'new_status', new.status,
      'old_amount', old.amount,
      'new_amount', new.amount
    );
  end if;

  insert into eco.expense_audit_logs (
    org_id, actor_id, action, entity_type, entity_id, metadata
  )
  values (
    v_org_id, auth.uid(), v_action, 'transaction', v_id, v_metadata
  );

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists expense_transaction_audit
  on eco.expense_transactions;

create trigger expense_transaction_audit
after insert or update or delete
on eco.expense_transactions
for each row execute function eco.expense_audit_transaction();

-- ------------------------------------------------------------
-- 12. ENABLE ROW LEVEL SECURITY
-- ------------------------------------------------------------

alter table eco.expense_categories enable row level security;
alter table eco.expense_vendors enable row level security;
alter table eco.expense_transactions enable row level security;
alter table eco.expense_attachments enable row level security;
alter table eco.expense_budgets enable row level security;
alter table eco.expense_approvals enable row level security;
alter table eco.expense_recurring enable row level security;
alter table eco.expense_audit_logs enable row level security;
alter table eco.expense_settings enable row level security;

-- ------------------------------------------------------------
-- 13. CATEGORIES POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_categories_select
  on eco.expense_categories;

create policy expense_categories_select
on eco.expense_categories
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_categories_insert
  on eco.expense_categories;

create policy expense_categories_insert
on eco.expense_categories
for insert to authenticated
with check (
  eco.is_org_admin(org_id)
  and (created_by is null or created_by = auth.uid())
);

drop policy if exists expense_categories_update
  on eco.expense_categories;

create policy expense_categories_update
on eco.expense_categories
for update to authenticated
using (eco.is_org_admin(org_id))
with check (eco.is_org_admin(org_id));

drop policy if exists expense_categories_delete
  on eco.expense_categories;

create policy expense_categories_delete
on eco.expense_categories
for delete to authenticated
using (
  eco.is_org_admin(org_id)
  and is_system = false
);

-- ------------------------------------------------------------
-- 14. VENDORS POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_vendors_select
  on eco.expense_vendors;

create policy expense_vendors_select
on eco.expense_vendors
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_vendors_insert
  on eco.expense_vendors;

create policy expense_vendors_insert
on eco.expense_vendors
for insert to authenticated
with check (
  eco.is_org_admin(org_id)
  and (created_by is null or created_by = auth.uid())
);

drop policy if exists expense_vendors_update
  on eco.expense_vendors;

create policy expense_vendors_update
on eco.expense_vendors
for update to authenticated
using (eco.is_org_admin(org_id))
with check (eco.is_org_admin(org_id));

drop policy if exists expense_vendors_delete
  on eco.expense_vendors;

create policy expense_vendors_delete
on eco.expense_vendors
for delete to authenticated
using (eco.is_org_admin(org_id));

-- ------------------------------------------------------------
-- 15. TRANSACTIONS POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_transactions_select
  on eco.expense_transactions;

create policy expense_transactions_select
on eco.expense_transactions
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_transactions_insert
  on eco.expense_transactions;

create policy expense_transactions_insert
on eco.expense_transactions
for insert to authenticated
with check (
  eco.is_org_member(org_id)
  and created_by = auth.uid()
  and status in ('draft', 'pending')
);

drop policy if exists expense_transactions_update
  on eco.expense_transactions;

create policy expense_transactions_update
on eco.expense_transactions
for update to authenticated
using (
  eco.is_org_admin(org_id)
  and status in ('draft', 'pending')
)
with check (
  eco.is_org_admin(org_id)
);

drop policy if exists expense_transactions_delete
  on eco.expense_transactions;

create policy expense_transactions_delete
on eco.expense_transactions
for delete to authenticated
using (
  eco.is_org_admin(org_id)
  and status in ('draft', 'pending', 'rejected')
);

-- ------------------------------------------------------------
-- 16. ATTACHMENTS POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_attachments_select
  on eco.expense_attachments;

create policy expense_attachments_select
on eco.expense_attachments
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_attachments_insert
  on eco.expense_attachments;

create policy expense_attachments_insert
on eco.expense_attachments
for insert to authenticated
with check (
  eco.is_org_member(org_id)
  and uploaded_by = auth.uid()
  and exists (
    select 1
    from eco.expense_transactions t
    where t.id = transaction_id
      and t.org_id = org_id
      and t.status in ('draft', 'pending')
  )
);

drop policy if exists expense_attachments_delete
  on eco.expense_attachments;

create policy expense_attachments_delete
on eco.expense_attachments
for delete to authenticated
using (
  eco.is_org_admin(org_id)
);

-- ------------------------------------------------------------
-- 17. BUDGET POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_budgets_select
  on eco.expense_budgets;

create policy expense_budgets_select
on eco.expense_budgets
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_budgets_insert
  on eco.expense_budgets;

create policy expense_budgets_insert
on eco.expense_budgets
for insert to authenticated
with check (
  eco.is_org_admin(org_id)
  and (created_by is null or created_by = auth.uid())
);

drop policy if exists expense_budgets_update
  on eco.expense_budgets;

create policy expense_budgets_update
on eco.expense_budgets
for update to authenticated
using (eco.is_org_admin(org_id))
with check (eco.is_org_admin(org_id));

drop policy if exists expense_budgets_delete
  on eco.expense_budgets;

create policy expense_budgets_delete
on eco.expense_budgets
for delete to authenticated
using (eco.is_org_admin(org_id));

-- ------------------------------------------------------------
-- 18. APPROVAL POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_approvals_select
  on eco.expense_approvals;

create policy expense_approvals_select
on eco.expense_approvals
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_approvals_insert
  on eco.expense_approvals;

create policy expense_approvals_insert
on eco.expense_approvals
for insert to authenticated
with check (
  eco.is_org_admin(org_id)
);

drop policy if exists expense_approvals_update
  on eco.expense_approvals;

create policy expense_approvals_update
on eco.expense_approvals
for update to authenticated
using (
  eco.is_org_admin(org_id)
  and status = 'pending'
)
with check (
  eco.is_org_admin(org_id)
);

drop policy if exists expense_approvals_delete
  on eco.expense_approvals;

create policy expense_approvals_delete
on eco.expense_approvals
for delete to authenticated
using (eco.is_org_admin(org_id));

-- ------------------------------------------------------------
-- 19. RECURRING POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_recurring_select
  on eco.expense_recurring;

create policy expense_recurring_select
on eco.expense_recurring
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_recurring_insert
  on eco.expense_recurring;

create policy expense_recurring_insert
on eco.expense_recurring
for insert to authenticated
with check (
  eco.is_org_admin(org_id)
  and (created_by is null or created_by = auth.uid())
);

drop policy if exists expense_recurring_update
  on eco.expense_recurring;

create policy expense_recurring_update
on eco.expense_recurring
for update to authenticated
using (eco.is_org_admin(org_id))
with check (eco.is_org_admin(org_id));

drop policy if exists expense_recurring_delete
  on eco.expense_recurring;

create policy expense_recurring_delete
on eco.expense_recurring
for delete to authenticated
using (eco.is_org_admin(org_id));

-- ------------------------------------------------------------
-- 20. AUDIT LOG POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_audit_logs_select
  on eco.expense_audit_logs;

create policy expense_audit_logs_select
on eco.expense_audit_logs
for select to authenticated
using (eco.is_org_admin(org_id));

-- No direct insert/update/delete policy.
-- Transaction audit entries are generated by a trigger.

-- ------------------------------------------------------------
-- 21. SETTINGS POLICIES
-- ------------------------------------------------------------

drop policy if exists expense_settings_select
  on eco.expense_settings;

create policy expense_settings_select
on eco.expense_settings
for select to authenticated
using (eco.is_org_member(org_id));

drop policy if exists expense_settings_insert
  on eco.expense_settings;

create policy expense_settings_insert
on eco.expense_settings
for insert to authenticated
with check (eco.is_org_admin(org_id));

drop policy if exists expense_settings_update
  on eco.expense_settings;

create policy expense_settings_update
on eco.expense_settings
for update to authenticated
using (eco.is_org_admin(org_id))
with check (eco.is_org_admin(org_id));

-- ------------------------------------------------------------
-- 22. PRIVILEGES
-- ------------------------------------------------------------

grant usage on schema eco to authenticated;

grant select, insert, update, delete on
  eco.expense_categories,
  eco.expense_vendors,
  eco.expense_transactions,
  eco.expense_attachments,
  eco.expense_budgets,
  eco.expense_approvals,
  eco.expense_recurring,
  eco.expense_settings
to authenticated;

grant select on eco.expense_audit_logs to authenticated;

-- ------------------------------------------------------------
-- 23. FINAL VALIDATION
-- ------------------------------------------------------------

do $$
declare
  v_table text;
  v_tables text[] := array[
    'expense_categories',
    'expense_vendors',
    'expense_transactions',
    'expense_attachments',
    'expense_budgets',
    'expense_approvals',
    'expense_recurring',
    'expense_audit_logs',
    'expense_settings'
  ];
begin
  foreach v_table in array v_tables loop
    if to_regclass('eco.' || v_table) is null then
      raise exception 'Missing table: eco.%', v_table;
    end if;
  end loop;
end;
$$;

commit;

-- RADAR EXPENSE FOUNDATION COMPLETE
