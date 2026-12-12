-- StayFlow recurring expenses foundation (idempotent reconciliation)
-- Intended to follow the Expenses MVP schema/RPC migrations.
-- Safe to apply to an environment where the recurring objects already exist.
-- This migration does not enable pg_cron or run the generator.

BEGIN;

-- Recurring rule table.
CREATE TABLE IF NOT EXISTS public.expense_recurring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  property_id uuid NULL,
  category_id uuid NOT NULL,
  custom_category_name text NULL,
  title text NOT NULL,
  description text NULL,
  amount numeric NOT NULL,
  currency text NOT NULL DEFAULT 'EGP',
  frequency text NOT NULL,
  start_date date NOT NULL,
  next_due_date date NOT NULL,
  end_date date NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_recurring_rules_amount_check CHECK (amount > 0),
  CONSTRAINT expense_recurring_rules_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT expense_recurring_rules_frequency_check CHECK (frequency IN ('weekly','monthly','yearly')),
  CONSTRAINT expense_recurring_rules_dates CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT expense_recurring_rules_next_date CHECK (next_due_date >= start_date),
  CONSTRAINT expense_recurring_rules_title CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  CONSTRAINT expense_recurring_rules_id_company_key UNIQUE (id, company_id),
  CONSTRAINT expense_recurring_rules_category_company_fk
    FOREIGN KEY (category_id, company_id)
    REFERENCES public.expense_categories(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT expense_recurring_rules_property_company_fk
    FOREIGN KEY (property_id, company_id)
    REFERENCES public.properties(id, company_id) ON DELETE RESTRICT
);

-- Reconcile recurring metadata columns on expenses.
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS recurring_rule_id uuid NULL,
  ADD COLUMN IF NOT EXISTS generated_at timestamptz NULL;

-- Company-scoped relationship from generated expense to its rule.
DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.expenses'::regclass
       AND conname = 'expenses_recurring_rule_company_fk'
  ) THEN
    ALTER TABLE public.expenses
      ADD CONSTRAINT expenses_recurring_rule_company_fk
      FOREIGN KEY (recurring_rule_id, company_id)
      REFERENCES public.expense_recurring_rules(id, company_id)
      ON DELETE RESTRICT;
  END IF;
END;
$block$;

CREATE INDEX IF NOT EXISTS expense_recurring_rules_due_idx
  ON public.expense_recurring_rules(next_due_date)
  WHERE is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS expenses_recurring_occurrence_unique
  ON public.expenses(recurring_rule_id, expense_date)
  WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE public.expense_recurring_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS expense_recurring_rules_company_select
  ON public.expense_recurring_rules;
CREATE POLICY expense_recurring_rules_company_select
  ON public.expense_recurring_rules
  FOR SELECT TO authenticated
  USING (company_id = public.current_user_company_id());

DROP POLICY IF EXISTS expense_recurring_rules_company_manage
  ON public.expense_recurring_rules;
CREATE POLICY expense_recurring_rules_company_manage
  ON public.expense_recurring_rules
  FOR ALL TO authenticated
  USING (
    company_id = public.current_user_company_id()
    AND public.can_manage_company_users()
  )
  WITH CHECK (
    company_id = public.current_user_company_id()
    AND public.can_manage_company_users()
  );

REVOKE ALL ON TABLE public.expense_recurring_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.expense_recurring_rules TO authenticated;

CREATE OR REPLACE FUNCTION public.sf_exp_create_recurring_rule(
  p_category_id uuid,
  p_title text,
  p_amount numeric,
  p_frequency text,
  p_start_date date,
  p_currency text DEFAULT 'EGP',
  p_property_id uuid DEFAULT NULL,
  p_custom_category_name text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_end_date date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_company_id uuid;
  v_rule_id uuid;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  IF p_category_id IS NULL
     OR p_title IS NULL
     OR length(btrim(p_title)) NOT BETWEEN 1 AND 160
     OR p_amount IS NULL OR p_amount <= 0
     OR p_frequency NOT IN ('weekly','monthly','yearly')
     OR p_start_date IS NULL
     OR (p_end_date IS NOT NULL AND p_end_date < p_start_date)
     OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid recurring expense rule details.';
  END IF;

  INSERT INTO public.expense_recurring_rules(
    company_id, property_id, category_id, custom_category_name, title,
    description, amount, currency, frequency, start_date, next_due_date,
    end_date, created_by
  ) VALUES (
    v_company_id, p_property_id, p_category_id,
    NULLIF(btrim(p_custom_category_name),''), btrim(p_title),
    NULLIF(btrim(p_description),''), p_amount, p_currency, p_frequency,
    p_start_date, p_start_date, p_end_date, auth.uid()
  )
  RETURNING id INTO v_rule_id;

  RETURN v_rule_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sf_exp_update_recurring_rule(
  p_rule_id uuid,
  p_amount numeric,
  p_frequency text,
  p_next_due_date date,
  p_end_date date,
  p_is_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_company_id uuid;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  IF p_rule_id IS NULL
     OR p_amount IS NULL OR p_amount <= 0
     OR p_frequency NOT IN ('weekly','monthly','yearly')
     OR p_next_due_date IS NULL
     OR (p_end_date IS NOT NULL AND p_end_date < p_next_due_date) THEN
    RAISE EXCEPTION 'Invalid recurring rule update.';
  END IF;

  UPDATE public.expense_recurring_rules
     SET amount = p_amount,
         frequency = p_frequency,
         next_due_date = p_next_due_date,
         end_date = p_end_date,
         is_active = COALESCE(p_is_active, is_active),
         updated_at = now()
   WHERE id = p_rule_id
     AND company_id = v_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recurring rule not found.';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.sf_exp_create_recurring_rule(
  uuid,text,numeric,text,date,text,uuid,text,text,date
) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sf_exp_update_recurring_rule(
  uuid,numeric,text,date,date,boolean
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.sf_exp_create_recurring_rule(
  uuid,text,numeric,text,date,text,uuid,text,text,date
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_update_recurring_rule(
  uuid,numeric,text,date,date,boolean
) TO authenticated;

COMMIT;
