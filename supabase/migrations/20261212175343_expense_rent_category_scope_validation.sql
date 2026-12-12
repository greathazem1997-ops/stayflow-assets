-- Keep Apartment Rent exclusively in recurring expenses.
-- Staging only. No data changes.
BEGIN;

CREATE OR REPLACE FUNCTION public.sf_exp_validate_expense_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_slug text;
BEGIN
  SELECT ec.slug INTO v_slug
  FROM public.expense_categories ec
  WHERE ec.id = NEW.category_id
    AND ec.company_id = NEW.company_id
    AND ec.is_active = true;

  IF v_slug IS NULL THEN
    RAISE EXCEPTION 'Expense category is unavailable for this company.';
  END IF;

  IF v_slug = 'apartment_rent' THEN
    RAISE EXCEPTION 'Apartment Rent can only be created as a recurring expense rule.';
  END IF;

  IF v_slug = 'other' THEN
    IF NEW.custom_category_name IS NULL
       OR length(btrim(NEW.custom_category_name)) NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'A custom category name is required for Other.';
    END IF;
  ELSIF NEW.custom_category_name IS NOT NULL THEN
    RAISE EXCEPTION 'Custom category name is only valid for Other.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_validate_recurring_rule_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_slug text;
BEGIN
  SELECT ec.slug INTO v_slug
  FROM public.expense_categories ec
  WHERE ec.id = NEW.category_id
    AND ec.company_id = NEW.company_id
    AND ec.is_active = true;

  IF v_slug IS NULL THEN
    RAISE EXCEPTION 'Recurring expense category is unavailable for this company.';
  END IF;

  IF v_slug = 'other' THEN
    IF NEW.custom_category_name IS NULL
       OR length(btrim(NEW.custom_category_name)) NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'A custom category name is required for Other.';
    END IF;
  ELSIF NEW.custom_category_name IS NOT NULL THEN
    RAISE EXCEPTION 'Custom category name is only valid for Other.';
  END IF;

  IF v_slug = 'apartment_rent' AND NEW.property_id IS NULL THEN
    RAISE EXCEPTION 'Apartment Rent recurring rules require a property.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sf_exp_recurring_validate_fields_trg
  ON public.expense_recurring_rules;

CREATE TRIGGER sf_exp_recurring_validate_fields_trg
BEFORE INSERT OR UPDATE OF company_id, category_id, property_id, custom_category_name
ON public.expense_recurring_rules
FOR EACH ROW
EXECUTE FUNCTION public.sf_exp_validate_recurring_rule_fields();

-- Trigger functions are invoked by PostgreSQL, not directly by API roles.
-- Remove the default PUBLIC EXECUTE grant and keep them internal-only.
REVOKE ALL ON FUNCTION public.sf_exp_validate_expense_fields()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sf_exp_validate_recurring_rule_fields()
  FROM PUBLIC, anon, authenticated;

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
AS $$
DECLARE
  v_company_id uuid;
  v_rule_id uuid;
  v_slug text;
  v_custom_category_name text;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  SELECT ec.slug INTO v_slug
  FROM public.expense_categories ec
  WHERE ec.id = p_category_id
    AND ec.company_id = v_company_id
    AND ec.is_active = true;

  IF v_slug IS NULL THEN
    RAISE EXCEPTION 'Recurring expense category is unavailable for this company.';
  END IF;

  v_custom_category_name := NULLIF(btrim(p_custom_category_name), '');

  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 160
     OR p_amount IS NULL OR p_amount <= 0
     OR p_frequency IS NULL OR p_frequency NOT IN ('weekly','monthly','yearly')
     OR p_start_date IS NULL
     OR (p_end_date IS NOT NULL AND p_end_date < p_start_date)
     OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid recurring expense rule details.';
  END IF;

  IF v_slug = 'other' THEN
    IF v_custom_category_name IS NULL
       OR length(v_custom_category_name) NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'A custom category name is required for Other.';
    END IF;
  ELSIF v_custom_category_name IS NOT NULL THEN
    RAISE EXCEPTION 'Custom category name is only valid for Other.';
  END IF;

  IF v_slug = 'apartment_rent' AND p_property_id IS NULL THEN
    RAISE EXCEPTION 'Apartment Rent recurring rules require a property.';
  END IF;

  INSERT INTO public.expense_recurring_rules(
    company_id, property_id, category_id, custom_category_name, title,
    description, amount, currency, frequency, start_date, next_due_date,
    end_date, created_by
  ) VALUES (
    v_company_id, p_property_id, p_category_id,
    v_custom_category_name, btrim(p_title),
    NULLIF(btrim(p_description),''), p_amount, p_currency, p_frequency,
    p_start_date, p_start_date, p_end_date, auth.uid()
  ) RETURNING id INTO v_rule_id;

  RETURN v_rule_id;
END;
$$;

COMMIT;