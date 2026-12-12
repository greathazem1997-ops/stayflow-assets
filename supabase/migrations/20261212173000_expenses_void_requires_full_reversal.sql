-- Tighten voiding: every original ledger entry must have its own reversal.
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
  v_unreversed integer;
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

  SELECT count(*) INTO v_unreversed
    FROM public.expense_ledger_entries le
   WHERE le.expense_id = p_expense_id
     AND le.company_id = v_company_id
     AND le.entry_type <> 'reversal'
     AND NOT EXISTS (
       SELECT 1 FROM public.expense_ledger_entries rev
        WHERE rev.reverses_entry_id = le.id
          AND rev.company_id = le.company_id
     );

  IF v_unreversed > 0 THEN
    RAISE EXCEPTION 'Reverse every original ledger entry before voiding this expense.';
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
    RAISE EXCEPTION 'Expense ledger balance must be zero before voiding.';
  END IF;

  UPDATE public.expenses
     SET status = 'voided', deleted_at = now(), updated_at = now()
   WHERE id = p_expense_id AND company_id = v_company_id;
END;
$$;

REVOKE ALL ON FUNCTION public.sf_exp_void_expense(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sf_exp_void_expense(uuid) TO authenticated;