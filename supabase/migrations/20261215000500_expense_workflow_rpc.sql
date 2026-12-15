
-- ============================================================
-- RADAR EXPENSE WORKFLOW ENGINE
-- Migration: 20261215000500
-- Requires: 20261215000400_expense_foundation.sql
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. PROTECT TRANSACTION STATE AND FINANCIAL DATA
-- ------------------------------------------------------------

create or replace function eco.expense_guard_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rpc text;
begin
  v_rpc := current_setting('app.expense_rpc', true);

  if tg_op = 'DELETE' then
    if old.status in ('paid', 'void', 'approved') then
      raise exception 'This transaction cannot be deleted';
    end if;

    return old;
  end if;

  if new.org_id is distinct from old.org_id
     or new.id is distinct from old.id
     or new.created_by is distinct from old.created_by
     or new.transaction_number is distinct from old.transaction_number
     or new.created_at is distinct from old.created_at then
    raise exception 'Protected transaction identity cannot be changed';
  end if;

  if old.status in ('paid', 'void') then
    raise exception 'Paid or void transactions are locked';
  end if;

  if old.status <> 'draft' then
    if new.title is distinct from old.title
       or new.description is distinct from old.description
       or new.category_id is distinct from old.category_id
       or new.vendor_id is distinct from old.vendor_id
       or new.transaction_date is distinct from old.transaction_date
       or new.amount is distinct from old.amount
       or new.currency is distinct from old.currency
       or new.payment_method is distinct from old.payment_method
       or new.reference_number is distinct from old.reference_number then
      raise exception 'Submitted transaction details cannot be edited';
    end if;
  end if;

  if new.status is distinct from old.status
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
     or new.paid_by is distinct from old.paid_by
     or new.paid_at is distinct from old.paid_at
     or new.rejection_reason is distinct from old.rejection_reason then

    if v_rpc is distinct from 'on' then
      raise exception 'Transaction workflow must use approved RPC functions';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists expense_transaction_guard
  on eco.expense_transactions;

create trigger expense_transaction_guard
before update or delete
on eco.expense_transactions
for each row
execute function eco.expense_guard_transaction();

-- Direct inserts may only create drafts.
drop policy if exists expense_transactions_insert
  on eco.expense_transactions;

create policy expense_transactions_insert
on eco.expense_transactions
for insert to authenticated
with check (
  eco.is_org_member(org_id)
  and created_by = auth.uid()
  and status = 'draft'
);

-- ------------------------------------------------------------
-- 2. APPROVALS CAN ONLY BE CHANGED THROUGH RPC
-- ------------------------------------------------------------

drop policy if exists expense_approvals_insert
  on eco.expense_approvals;

drop policy if exists expense_approvals_update
  on eco.expense_approvals;

drop policy if exists expense_approvals_delete
  on eco.expense_approvals;

-- Read policy remains available to organization members.

-- ------------------------------------------------------------
-- 3. CREATE EXPENSE
-- ------------------------------------------------------------

create or replace function eco.expense_create_transaction(
  p_org_id uuid,
  p_title text,
  p_category_id uuid,
  p_amount numeric,
  p_transaction_date date default current_date,
  p_vendor_id uuid default null,
  p_description text default null,
  p_payment_method text default 'cash'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_number text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not coalesce(eco.is_org_member(p_org_id), false) then
    raise exception 'Organization access denied';
  end if;

  if p_title is null or char_length(btrim(p_title)) not between 1 and 150 then
    raise exception 'Invalid transaction title';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be greater than zero';
  end if;

  if p_payment_method not in (
    'cash', 'bank_transfer', 'debit_card',
    'credit_card', 'e_wallet', 'other'
  ) then
    raise exception 'Invalid payment method';
  end if;

  if not exists (
    select 1
    from eco.expense_categories c
    where c.id = p_category_id
      and c.org_id = p_org_id
      and c.is_active = true
  ) then
    raise exception 'Category not found or inactive';
  end if;

  if p_vendor_id is not null and not exists (
    select 1
    from eco.expense_vendors v
    where v.id = p_vendor_id
      and v.org_id = p_org_id
      and v.is_active = true
  ) then
    raise exception 'Vendor not found or inactive';
  end if;

  v_id := gen_random_uuid();

  v_number :=
    'EXP-' ||
    to_char(current_date, 'YYYYMMDD') ||
    '-' ||
    upper(substr(replace(v_id::text, '-', ''), 1, 8));

  insert into eco.expense_transactions (
    id,
    org_id,
    transaction_number,
    title,
    description,
    category_id,
    vendor_id,
    transaction_date,
    amount,
    payment_method,
    status,
    created_by
  )
  values (
    v_id,
    p_org_id,
    v_number,
    btrim(p_title),
    p_description,
    p_category_id,
    p_vendor_id,
    coalesce(p_transaction_date, current_date),
    p_amount,
    p_payment_method,
    'draft',
    auth.uid()
  );

  return v_id;
end;
$$;

-- ------------------------------------------------------------
-- 4. SUBMIT EXPENSE FOR APPROVAL
-- ------------------------------------------------------------

create or replace function eco.expense_submit_transaction(
  p_org_id uuid,
  p_transaction_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx eco.expense_transactions%rowtype;
  v_settings eco.expense_settings%rowtype;
  v_requires_approval boolean;
  v_has_settings boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not coalesce(eco.is_org_member(p_org_id), false) then
    raise exception 'Organization access denied';
  end if;

  select *
  into v_tx
  from eco.expense_transactions
  where id = p_transaction_id
    and org_id = p_org_id
  for update;

  if not found then
    raise exception 'Transaction not found';
  end if;

  if v_tx.created_by <> auth.uid()
     and not coalesce(eco.is_org_admin(p_org_id), false) then
    raise exception 'Only creator or organization admin can submit';
  end if;

  if v_tx.status <> 'draft' then
    raise exception 'Only draft transactions can be submitted';
  end if;

  select *
  into v_settings
  from eco.expense_settings
  where org_id = p_org_id;

  v_has_settings := found;

  -- Safe defaults when settings have not been configured.
  v_requires_approval :=
    case
      when not v_has_settings then true
      else v_settings.approval_required
        and v_tx.amount >= v_settings.approval_limit
    end;

  perform set_config('app.expense_rpc', 'on', true);

  if v_requires_approval then
    update eco.expense_transactions
    set status = 'pending'
    where id = p_transaction_id
      and org_id = p_org_id;

    insert into eco.expense_approvals (
      org_id,
      transaction_id,
      approval_level,
      status
    )
    values (
      p_org_id,
      p_transaction_id,
      1,
      'pending'
    );
  else
    update eco.expense_transactions
    set
      status = 'approved',
      approved_by = auth.uid(),
      approved_at = now()
    where id = p_transaction_id
      and org_id = p_org_id;
  end if;

  return p_transaction_id;
end;
$$;

-- ------------------------------------------------------------
-- 5. APPROVE EXPENSE
-- ------------------------------------------------------------

create or replace function eco.expense_approve_transaction(
  p_org_id uuid,
  p_transaction_id uuid,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx eco.expense_transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not coalesce(eco.is_org_admin(p_org_id), false) then
    raise exception 'Only organization admin can approve';
  end if;

  select *
  into v_tx
  from eco.expense_transactions
  where id = p_transaction_id
    and org_id = p_org_id
  for update;

  if not found or v_tx.status <> 'pending' then
    raise exception 'Transaction is not awaiting approval';
  end if;

  perform set_config('app.expense_rpc', 'on', true);

  update eco.expense_approvals
  set
    status = 'approved',
    approver_id = auth.uid(),
    decision_note = p_note,
    decided_at = now()
  where org_id = p_org_id
    and transaction_id = p_transaction_id
    and status = 'pending';

  if not found then
    raise exception 'Pending approval record not found';
  end if;

  update eco.expense_transactions
  set
    status = 'approved',
    approved_by = auth.uid(),
    approved_at = now()
  where id = p_transaction_id
    and org_id = p_org_id;

  return p_transaction_id;
end;
$$;

-- ------------------------------------------------------------
-- 6. REJECT EXPENSE
-- ------------------------------------------------------------

create or replace function eco.expense_reject_transaction(
  p_org_id uuid,
  p_transaction_id uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx eco.expense_transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not coalesce(eco.is_org_admin(p_org_id), false) then
    raise exception 'Only organization admin can reject';
  end if;

  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'A rejection reason is required';
  end if;

  select *
  into v_tx
  from eco.expense_transactions
  where id = p_transaction_id
    and org_id = p_org_id
  for update;

  if not found or v_tx.status <> 'pending' then
    raise exception 'Transaction is not awaiting approval';
  end if;

  perform set_config('app.expense_rpc', 'on', true);

  update eco.expense_approvals
  set
    status = 'rejected',
    approver_id = auth.uid(),
    decision_note = btrim(p_reason),
    decided_at = now()
  where org_id = p_org_id
    and transaction_id = p_transaction_id
    and status = 'pending';

  if not found then
    raise exception 'Pending approval record not found';
  end if;

  update eco.expense_transactions
  set
    status = 'rejected',
    rejection_reason = btrim(p_reason)
  where id = p_transaction_id
    and org_id = p_org_id;

  return p_transaction_id;
end;
$$;

-- ------------------------------------------------------------
-- 7. MARK EXPENSE AS PAID
-- ------------------------------------------------------------

create or replace function eco.expense_mark_paid(
  p_org_id uuid,
  p_transaction_id uuid,
  p_reference_number text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx eco.expense_transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not coalesce(eco.is_org_admin(p_org_id), false) then
    raise exception 'Only organization admin can mark paid';
  end if;

  select *
  into v_tx
  from eco.expense_transactions
  where id = p_transaction_id
    and org_id = p_org_id
  for update;

  if not found or v_tx.status <> 'approved' then
    raise exception 'Only approved transactions can be paid';
  end if;

  perform set_config('app.expense_rpc', 'on', true);

  update eco.expense_transactions
  set
    status = 'paid',
    paid_by = auth.uid(),
    paid_at = now(),
    reference_number = coalesce(
      nullif(btrim(p_reference_number), ''),
      reference_number
    )
  where id = p_transaction_id
    and org_id = p_org_id;

  return p_transaction_id;
end;
$$;

-- ------------------------------------------------------------
-- 8. REOPEN REJECTED EXPENSE
-- Creator or admin can correct and resubmit rejected expenses.
-- ------------------------------------------------------------

create or replace function eco.expense_reopen_rejected(
  p_org_id uuid,
  p_transaction_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tx eco.expense_transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not coalesce(eco.is_org_member(p_org_id), false) then
    raise exception 'Organization access denied';
  end if;

  select *
  into v_tx
  from eco.expense_transactions
  where id = p_transaction_id
    and org_id = p_org_id
  for update;

  if not found or v_tx.status <> 'rejected' then
    raise exception 'Only rejected transactions can be reopened';
  end if;

  if v_tx.created_by <> auth.uid()
     and not coalesce(eco.is_org_admin(p_org_id), false) then
    raise exception 'Only creator or organization admin can reopen';
  end if;

  perform set_config('app.expense_rpc', 'on', true);

  update eco.expense_transactions
  set
    status = 'draft',
    rejection_reason = null
  where id = p_transaction_id
    and org_id = p_org_id;

  return p_transaction_id;
end;
$$;

-- ------------------------------------------------------------
-- 9. RPC PERMISSIONS
-- ------------------------------------------------------------

revoke all on function eco.expense_create_transaction(
  uuid, text, uuid, numeric, date, uuid, text, text
) from public, anon;

revoke all on function eco.expense_submit_transaction(uuid, uuid)
  from public, anon;

revoke all on function eco.expense_approve_transaction(uuid, uuid, text)
  from public, anon;

revoke all on function eco.expense_reject_transaction(uuid, uuid, text)
  from public, anon;

revoke all on function eco.expense_mark_paid(uuid, uuid, text)
  from public, anon;

revoke all on function eco.expense_reopen_rejected(uuid, uuid)
  from public, anon;

grant execute on function eco.expense_create_transaction(
  uuid, text, uuid, numeric, date, uuid, text, text
) to authenticated;

grant execute on function eco.expense_submit_transaction(uuid, uuid)
  to authenticated;

grant execute on function eco.expense_approve_transaction(uuid, uuid, text)
  to authenticated;

grant execute on function eco.expense_reject_transaction(uuid, uuid, text)
  to authenticated;

grant execute on function eco.expense_mark_paid(uuid, uuid, text)
  to authenticated;

grant execute on function eco.expense_reopen_rejected(uuid, uuid)
  to authenticated;

commit;
