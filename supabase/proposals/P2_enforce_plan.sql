begin;
create or replace function eco.guard_product() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- SQL Editor / proses server (tanpa sesi pengguna) tidak dibatasi.
  if auth.uid() is null then return new; end if;
  if not coalesce(eco.org_has_product(new.org_id, tg_argv[0]), false) then
    raise exception 'product_not_in_plan';
  end if;
  return new;
end $$;
drop trigger if exists accounting_accounts_plan_guard on eco.accounting_accounts;
create trigger accounting_accounts_plan_guard before insert on eco.accounting_accounts for each row execute function eco.guard_product('accounting');
drop trigger if exists accounting_periods_plan_guard on eco.accounting_periods;
create trigger accounting_periods_plan_guard before insert on eco.accounting_periods for each row execute function eco.guard_product('accounting');
drop trigger if exists accounting_journals_plan_guard on eco.accounting_journals;
create trigger accounting_journals_plan_guard before insert on eco.accounting_journals for each row execute function eco.guard_product('accounting');
drop trigger if exists accounting_journal_lines_plan_guard on eco.accounting_journal_lines;
create trigger accounting_journal_lines_plan_guard before insert on eco.accounting_journal_lines for each row execute function eco.guard_product('accounting');
drop trigger if exists expense_categories_plan_guard on eco.expense_categories;
create trigger expense_categories_plan_guard before insert on eco.expense_categories for each row execute function eco.guard_product('expense');
drop trigger if exists expense_vendors_plan_guard on eco.expense_vendors;
create trigger expense_vendors_plan_guard before insert on eco.expense_vendors for each row execute function eco.guard_product('expense');
drop trigger if exists expense_transactions_plan_guard on eco.expense_transactions;
create trigger expense_transactions_plan_guard before insert on eco.expense_transactions for each row execute function eco.guard_product('expense');
drop trigger if exists expense_budgets_plan_guard on eco.expense_budgets;
create trigger expense_budgets_plan_guard before insert on eco.expense_budgets for each row execute function eco.guard_product('expense');
drop trigger if exists expense_recurring_plan_guard on eco.expense_recurring;
create trigger expense_recurring_plan_guard before insert on eco.expense_recurring for each row execute function eco.guard_product('expense');
drop trigger if exists expense_settings_plan_guard on eco.expense_settings;
create trigger expense_settings_plan_guard before insert on eco.expense_settings for each row execute function eco.guard_product('expense');
drop trigger if exists tax_records_plan_guard on eco.tax_records;
create trigger tax_records_plan_guard before insert on eco.tax_records for each row execute function eco.guard_product('tax');
drop trigger if exists tax_configurations_plan_guard on eco.tax_configurations;
create trigger tax_configurations_plan_guard before insert on eco.tax_configurations for each row execute function eco.guard_product('tax');
commit;
