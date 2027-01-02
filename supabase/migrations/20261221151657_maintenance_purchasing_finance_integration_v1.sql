-- Applied to Supabase Production on 2026-12-21.
-- Source migration retained here for repository history.
CREATE OR REPLACE FUNCTION public.sf_financial_kpi_summary(p_company_id uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_basis text DEFAULT 'cash'::text)
 RETURNS TABLE(currency text, total_revenue numeric, total_expenses numeric, net_profit numeric, cash_inflow numeric, cash_outflow numeric, net_cash_flow numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
  v_role text;
  v_is_super_admin boolean;
  v_is_platform_admin boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF p_company_id IS NULL THEN RAISE EXCEPTION 'Company is required.'; END IF;
  IF p_basis IS NULL OR p_basis NOT IN ('cash','accrual') THEN RAISE EXCEPTION 'Invalid accounting basis.'; END IF;
  IF p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>p_to THEN RAISE EXCEPTION 'Invalid date range.'; END IF;
  SELECT p.company_id,p.role,p.is_super_admin,p.is_platform_admin
    INTO v_company_id,v_role,v_is_super_admin,v_is_platform_admin
    FROM public.profiles p JOIN public.companies c ON c.id=p.company_id
   WHERE p.id=auth.uid() AND p.is_active=true AND c.is_active=true;
  IF v_company_id IS NULL OR v_company_id IS DISTINCT FROM p_company_id
     OR COALESCE(v_is_platform_admin,false)=true
     OR NOT (COALESCE(v_role IN ('owner','admin'),false) OR COALESCE(v_is_super_admin,false)) THEN
    RAISE EXCEPTION 'Insufficient permissions.';
  END IF;

  RETURN QUERY WITH
  reservation_cash AS (
    SELECT t.currency::text currency,
      SUM(CASE WHEN t.transaction_type IN ('Payment','Legacy Import') THEN t.amount
               WHEN t.transaction_type='Refund' THEN -t.amount ELSE 0 END) amount
    FROM public.reservation_payment_transactions t
    LEFT JOIN public.reservations r ON r.id=t.reservation_id AND r.company_id=t.company_id
    CROSS JOIN LATERAL (SELECT CASE
      WHEN t.transaction_type='Legacy Import' AND t.transaction_date IS NULL
       AND (t.notes ILIKE '%Historical collection date unknown%' OR t.notes ILIKE '%Imported from reservations.paid_amount%')
      THEN CASE WHEN t.company_id='d9e3db41-42e9-4c5f-bc73-5ed24ea4ad74'::uuid
                THEN (r.created_at AT TIME ZONE 'Africa/Cairo')::date ELSE r.created_at::date END
      ELSE t.transaction_date END effective_transaction_date) d
    WHERE t.company_id=p_company_id AND d.effective_transaction_date IS NOT NULL
      AND (p_from IS NULL OR d.effective_transaction_date>=p_from)
      AND (p_to IS NULL OR d.effective_transaction_date<p_to+1)
    GROUP BY t.currency
  ),
  rental_cash AS (
    SELECT rp.currency::text currency,SUM(t.amount) amount
    FROM public.rent_payment_transactions t JOIN public.rent_payments rp
      ON rp.id=t.rent_payment_id AND rp.company_id=t.company_id
    WHERE t.company_id=p_company_id AND (p_from IS NULL OR t.payment_date>=p_from)
      AND (p_to IS NULL OR t.payment_date<p_to+1)
    GROUP BY rp.currency
  ),
  ledger_cash AS (
    SELECT le.currency::text currency,
      SUM(CASE WHEN le.entry_type='payment' THEN le.amount
        WHEN le.entry_type='refund' THEN -le.amount
        WHEN le.entry_type='reversal' THEN CASE WHEN original.entry_type='payment' THEN -le.amount
          WHEN original.entry_type='refund' THEN le.amount ELSE 0 END ELSE 0 END) amount
    FROM public.expense_ledger_entries le
    LEFT JOIN public.expense_ledger_entries original
      ON original.id=le.reverses_entry_id AND original.company_id=le.company_id
    WHERE le.company_id=p_company_id AND (p_from IS NULL OR le.entry_date>=p_from)
      AND (p_to IS NULL OR le.entry_date<p_to+1)
    GROUP BY le.currency
  ),
  purchase_cash AS (
    SELECT pr.currency::text currency,SUM(pay.amount) amount
    FROM public.maintenance_purchase_payments pay
    JOIN public.maintenance_purchase_payment_requests ppr ON ppr.id=pay.payment_request_id
    JOIN public.maintenance_purchase_requests pr ON pr.id=ppr.purchase_request_id
    WHERE pr.company_id=p_company_id AND (p_from IS NULL OR pay.paid_at::date>=p_from)
      AND (p_to IS NULL OR pay.paid_at::date<p_to+1)
    GROUP BY pr.currency
  ),
  reservation_accrual AS (
    SELECT r.currency::text currency,SUM(r.total_amount) amount FROM public.reservations r
    WHERE r.company_id=p_company_id AND r.reservation_status NOT IN ('Cancelled','No Show')
      AND (p_from IS NULL OR r.check_in>=p_from) AND (p_to IS NULL OR r.check_in<p_to+1)
    GROUP BY r.currency
  ),
  rental_accrual AS (
    SELECT rp.currency::text currency,SUM(rp.amount_due) amount FROM public.rent_payments rp
    WHERE rp.company_id=p_company_id AND rp.payment_status<>'Cancelled'
      AND (p_from IS NULL OR rp.due_date>=p_from) AND (p_to IS NULL OR rp.due_date<p_to+1)
    GROUP BY rp.currency
  ),
  expense_accrual AS (
    SELECT e.currency::text currency,SUM(e.amount) amount FROM public.expenses e
    WHERE e.company_id=p_company_id AND e.status NOT IN ('draft','cancelled','voided')
      AND e.deleted_at IS NULL AND (p_from IS NULL OR e.expense_date>=p_from)
      AND (p_to IS NULL OR e.expense_date<p_to+1)
    GROUP BY e.currency
  ),
  currencies AS (
    SELECT reservation_cash.currency FROM reservation_cash
    UNION SELECT rental_cash.currency FROM rental_cash
    UNION SELECT ledger_cash.currency FROM ledger_cash
    UNION SELECT purchase_cash.currency FROM purchase_cash
    UNION SELECT reservation_accrual.currency FROM reservation_accrual
    UNION SELECT rental_accrual.currency FROM rental_accrual
    UNION SELECT expense_accrual.currency FROM expense_accrual
  ),
  totals AS (
    SELECT c.currency,COALESCE(rc.amount,0)+COALESCE(rtc.amount,0) cash_in,
      COALESCE(lc.amount,0)+COALESCE(pc.amount,0) cash_out,
      COALESCE(ra.amount,0)+COALESCE(rta.amount,0) accrual_in,COALESCE(ea.amount,0) accrual_out
    FROM currencies c
    LEFT JOIN reservation_cash rc ON rc.currency=c.currency
    LEFT JOIN rental_cash rtc ON rtc.currency=c.currency
    LEFT JOIN ledger_cash lc ON lc.currency=c.currency
    LEFT JOIN purchase_cash pc ON pc.currency=c.currency
    LEFT JOIN reservation_accrual ra ON ra.currency=c.currency
    LEFT JOIN rental_accrual rta ON rta.currency=c.currency
    LEFT JOIN expense_accrual ea ON ea.currency=c.currency
  )
  SELECT t.currency,CASE WHEN p_basis='cash' THEN t.cash_in ELSE t.accrual_in END,
    CASE WHEN p_basis='cash' THEN t.cash_out ELSE t.accrual_out END,
    CASE WHEN p_basis='cash' THEN t.cash_in-t.cash_out ELSE t.accrual_in-t.accrual_out END,
    t.cash_in,t.cash_out,t.cash_in-t.cash_out FROM totals t ORDER BY t.currency;
END;
$function$


CREATE OR REPLACE FUNCTION public.sf_maintenance_close_request(p_request_id uuid, p_actual_cost numeric, p_closure_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
  v_request public.maintenance_requests%rowtype;
  v_category_id uuid;
  v_expense_id uuid;
  v_existing_amount numeric(20,4);
  v_paid numeric(20,4);
  v_material_cost numeric(20,4);
  v_title text;
  v_description text;
BEGIN
  v_company_id := public.sf_exp_current_company_id();
  PERFORM public.sf_exp_authorize(v_company_id);
  IF p_request_id IS NULL OR p_actual_cost IS NULL OR p_actual_cost <= 0 THEN
    RAISE EXCEPTION 'A valid request and positive actual cost are required.';
  END IF;
  SELECT * INTO v_request FROM public.maintenance_requests mr
   WHERE mr.id=p_request_id AND mr.company_id=v_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Maintenance request not found.'; END IF;
  IF v_request.status NOT IN ('completed','closed') THEN
    RAISE EXCEPTION 'Only completed maintenance requests can be closed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.maintenance_purchase_requests pr
     WHERE pr.maintenance_request_id=v_request.id AND pr.company_id=v_company_id
       AND pr.currency<>v_request.currency AND pr.status NOT IN ('draft','rejected','cancelled')
  ) THEN
    RAISE EXCEPTION 'Linked purchase currency must match the maintenance request currency.';
  END IF;

  SELECT COALESCE(SUM(rc.quantity_received*i.unit_price),0)::numeric(20,4)
    INTO v_material_cost
    FROM public.maintenance_purchase_requests pr
    JOIN public.maintenance_purchase_items i ON i.purchase_request_id=pr.id
    JOIN public.maintenance_purchase_receipts rc ON rc.purchase_item_id=i.id
   WHERE pr.maintenance_request_id=v_request.id AND pr.company_id=v_company_id
     AND pr.status NOT IN ('draft','rejected','cancelled')
     AND rc.condition<>'wrong_item';

  IF p_actual_cost<v_material_cost THEN
    RAISE EXCEPTION 'Actual maintenance cost (%) cannot be lower than received purchase materials (%). Enter total cost including materials and labor/direct costs.',p_actual_cost,v_material_cost;
  END IF;

  SELECT ec.id INTO v_category_id FROM public.expense_categories ec
   WHERE ec.company_id=v_company_id AND ec.slug='maintenance' AND ec.is_active=true LIMIT 1;
  IF v_category_id IS NULL THEN
    RAISE EXCEPTION 'Maintenance expense category is not configured for this company.';
  END IF;

  v_title:=left('Maintenance: '||v_request.title,160);
  v_description:=concat_ws(E'\n',nullif(btrim(v_request.description),''),nullif(btrim(p_closure_notes),''),
    'Maintenance request ID: '||v_request.id::text,
    'Received purchase materials: '||v_material_cost::text||' '||v_request.currency,
    'Total actual cost includes materials and any labor/direct costs.');

  SELECT e.id,e.amount INTO v_expense_id,v_existing_amount FROM public.expenses e
   WHERE e.company_id=v_company_id AND e.maintenance_request_id=v_request.id AND e.deleted_at IS NULL FOR UPDATE;

  IF v_expense_id IS NULL THEN
    IF v_request.status='closed' THEN
      RAISE EXCEPTION 'Closed maintenance request has no linked expense; manual review required.';
    END IF;
    v_expense_id:=public.sf_exp_create_expense(v_category_id,v_title,current_date,p_actual_cost,v_request.currency,v_request.property_id,NULL,v_description);
    UPDATE public.expenses SET maintenance_request_id=v_request.id,updated_at=now()
     WHERE id=v_expense_id AND company_id=v_company_id;
    INSERT INTO public.maintenance_request_activity(company_id,maintenance_request_id,actor_id,activity_type,details)
    VALUES(v_company_id,v_request.id,auth.uid(),'expense_created',
      jsonb_build_object('expense_id',v_expense_id,'amount',p_actual_cost,'materials_cost',v_material_cost,'currency',v_request.currency));
  ELSIF v_existing_amount IS DISTINCT FROM p_actual_cost THEN
    SELECT COALESCE(SUM(CASE
      WHEN le.entry_type='payment' THEN le.amount
      WHEN le.entry_type='refund' THEN -le.amount
      WHEN le.entry_type='adjustment' AND le.adjustment_direction='debit' THEN le.amount
      WHEN le.entry_type='adjustment' AND le.adjustment_direction='credit' THEN -le.amount
      WHEN le.entry_type='reversal' THEN CASE
        WHEN original.entry_type='payment' THEN -le.amount
        WHEN original.entry_type='refund' THEN le.amount
        WHEN original.entry_type='adjustment' AND original.adjustment_direction='debit' THEN -le.amount
        WHEN original.entry_type='adjustment' AND original.adjustment_direction='credit' THEN le.amount ELSE 0 END
      ELSE 0 END),0)
      INTO v_paid FROM public.expense_ledger_entries le
      LEFT JOIN public.expense_ledger_entries original ON original.id=le.reverses_entry_id AND original.company_id=le.company_id
     WHERE le.expense_id=v_expense_id AND le.company_id=v_company_id;
    IF p_actual_cost<v_paid THEN
      RAISE EXCEPTION 'New maintenance cost cannot be lower than the amount already paid. Record a permitted refund or reversal first.';
    END IF;
    UPDATE public.expenses SET amount=p_actual_cost,title=v_title,description=v_description,updated_at=now()
     WHERE id=v_expense_id AND company_id=v_company_id;
    PERFORM public.sf_exp_refresh_status(v_expense_id,v_company_id);
    INSERT INTO public.maintenance_request_activity(company_id,maintenance_request_id,actor_id,activity_type,details)
    VALUES(v_company_id,v_request.id,auth.uid(),'expense_amount_adjusted',
      jsonb_build_object('expense_id',v_expense_id,'old_amount',v_existing_amount,'new_amount',p_actual_cost,'materials_cost',v_material_cost,'paid_amount',v_paid));
  END IF;

  UPDATE public.maintenance_requests SET status='closed',actual_cost=p_actual_cost,
    closure_notes=NULLIF(btrim(p_closure_notes),''),closed_at=COALESCE(closed_at,now()),updated_at=now()
   WHERE id=v_request.id AND company_id=v_company_id;
  INSERT INTO public.maintenance_request_activity(company_id,maintenance_request_id,actor_id,activity_type,details)
  VALUES(v_company_id,v_request.id,auth.uid(),'request_closed',
    jsonb_build_object('expense_id',v_expense_id,'actual_cost',p_actual_cost,'materials_cost',v_material_cost,
      'other_costs',p_actual_cost-v_material_cost,'currency',v_request.currency));
  RETURN v_expense_id;
END;
$function$


REVOKE ALL ON FUNCTION public.sf_financial_kpi_summary(uuid,date,date,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sf_financial_kpi_summary(uuid,date,date,text) TO authenticated;
