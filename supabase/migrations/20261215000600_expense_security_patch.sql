
-- ============================================================
-- RADAR EXPENSE SECURITY PATCH
-- Fix attachment tenant isolation and draft editing permissions.
-- ============================================================

begin;

-- 1. FIX ATTACHMENT ORGANIZATION VALIDATION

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
    where t.id = expense_attachments.transaction_id
      and t.org_id = expense_attachments.org_id
      and t.status in ('draft', 'pending')
  )
);

-- 2. ALLOW CREATOR TO EDIT THEIR OWN DRAFT
-- Admin can also edit drafts.
-- Submitted transactions cannot be edited directly.

drop policy if exists expense_transactions_update
on eco.expense_transactions;

create policy expense_transactions_update
on eco.expense_transactions
for update to authenticated
using (
  status = 'draft'
  and (
    created_by = auth.uid()
    or eco.is_org_admin(org_id)
  )
)
with check (
  status = 'draft'
  and (
    created_by = auth.uid()
    or eco.is_org_admin(org_id)
  )
);

-- 3. RESTRICT DIRECT DELETION
-- Pending approvals must not be deleted directly.

drop policy if exists expense_transactions_delete
on eco.expense_transactions;

create policy expense_transactions_delete
on eco.expense_transactions
for delete to authenticated
using (
  eco.is_org_admin(org_id)
  and status in ('draft', 'rejected')
);

-- 4. HARDEN TRANSACTION GUARD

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
    if old.status not in ('draft', 'rejected') then
      raise exception 'Only draft or rejected transactions can be deleted';
    end if;

    return old;
  end if;

  -- Immutable transaction identity.
  if new.org_id is distinct from old.org_id
     or new.id is distinct from old.id
     or new.created_by is distinct from old.created_by
     or new.transaction_number is distinct from old.transaction_number
     or new.created_at is distinct from old.created_at then
    raise exception 'Protected transaction identity cannot be changed';
  end if;

  -- Paid and void transactions are permanently locked.
  if old.status in ('paid', 'void') then
    raise exception 'Paid or void transactions are locked';
  end if;

  -- Submitted transactions can only be changed by workflow RPC.
  if old.status <> 'draft' and v_rpc is distinct from 'on' then
    raise exception 'Submitted transactions must use workflow RPC';
  end if;

  -- Direct draft edits cannot change workflow metadata.
  if v_rpc is distinct from 'on' then
    if new.status is distinct from old.status
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or new.paid_by is distinct from old.paid_by
       or new.paid_at is distinct from old.paid_at
       or new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'Workflow fields can only be changed through RPC';
    end if;
  end if;

  return new;
end;
$$;

commit;
