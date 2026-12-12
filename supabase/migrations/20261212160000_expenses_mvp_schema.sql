-- StayFlow Expenses MVP schema (Staging-first)
-- Additive only. No changes to existing financial RPCs or Production.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS properties_id_company_uidx
  ON public.properties (id, company_id);

CREATE TABLE public.expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  name text NOT NULL,
  slug text NOT NULL,
  label_en text NOT NULL,
  label_ar text NOT NULL,
  is_system boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_categories_name_nonempty CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT expense_categories_slug_format CHECK (slug ~ '^[a-z][a-z0-9_]{1,49}$'),
  CONSTRAINT expense_categories_company_slug_key UNIQUE (company_id, slug),
  CONSTRAINT expense_categories_id_company_key UNIQUE (id, company_id)
);

CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  property_id uuid NULL,
  category_id uuid NOT NULL,
  custom_category_name text NULL,
  title text NOT NULL,
  description text NULL,
  expense_date date NOT NULL,
  amount numeric(20,4) NOT NULL,
  currency text NOT NULL DEFAULT 'EGP',
  status text NOT NULL DEFAULT 'draft',
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL,
  CONSTRAINT expenses_title_nonempty CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  CONSTRAINT expenses_amount_positive CHECK (amount > 0),
  CONSTRAINT expenses_currency_format CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT expenses_status_check CHECK (status IN ('draft','open','partially_paid','paid','cancelled','voided')),
  CONSTRAINT expenses_id_company_key UNIQUE (id, company_id),
  CONSTRAINT expenses_property_company_fk
    FOREIGN KEY (property_id, company_id)
    REFERENCES public.properties(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT expenses_category_company_fk
    FOREIGN KEY (category_id, company_id)
    REFERENCES public.expense_categories(id, company_id) ON DELETE RESTRICT
);

CREATE TABLE public.expense_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  expense_id uuid NOT NULL,
  entry_type text NOT NULL,
  amount numeric(20,4) NOT NULL,
  currency text NOT NULL,
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  payment_method text NULL,
  reference_number text NULL,
  reverses_entry_id uuid NULL,
  adjustment_direction text NULL,
  reason text NULL,
  notes text NULL,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_ledger_amount_positive CHECK (amount > 0),
  CONSTRAINT expense_ledger_currency_format CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT expense_ledger_entry_type_check CHECK (entry_type IN ('payment','reversal','refund','adjustment')),
  CONSTRAINT expense_ledger_adjustment_check CHECK (
    (entry_type = 'adjustment' AND adjustment_direction IN ('debit','credit'))
    OR (entry_type <> 'adjustment' AND adjustment_direction IS NULL)
  ),
  CONSTRAINT expense_ledger_reversal_check CHECK (
    (entry_type = 'reversal' AND reverses_entry_id IS NOT NULL)
    OR (entry_type <> 'reversal' AND reverses_entry_id IS NULL)
  ),
  CONSTRAINT expense_ledger_id_company_key UNIQUE (id, company_id),
  CONSTRAINT expense_ledger_expense_company_fk
    FOREIGN KEY (expense_id, company_id)
    REFERENCES public.expenses(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT expense_ledger_reverses_company_fk
    FOREIGN KEY (reverses_entry_id, company_id)
    REFERENCES public.expense_ledger_entries(id, company_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX expense_ledger_one_reversal_per_entry_uidx
  ON public.expense_ledger_entries (reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL;

CREATE TABLE public.expense_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  expense_id uuid NOT NULL,
  action text NOT NULL,
  changes jsonb NOT NULL DEFAULT '{}'::jsonb,
  performed_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT expense_audit_action_nonempty CHECK (length(btrim(action)) BETWEEN 1 AND 80),
  CONSTRAINT expense_audit_expense_company_fk
    FOREIGN KEY (expense_id, company_id)
    REFERENCES public.expenses(id, company_id) ON DELETE RESTRICT
);

CREATE INDEX expenses_company_date_idx ON public.expenses(company_id, expense_date DESC);
CREATE INDEX expenses_company_status_idx ON public.expenses(company_id, status);
CREATE INDEX expenses_company_property_idx ON public.expenses(company_id, property_id);
CREATE INDEX expense_ledger_company_expense_date_idx
  ON public.expense_ledger_entries(company_id, expense_id, entry_date DESC);
CREATE INDEX expense_audit_company_expense_date_idx
  ON public.expense_audit_log(company_id, expense_id, created_at DESC);

INSERT INTO public.expense_categories
  (company_id, name, slug, label_en, label_ar, is_system, sort_order)
SELECT c.id, v.name, v.slug, v.label_en, v.label_ar, true, v.sort_order
FROM public.companies c
CROSS JOIN (VALUES
  ('Apartment Rent','apartment_rent','Apartment Rent','إيجار شقة',10),
  ('Maintenance','maintenance','Maintenance','صيانة',20),
  ('Utilities','utilities','Utilities','مرافق',30),
  ('Supplies','supplies','Supplies','مستلزمات',40),
  ('Marketing','marketing','Marketing','تسويق',50),
  ('Other','other','Other','أخرى',60)
) AS v(name,slug,label_en,label_ar,sort_order)
WHERE c.is_active = true
ON CONFLICT (company_id, slug) DO NOTHING;

CREATE OR REPLACE FUNCTION public.sf_exp_validate_expense_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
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

  IF v_slug = 'other' THEN
    IF NEW.custom_category_name IS NULL
       OR length(btrim(NEW.custom_category_name)) NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'A custom category name is required for Other.';
    END IF;
  ELSIF NEW.custom_category_name IS NOT NULL THEN
    RAISE EXCEPTION 'Custom category name is only valid for Other.';
  END IF;

  IF v_slug = 'apartment_rent' AND NEW.property_id IS NULL THEN
    RAISE EXCEPTION 'Apartment Rent requires a property.';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER sf_exp_validate_expense_fields_trg
BEFORE INSERT OR UPDATE OF company_id, category_id, property_id, custom_category_name
ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.sf_exp_validate_expense_fields();

CREATE OR REPLACE FUNCTION public.sf_exp_prevent_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Expense ledger entries are immutable; append a reversal or adjustment.';
END;
$$;

CREATE TRIGGER sf_exp_ledger_immutable_trg
BEFORE UPDATE OR DELETE ON public.expense_ledger_entries
FOR EACH ROW EXECUTE FUNCTION public.sf_exp_prevent_ledger_mutation();

CREATE OR REPLACE FUNCTION public.sf_exp_write_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_expense_id uuid;
  v_company_id uuid;
  v_action text;
  v_changes jsonb;
BEGIN
  IF TG_TABLE_NAME = 'expenses' THEN
    v_expense_id := NEW.id;
    v_company_id := NEW.company_id;
    v_action := CASE WHEN TG_OP = 'INSERT' THEN 'created' ELSE 'updated' END;
    v_changes := jsonb_build_object('status', NEW.status, 'amount', NEW.amount, 'currency', NEW.currency);
  ELSE
    v_expense_id := NEW.expense_id;
    v_company_id := NEW.company_id;
    v_action := 'ledger_' || NEW.entry_type;
    v_changes := jsonb_build_object('entry_id', NEW.id, 'amount', NEW.amount, 'currency', NEW.currency, 'entry_date', NEW.entry_date);
  END IF;

  INSERT INTO public.expense_audit_log(company_id, expense_id, action, changes, performed_by)
  VALUES (v_company_id, v_expense_id, v_action, v_changes, auth.uid());

  RETURN NEW;
END;
$$;

CREATE TRIGGER sf_expenses_audit_trg
AFTER INSERT OR UPDATE ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.sf_exp_write_audit_log();

CREATE TRIGGER sf_exp_ledger_audit_trg
AFTER INSERT ON public.expense_ledger_entries
FOR EACH ROW EXECUTE FUNCTION public.sf_exp_write_audit_log();

ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY expense_categories_company_select ON public.expense_categories
  FOR SELECT TO authenticated
  USING (company_id = (SELECT public.current_user_company_id()));

CREATE POLICY expenses_company_select ON public.expenses
  FOR SELECT TO authenticated
  USING (company_id = (SELECT public.current_user_company_id()));

CREATE POLICY expense_ledger_company_select ON public.expense_ledger_entries
  FOR SELECT TO authenticated
  USING (company_id = (SELECT public.current_user_company_id()));

CREATE POLICY expense_audit_company_select ON public.expense_audit_log
  FOR SELECT TO authenticated
  USING (company_id = (SELECT public.current_user_company_id()));

REVOKE ALL ON TABLE public.expense_categories, public.expenses,
  public.expense_ledger_entries, public.expense_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.expense_categories, public.expenses,
  public.expense_ledger_entries, public.expense_audit_log TO authenticated;

REVOKE EXECUTE ON FUNCTION public.sf_exp_validate_expense_fields() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sf_exp_prevent_ledger_mutation() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sf_exp_write_audit_log() FROM PUBLIC, anon, authenticated;

COMMIT;