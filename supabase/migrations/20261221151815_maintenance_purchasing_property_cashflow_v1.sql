-- Include purchasing disbursements in property-level cash outflow.
CREATE OR REPLACE FUNCTION public.sf_fin_property_performance_v2(p_company_id uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_basis text DEFAULT 'cash'::text, p_property_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(property_id uuid, property_name text, property_type text, currency text, total_revenue numeric, total_operating_costs numeric, net_operating_profit numeric, cash_inflow numeric, cash_outflow numeric, net_cash_flow numeric, outstanding_receivables numeric, outstanding_payables numeric, reservations_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column

DECLARE
  v_company_id uuid;
  v_role text;
  v_is_super_admin boolean;
  v_is_platform_admin boolean;
  v_as_of date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF p_company_id IS NULL THEN RAISE EXCEPTION 'Company is required.'; END IF;
  IF p_basis IS NULL OR p_basis NOT IN ('cash', 'accrual') THEN
    RAISE EXCEPTION 'Invalid accounting basis.';
  END IF;
  IF p_from IS NOT NULL AND p_to IS NOT NULL AND p_from > p_to THEN
    RAISE EXCEPTION 'Invalid date range.';
  END IF;

  SELECT p.company_id, p.role, p.is_super_admin, p.is_platform_admin
  INTO v_company_id, v_role, v_is_super_admin, v_is_platform_admin
  FROM public.profiles p
  JOIN public.companies c ON c.id = p.company_id
  WHERE p.id = auth.uid() AND p.is_active = true AND c.is_active = true;

  IF v_company_id IS NULL
     OR v_company_id IS DISTINCT FROM p_company_id
     OR COALESCE(v_is_platform_admin, false) = true
     OR NOT (COALESCE(v_role IN ('owner', 'admin'), false)
             OR COALESCE(v_is_super_admin, false)) THEN
    RAISE EXCEPTION 'Insufficient permissions.';
  END IF;

  v_as_of := COALESCE(p_to, CURRENT_DATE);

  IF p_property_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.properties pr
    WHERE pr.id = p_property_id AND pr.company_id = p_company_id
  ) THEN
    RAISE EXCEPTION 'Property not found in this company.';
  END IF;

  RETURN QUERY
  WITH
  company_properties AS (
    SELECT pr.id, pr.property_name, pr.property_type, pr.status
    FROM public.properties pr
    WHERE pr.company_id = p_company_id
      AND (p_property_id IS NULL OR pr.id = p_property_id)
  ),
  reservation_transactions AS (
    SELECT r.property_id, r.id AS reservation_id,
      r.currency::text AS reservation_currency,
      t.currency::text AS transaction_currency,
      CASE
        WHEN t.transaction_type = 'Legacy Import'
          AND t.transaction_date IS NULL
          AND (t.notes ILIKE '%Historical collection date unknown%'
            OR t.notes ILIKE '%Imported from reservations.paid_amount%')
        THEN r.created_at::date
        ELSE t.transaction_date
      END AS effective_date,
      CASE
        WHEN t.transaction_type IN ('Payment', 'Legacy Import') THEN t.amount
        WHEN t.transaction_type = 'Refund' THEN -t.amount
        ELSE 0
      END AS signed_amount
    FROM public.reservation_payment_transactions t
    JOIN public.reservations r
      ON r.id = t.reservation_id AND r.company_id = t.company_id
    WHERE t.company_id = p_company_id
      AND (p_property_id IS NULL OR r.property_id = p_property_id)
  ),
  reservation_cash AS (
    SELECT property_id, transaction_currency AS currency,
      SUM(signed_amount) AS amount
    FROM reservation_transactions
    WHERE effective_date IS NOT NULL
      AND (p_from IS NULL OR effective_date >= p_from)
      AND (p_to IS NULL OR effective_date <= p_to)
    GROUP BY property_id, transaction_currency
  ),
  reservation_paid_asof AS (
    SELECT reservation_id, reservation_currency AS currency,
      SUM(signed_amount) AS amount
    FROM reservation_transactions
    WHERE effective_date IS NOT NULL AND effective_date <= v_as_of
      AND transaction_currency = reservation_currency
    GROUP BY reservation_id, reservation_currency
  ),
  reservation_accrual AS (
    SELECT r.property_id, r.currency::text AS currency,
      SUM(r.total_amount) AS amount, COUNT(*) AS reservation_count
    FROM public.reservations r
    WHERE r.company_id = p_company_id
      AND (p_property_id IS NULL OR r.property_id = p_property_id)
      AND COALESCE(r.reservation_status, '') NOT IN ('Cancelled', 'No Show')
      AND (p_from IS NULL OR r.check_in >= p_from)
      AND (p_to IS NULL OR r.check_in <= p_to)
    GROUP BY r.property_id, r.currency
  ),
  reservation_receivables AS (
    SELECT r.property_id, r.currency::text AS currency,
      SUM(GREATEST(COALESCE(r.total_amount, 0) - COALESCE(rp.amount, 0), 0)) AS amount
    FROM public.reservations r
    LEFT JOIN reservation_paid_asof rp
      ON rp.reservation_id = r.id AND rp.currency = r.currency::text
    WHERE r.company_id = p_company_id
      AND (p_property_id IS NULL OR r.property_id = p_property_id)
      AND r.check_in <= v_as_of
      AND COALESCE(r.reservation_status, '') NOT IN ('Cancelled', 'No Show')
    GROUP BY r.property_id, r.currency
  ),
  rental_cash AS (
    SELECT lc.property_id, rp.currency::text AS currency, SUM(t.amount) AS amount
    FROM public.rent_payment_transactions t
    JOIN public.rent_payments rp
      ON rp.id = t.rent_payment_id AND rp.company_id = t.company_id
    JOIN public.long_term_contracts lc
      ON lc.id = rp.contract_id AND lc.company_id = rp.company_id
    WHERE t.company_id = p_company_id
      AND (p_property_id IS NULL OR lc.property_id = p_property_id)
      AND (p_from IS NULL OR t.payment_date >= p_from)
      AND (p_to IS NULL OR t.payment_date <= p_to)
    GROUP BY lc.property_id, rp.currency
  ),
  rental_paid_asof AS (
    SELECT rp.id AS rent_payment_id, rp.currency::text AS currency,
      SUM(t.amount) AS amount
    FROM public.rent_payment_transactions t
    JOIN public.rent_payments rp
      ON rp.id = t.rent_payment_id AND rp.company_id = t.company_id
    WHERE t.company_id = p_company_id AND t.payment_date <= v_as_of
    GROUP BY rp.id, rp.currency
  ),
  rental_accrual AS (
    SELECT lc.property_id, rp.currency::text AS currency, SUM(rp.amount_due) AS amount
    FROM public.rent_payments rp
    JOIN public.long_term_contracts lc
      ON lc.id = rp.contract_id AND lc.company_id = rp.company_id
    WHERE rp.company_id = p_company_id
      AND (p_property_id IS NULL OR lc.property_id = p_property_id)
      AND COALESCE(rp.payment_status, '') <> 'Cancelled'
      AND (p_from IS NULL OR rp.due_date >= p_from)
      AND (p_to IS NULL OR rp.due_date <= p_to)
    GROUP BY lc.property_id, rp.currency
  ),
  rental_receivables AS (
    SELECT lc.property_id, rp.currency::text AS currency,
      SUM(GREATEST(COALESCE(rp.amount_due, 0) - COALESCE(rpa.amount, 0), 0)) AS amount
    FROM public.rent_payments rp
    JOIN public.long_term_contracts lc
      ON lc.id = rp.contract_id AND lc.company_id = rp.company_id
    LEFT JOIN rental_paid_asof rpa
      ON rpa.rent_payment_id = rp.id AND rpa.currency = rp.currency::text
    WHERE rp.company_id = p_company_id
      AND (p_property_id IS NULL OR lc.property_id = p_property_id)
      AND rp.due_date <= v_as_of
      AND COALESCE(rp.payment_status, '') <> 'Cancelled'
    GROUP BY lc.property_id, rp.currency
  ),
  expense_cash AS (
    SELECT e.property_id, le.currency::text AS currency,
      SUM(CASE
        WHEN le.entry_type = 'payment' THEN le.amount
        WHEN le.entry_type = 'refund' THEN -le.amount
        WHEN le.entry_type = 'reversal' THEN
          CASE WHEN original.entry_type = 'payment' THEN -le.amount
               WHEN original.entry_type = 'refund' THEN le.amount ELSE 0 END
        ELSE 0 END) AS amount
    FROM public.expense_ledger_entries le
    JOIN public.expenses e ON e.id = le.expense_id AND e.company_id = le.company_id
    LEFT JOIN public.expense_ledger_entries original
      ON original.id = le.reverses_entry_id AND original.company_id = le.company_id
    WHERE le.company_id = p_company_id AND e.property_id IS NOT NULL
      AND (p_property_id IS NULL OR e.property_id = p_property_id)
      AND (p_from IS NULL OR le.entry_date >= p_from)
      AND (p_to IS NULL OR le.entry_date <= p_to)
    GROUP BY e.property_id, le.currency
  ),
  purchase_cash AS (
    SELECT pr.property_id, pr.currency::text AS currency, SUM(pay.amount) AS amount
    FROM public.maintenance_purchase_payments pay
    JOIN public.maintenance_purchase_payment_requests ppr
      ON ppr.id = pay.payment_request_id
    JOIN public.maintenance_purchase_requests pr
      ON pr.id = ppr.purchase_request_id
    WHERE pr.company_id = p_company_id
      AND pr.property_id IS NOT NULL
      AND (p_property_id IS NULL OR pr.property_id = p_property_id)
      AND (p_from IS NULL OR pay.paid_at::date >= p_from)
      AND (p_to IS NULL OR pay.paid_at::date <= p_to)
    GROUP BY pr.property_id, pr.currency
  ),
  expense_paid_asof AS (
    SELECT le.expense_id, le.currency::text AS currency,
      SUM(CASE
        WHEN le.entry_type = 'payment' THEN le.amount
        WHEN le.entry_type = 'refund' THEN -le.amount
        WHEN le.entry_type = 'reversal' THEN
          CASE WHEN original.entry_type = 'payment' THEN -le.amount
               WHEN original.entry_type = 'refund' THEN le.amount ELSE 0 END
        ELSE 0 END) AS amount
    FROM public.expense_ledger_entries le
    LEFT JOIN public.expense_ledger_entries original
      ON original.id = le.reverses_entry_id AND original.company_id = le.company_id
    WHERE le.company_id = p_company_id AND le.entry_date <= v_as_of
    GROUP BY le.expense_id, le.currency
  ),
  expense_accrual AS (
    SELECT e.property_id, e.currency::text AS currency, SUM(e.amount) AS amount
    FROM public.expenses e
    WHERE e.company_id = p_company_id AND e.property_id IS NOT NULL
      AND (p_property_id IS NULL OR e.property_id = p_property_id)
      AND COALESCE(e.status, '') NOT IN ('draft', 'cancelled', 'voided')
      AND e.deleted_at IS NULL
      AND (p_from IS NULL OR e.expense_date >= p_from)
      AND (p_to IS NULL OR e.expense_date <= p_to)
    GROUP BY e.property_id, e.currency
  ),
  expense_payables AS (
    SELECT e.property_id, e.currency::text AS currency,
      SUM(GREATEST(COALESCE(e.amount, 0) - COALESCE(epa.amount, 0), 0)) AS amount
    FROM public.expenses e
    LEFT JOIN expense_paid_asof epa
      ON epa.expense_id = e.id AND epa.currency = e.currency::text
    WHERE e.company_id = p_company_id AND e.property_id IS NOT NULL
      AND (p_property_id IS NULL OR e.property_id = p_property_id)
      AND e.expense_date <= v_as_of
      AND COALESCE(e.status, '') NOT IN ('draft', 'cancelled', 'voided')
      AND e.deleted_at IS NULL
    GROUP BY e.property_id, e.currency
  ),
  lease_cash AS (
    SELECT clc.property_id, cli.currency::text AS currency, SUM(t.amount) AS amount
    FROM public.company_lease_payment_transactions t
    JOIN public.company_lease_installments cli
      ON cli.id = t.installment_id AND cli.company_id = t.company_id
    JOIN public.company_lease_contracts clc
      ON clc.id = cli.contract_id AND clc.company_id = cli.company_id
    WHERE t.company_id = p_company_id
      AND (p_property_id IS NULL OR clc.property_id = p_property_id)
      AND (p_from IS NULL OR t.payment_date >= p_from)
      AND (p_to IS NULL OR t.payment_date <= p_to)
    GROUP BY clc.property_id, cli.currency
  ),
  lease_paid_asof AS (
    SELECT cli.id AS installment_id, cli.currency::text AS currency, SUM(t.amount) AS amount
    FROM public.company_lease_payment_transactions t
    JOIN public.company_lease_installments cli
      ON cli.id = t.installment_id AND cli.company_id = t.company_id
    WHERE t.company_id = p_company_id AND t.payment_date <= v_as_of
    GROUP BY cli.id, cli.currency
  ),
  lease_accrual AS (
    SELECT clc.property_id, cli.currency::text AS currency, SUM(cli.amount_due) AS amount
    FROM public.company_lease_installments cli
    JOIN public.company_lease_contracts clc
      ON clc.id = cli.contract_id AND clc.company_id = cli.company_id
    WHERE cli.company_id = p_company_id
      AND (p_property_id IS NULL OR clc.property_id = p_property_id)
      AND COALESCE(cli.status, '') NOT IN ('Cancelled', 'Canceled', 'Void', 'Voided')
      AND (p_from IS NULL OR cli.due_date >= p_from)
      AND (p_to IS NULL OR cli.due_date <= p_to)
    GROUP BY clc.property_id, cli.currency
  ),
  lease_payables AS (
    SELECT clc.property_id, cli.currency::text AS currency,
      SUM(GREATEST(COALESCE(cli.amount_due, 0) - COALESCE(lpa.amount, 0), 0)) AS amount
    FROM public.company_lease_installments cli
    JOIN public.company_lease_contracts clc
      ON clc.id = cli.contract_id AND clc.company_id = cli.company_id
    LEFT JOIN lease_paid_asof lpa
      ON lpa.installment_id = cli.id AND lpa.currency = cli.currency::text
    WHERE cli.company_id = p_company_id
      AND (p_property_id IS NULL OR clc.property_id = p_property_id)
      AND cli.due_date <= v_as_of
      AND COALESCE(cli.status, '') NOT IN ('Cancelled', 'Canceled', 'Void', 'Voided')
    GROUP BY clc.property_id, cli.currency
  ),
  activity_keys AS (
    SELECT property_id, currency FROM reservation_cash
    UNION SELECT property_id, currency FROM reservation_accrual
    UNION SELECT property_id, currency FROM reservation_receivables
    UNION SELECT property_id, currency FROM rental_cash
    UNION SELECT property_id, currency FROM rental_accrual
    UNION SELECT property_id, currency FROM rental_receivables
    UNION SELECT property_id, currency FROM expense_cash
    UNION SELECT property_id, currency FROM purchase_cash
    UNION SELECT property_id, currency FROM expense_accrual
    UNION SELECT property_id, currency FROM expense_payables
    UNION SELECT property_id, currency FROM lease_cash
    UNION SELECT property_id, currency FROM lease_accrual
    UNION SELECT property_id, currency FROM lease_payables
  ),
  keys AS (
    SELECT property_id, currency FROM activity_keys
    UNION ALL
    SELECT ap.id, NULL::text
    FROM company_properties ap
    WHERE ap.status = 'Active'
      AND NOT EXISTS (
      SELECT 1 FROM activity_keys ak WHERE ak.property_id = ap.id
    )
  ),
  totals AS (
    SELECT k.property_id, k.currency,
      COALESCE(rc.amount, 0) + COALESCE(rtc.amount, 0) AS cash_in,
      COALESCE(ec.amount, 0) + COALESCE(lc.amount, 0) + COALESCE(pc.amount, 0) AS cash_out,
      COALESCE(ra.amount, 0) + COALESCE(rta.amount, 0) AS accrual_in,
      COALESCE(ea.amount, 0) + COALESCE(la.amount, 0) AS accrual_out,
      COALESCE(rr.amount, 0) + COALESCE(rtr.amount, 0) AS receivables,
      COALESCE(ep.amount, 0) + COALESCE(lp.amount, 0) AS payables,
      COALESCE(ra.reservation_count, 0) AS reservation_count
    FROM keys k
    LEFT JOIN reservation_cash rc ON rc.property_id = k.property_id AND rc.currency = k.currency
    LEFT JOIN rental_cash rtc ON rtc.property_id = k.property_id AND rtc.currency = k.currency
    LEFT JOIN expense_cash ec ON ec.property_id = k.property_id AND ec.currency = k.currency
    LEFT JOIN purchase_cash pc ON pc.property_id = k.property_id AND pc.currency = k.currency
    LEFT JOIN lease_cash lc ON lc.property_id = k.property_id AND lc.currency = k.currency
    LEFT JOIN reservation_accrual ra ON ra.property_id = k.property_id AND ra.currency = k.currency
    LEFT JOIN rental_accrual rta ON rta.property_id = k.property_id AND rta.currency = k.currency
    LEFT JOIN expense_accrual ea ON ea.property_id = k.property_id AND ea.currency = k.currency
    LEFT JOIN lease_accrual la ON la.property_id = k.property_id AND la.currency = k.currency
    LEFT JOIN reservation_receivables rr ON rr.property_id = k.property_id AND rr.currency = k.currency
    LEFT JOIN rental_receivables rtr ON rtr.property_id = k.property_id AND rtr.currency = k.currency
    LEFT JOIN expense_payables ep ON ep.property_id = k.property_id AND ep.currency = k.currency
    LEFT JOIN lease_payables lp ON lp.property_id = k.property_id AND lp.currency = k.currency
  )
  SELECT pr.id, pr.property_name::text, pr.property_type::text, t.currency,
    CASE WHEN p_basis = 'cash' THEN COALESCE(t.cash_in, 0) ELSE COALESCE(t.accrual_in, 0) END,
    CASE WHEN p_basis = 'cash' THEN COALESCE(t.cash_out, 0) ELSE COALESCE(t.accrual_out, 0) END,
    CASE WHEN p_basis = 'cash' THEN COALESCE(t.cash_in, 0) - COALESCE(t.cash_out, 0)
         ELSE COALESCE(t.accrual_in, 0) - COALESCE(t.accrual_out, 0) END,
    COALESCE(t.cash_in, 0), COALESCE(t.cash_out, 0),
    COALESCE(t.cash_in, 0) - COALESCE(t.cash_out, 0),
    COALESCE(t.receivables, 0), COALESCE(t.payables, 0),
    COALESCE(t.reservation_count, 0)
  FROM company_properties pr
  LEFT JOIN totals t ON t.property_id = pr.id
  WHERE pr.status = 'Active' OR t.property_id IS NOT NULL
  ORDER BY pr.property_name, t.currency;
END;
$function$
