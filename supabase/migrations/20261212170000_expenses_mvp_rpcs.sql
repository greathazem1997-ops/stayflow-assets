-- StayFlow Expenses MVP RPCs and authorization
-- Staging only. SECURITY DEFINER entry points enforce active company owner/admin.
BEGIN;

CREATE OR REPLACE FUNCTION public.sf_exp_current_company_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
BEGIN
  SELECT p.company_id
    INTO v_company_id
    FROM public.profiles p
   WHERE p.id = auth.uid()
     AND p.is_active = true
     AND p.company_id IS NOT NULL;

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Insufficient permissions.';
  END IF;

  RETURN v_company_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_authorize(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
  v_role text;
BEGIN
  SELECT p.company_id, p.role
    INTO v_company_id, v_role
    FROM public.profiles p
   WHERE p.id = auth.uid()
     AND p.is_active = true;

  IF v_company_id IS NULL
     OR p_company_id IS NULL
     OR p_company_id IS DISTINCT FROM v_company_id
     OR v_role NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'Insufficient permissions.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_refresh_status(p_expense_id uuid, p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_amount numeric(20,4);
  v_currency text;
  v_paid numeric(20,4);
  v_status text;
BEGIN
  SELECT e.amount, e.currency
    INTO v_amount, v_currency
    FROM public.expenses e
   WHERE e.id = p_expense_id
     AND e.company_id = p_company_id
     AND e.deleted_at IS NULL
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found.';
  END IF;

  SELECT COALESCE(SUM(
    CASE
      WHEN le.entry_type = 'payment' THEN le.amount
      WHEN le.entry_type = 'refund' THEN -le.amount
      WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'debit' THEN le.amount
      WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'credit' THEN -le.amount
      WHEN le.entry_type = 'reversal' THEN
        CASE
          WHEN original.entry_type = 'payment' THEN -le.amount
          WHEN original.entry_type = 'refund' THEN le.amount
          WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'debit' THEN -le.amount
          WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'credit' THEN le.amount
          ELSE 0
        END
      ELSE 0
    END
  ),0)
    INTO v_paid
    FROM public.expense_ledger_entries le
    LEFT JOIN public.expense_ledger_entries original
      ON original.id = le.reverses_entry_id
     AND original.company_id = le.company_id
   WHERE le.expense_id = p_expense_id
     AND le.company_id = p_company_id;

  IF v_paid < 0 OR v_paid > v_amount THEN
    RAISE EXCEPTION 'Ledger balance would be outside the expense amount.';
  END IF;

  v_status := CASE
    WHEN v_paid = 0 THEN 'open'
    WHEN v_paid < v_amount THEN 'partially_paid'
    ELSE 'paid'
  END;

  UPDATE public.expenses
     SET status = v_status,
         updated_at = now()
   WHERE id = p_expense_id
     AND company_id = p_company_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_create_expense(
  p_category_id uuid,
  p_title text,
  p_expense_date date,
  p_amount numeric,
  p_currency text DEFAULT 'EGP',
  p_property_id uuid DEFAULT NULL,
  p_custom_category_name text DEFAULT NULL,
  p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
  v_expense_id uuid;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  IF p_amount IS NULL OR p_amount <= 0 OR p_expense_date IS NULL
     OR p_title IS NULL OR length(btrim(p_title)) = 0
     OR p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid expense details.';
  END IF;

  INSERT INTO public.expenses(
    company_id, property_id, category_id, custom_category_name,
    title, description, expense_date, amount, currency, status, created_by
  )
  VALUES (
    v_company_id, p_property_id, p_category_id, NULLIF(btrim(p_custom_category_name),''),
    btrim(p_title), NULLIF(btrim(p_description),''), p_expense_date,
    p_amount, p_currency, 'open', auth.uid()
  )
  RETURNING id INTO v_expense_id;

  RETURN v_expense_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_record_ledger_entry(
  p_expense_id uuid,
  p_entry_type text,
  p_amount numeric,
  p_entry_date date DEFAULT CURRENT_DATE,
  p_payment_method text DEFAULT NULL,
  p_reference_number text DEFAULT NULL,
  p_adjustment_direction text DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
  v_expense public.expenses%ROWTYPE;
  v_entry_id uuid;
  v_paid numeric(20,4);
  v_delta numeric(20,4);
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  IF p_amount IS NULL OR p_amount <= 0 OR p_entry_date IS NULL
     OR p_entry_type NOT IN ('payment','refund','adjustment') THEN
    RAISE EXCEPTION 'Invalid ledger entry.';
  END IF;
  IF p_entry_type = 'adjustment' AND p_adjustment_direction NOT IN ('debit','credit') THEN
    RAISE EXCEPTION 'Adjustment direction must be debit or credit.';
  END IF;
  IF p_entry_type <> 'adjustment' AND p_adjustment_direction IS NOT NULL THEN
    RAISE EXCEPTION 'Adjustment direction is only valid for adjustments.';
  END IF;

  SELECT * INTO v_expense
    FROM public.expenses e
   WHERE e.id = p_expense_id
     AND e.company_id = v_company_id
     AND e.deleted_at IS NULL
   FOR UPDATE;

  IF NOT FOUND OR v_expense.status IN ('cancelled','voided') THEN
    RAISE EXCEPTION 'Expense is unavailable.';
  END IF;

  IF p_entry_type = 'payment' AND p_amount > v_expense.amount THEN
    RAISE EXCEPTION 'Payment exceeds expense amount.';
  END IF;

  v_delta := CASE
    WHEN p_entry_type = 'payment' THEN p_amount
    WHEN p_entry_type = 'refund' THEN -p_amount
    WHEN p_adjustment_direction = 'debit' THEN p_amount
    ELSE -p_amount
  END;

  SELECT COALESCE(SUM(
    CASE
      WHEN le.entry_type = 'payment' THEN le.amount
      WHEN le.entry_type = 'refund' THEN -le.amount
      WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'debit' THEN le.amount
      WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'credit' THEN -le.amount
      WHEN le.entry_type = 'reversal' THEN
        CASE
          WHEN original.entry_type = 'payment' THEN -le.amount
          WHEN original.entry_type = 'refund' THEN le.amount
          WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'debit' THEN -le.amount
          WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'credit' THEN le.amount
          ELSE 0
        END
      ELSE 0
    END
  ),0)
    INTO v_paid
    FROM public.expense_ledger_entries le
    LEFT JOIN public.expense_ledger_entries original
      ON original.id = le.reverses_entry_id
     AND original.company_id = le.company_id
   WHERE le.expense_id = p_expense_id
     AND le.company_id = v_company_id;

  IF v_paid + v_delta < 0 OR v_paid + v_delta > v_expense.amount THEN
    RAISE EXCEPTION 'Entry would make paid amount negative or greater than expense amount.';
  END IF;

  INSERT INTO public.expense_ledger_entries(
    company_id, expense_id, entry_type, amount, currency, entry_date,
    payment_method, reference_number, adjustment_direction, reason, notes, created_by
  )
  VALUES (
    v_company_id, p_expense_id, p_entry_type, p_amount, v_expense.currency, p_entry_date,
    NULLIF(btrim(p_payment_method),''), NULLIF(btrim(p_reference_number),''),
    p_adjustment_direction, NULLIF(btrim(p_reason),''), NULLIF(btrim(p_notes),''), auth.uid()
  )
  RETURNING id INTO v_entry_id;

  PERFORM public.sf_exp_refresh_status(p_expense_id, v_company_id);
  RETURN v_entry_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_reverse_entry(
  p_entry_id uuid,
  p_entry_date date DEFAULT CURRENT_DATE,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
  v_original public.expense_ledger_entries%ROWTYPE;
  v_expense public.expenses%ROWTYPE;
  v_reversal_id uuid;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  SELECT * INTO v_original
    FROM public.expense_ledger_entries le
   WHERE le.id = p_entry_id
     AND le.company_id = v_company_id
   FOR UPDATE;

  IF NOT FOUND OR v_original.entry_type = 'reversal' THEN
    RAISE EXCEPTION 'Ledger entry cannot be reversed.';
  END IF;

  SELECT * INTO v_expense
    FROM public.expenses e
   WHERE e.id = v_original.expense_id
     AND e.company_id = v_company_id
   FOR UPDATE;

  IF NOT FOUND OR v_expense.deleted_at IS NOT NULL OR v_expense.status IN ('cancelled','voided') THEN
    RAISE EXCEPTION 'Expense is unavailable.';
  END IF;

  INSERT INTO public.expense_ledger_entries(
    company_id, expense_id, entry_type, amount, currency, entry_date,
    reverses_entry_id, reason, created_by
  )
  VALUES (
    v_company_id, v_original.expense_id, 'reversal', v_original.amount,
    v_original.currency, COALESCE(p_entry_date,CURRENT_DATE),
    v_original.id, NULLIF(btrim(p_reason),''), auth.uid()
  )
  RETURNING id INTO v_reversal_id;

  PERFORM public.sf_exp_refresh_status(v_original.expense_id, v_company_id);
  RETURN v_reversal_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_cancel_expense(p_expense_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
  v_expense public.expenses%ROWTYPE;
  v_count integer;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  SELECT * INTO v_expense
    FROM public.expenses e
   WHERE e.id = p_expense_id
     AND e.company_id = v_company_id
   FOR UPDATE;

  IF NOT FOUND OR v_expense.deleted_at IS NOT NULL OR v_expense.status IN ('cancelled','voided') THEN
    RAISE EXCEPTION 'Expense cannot be cancelled.';
  END IF;

  SELECT count(*) INTO v_count
    FROM public.expense_ledger_entries le
   WHERE le.expense_id = p_expense_id
     AND le.company_id = v_company_id;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'Expense with ledger history must be reversed and voided, not cancelled.';
  END IF;

  UPDATE public.expenses
     SET status = 'cancelled', deleted_at = now(), updated_at = now()
   WHERE id = p_expense_id AND company_id = v_company_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_void_expense(p_expense_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
  v_expense public.expenses%ROWTYPE;
  v_paid numeric(20,4);
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  SELECT * INTO v_expense
    FROM public.expenses e
   WHERE e.id = p_expense_id
     AND e.company_id = v_company_id
   FOR UPDATE;

  IF NOT FOUND OR v_expense.deleted_at IS NOT NULL OR v_expense.status IN ('cancelled','voided') THEN
    RAISE EXCEPTION 'Expense cannot be voided.';
  END IF;

  SELECT COALESCE(SUM(
    CASE
      WHEN le.entry_type = 'payment' THEN le.amount
      WHEN le.entry_type = 'refund' THEN -le.amount
      WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'debit' THEN le.amount
      WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'credit' THEN -le.amount
      WHEN le.entry_type = 'reversal' THEN
        CASE
          WHEN original.entry_type = 'payment' THEN -le.amount
          WHEN original.entry_type = 'refund' THEN le.amount
          WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'debit' THEN -le.amount
          WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'credit' THEN le.amount
          ELSE 0
        END
      ELSE 0
    END
  ),0)
    INTO v_paid
    FROM public.expense_ledger_entries le
    LEFT JOIN public.expense_ledger_entries original
      ON original.id = le.reverses_entry_id
     AND original.company_id = le.company_id
   WHERE le.expense_id = p_expense_id
     AND le.company_id = v_company_id;

  IF v_paid <> 0 THEN
    RAISE EXCEPTION 'Reverse all live ledger entries before voiding this expense.';
  END IF;

  UPDATE public.expenses
     SET status = 'voided', deleted_at = now(), updated_at = now()
   WHERE id = p_expense_id AND company_id = v_company_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_get_categories()
RETURNS TABLE(id uuid, slug text, label_en text, label_ar text, sort_order integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  RETURN QUERY
  SELECT ec.id, ec.slug, ec.label_en, ec.label_ar, ec.sort_order
    FROM public.expense_categories ec
   WHERE ec.company_id = v_company_id
     AND ec.is_active = true
   ORDER BY ec.sort_order, ec.label_en;
END;
$$;

CREATE OR REPLACE FUNCTION public.sf_exp_get_expenses(
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_property_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL
)
RETURNS TABLE(
  id uuid, title text, description text, expense_date date, amount numeric,
  currency text, status text, property_id uuid, property_name text,
  category_id uuid, category_slug text, category_label_en text,
  category_label_ar text, custom_category_name text,
  paid numeric, outstanding numeric, created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company_id uuid;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);

  IF p_from IS NOT NULL AND p_to IS NOT NULL AND p_from > p_to THEN
    RAISE EXCEPTION 'Invalid date range.';
  END IF;

  RETURN QUERY
  SELECT
    e.id, e.title, e.description, e.expense_date, e.amount, e.currency, e.status,
    e.property_id, pr.property_name,
    e.category_id, ec.slug, ec.label_en, ec.label_ar, e.custom_category_name,
    COALESCE(ledger.paid,0)::numeric,
    (e.amount - COALESCE(ledger.paid,0))::numeric,
    e.created_at
  FROM public.expenses e
  JOIN public.expense_categories ec
    ON ec.id = e.category_id AND ec.company_id = e.company_id
  LEFT JOIN public.properties pr
    ON pr.id = e.property_id AND pr.company_id = e.company_id
  LEFT JOIN LATERAL (
    SELECT SUM(
      CASE
        WHEN le.entry_type = 'payment' THEN le.amount
        WHEN le.entry_type = 'refund' THEN -le.amount
        WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'debit' THEN le.amount
        WHEN le.entry_type = 'adjustment' AND le.adjustment_direction = 'credit' THEN -le.amount
        WHEN le.entry_type = 'reversal' THEN
          CASE
            WHEN original.entry_type = 'payment' THEN -le.amount
            WHEN original.entry_type = 'refund' THEN le.amount
            WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'debit' THEN -le.amount
            WHEN original.entry_type = 'adjustment' AND original.adjustment_direction = 'credit' THEN le.amount
            ELSE 0
          END
        ELSE 0
      END
    ) AS paid
    FROM public.expense_ledger_entries le
    LEFT JOIN public.expense_ledger_entries original
      ON original.id = le.reverses_entry_id AND original.company_id = le.company_id
    WHERE le.expense_id = e.id AND le.company_id = e.company_id
  ) ledger ON true
  WHERE e.company_id = v_company_id
    AND e.deleted_at IS NULL
    AND e.status NOT IN ('cancelled','voided')
    AND (p_from IS NULL OR e.expense_date >= p_from)
    AND (p_to IS NULL OR e.expense_date <= p_to)
    AND (p_property_id IS NULL OR e.property_id = p_property_id)
    AND (p_status IS NULL OR e.status = p_status)
  ORDER BY e.expense_date DESC, e.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.sf_exp_current_company_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sf_exp_authorize(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sf_exp_refresh_status(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sf_exp_create_expense(uuid,text,date,numeric,text,uuid,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sf_exp_record_ledger_entry(uuid,text,numeric,date,text,text,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sf_exp_reverse_entry(uuid,date,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sf_exp_cancel_expense(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sf_exp_void_expense(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sf_exp_get_categories() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sf_exp_get_expenses(date,date,uuid,text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.sf_exp_create_expense(uuid,text,date,numeric,text,uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_record_ledger_entry(uuid,text,numeric,date,text,text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_reverse_entry(uuid,date,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_cancel_expense(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_void_expense(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_get_categories() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_get_expenses(date,date,uuid,text) TO authenticated;

COMMIT;