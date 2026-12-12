-- Assert the recurring-expenses foundation is present before downstream use.
-- This is an adoption/consistency check; it does not recreate or mutate existing objects.

DO $check$
BEGIN
  IF to_regclass('public.expense_recurring_rules') IS NULL THEN
    RAISE EXCEPTION 'Recurring foundation missing: public.expense_recurring_rules';
  END IF;

  IF to_regprocedure('public.sf_exp_create_recurring_rule(uuid,text,numeric,text,date,text,uuid,text,text,date)') IS NULL THEN
    RAISE EXCEPTION 'Recurring foundation missing: sf_exp_create_recurring_rule signature';
  END IF;

  IF to_regprocedure('public.sf_exp_update_recurring_rule(uuid,numeric,text,date,date,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Recurring foundation missing: sf_exp_update_recurring_rule signature';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = 'expense_recurring_rules'
       AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Recurring foundation table exists without RLS enabled';
  END IF;
END;
$check$;
