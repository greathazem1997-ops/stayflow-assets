-- ROLLBACK: original definition of public.sf_fin_dashboard_summary(uuid)
-- Captured from Production (lgqqdtbctaabhvokztmh) before the deposits_held fix.
-- Run this to restore the pre-fix behaviour.

CREATE OR REPLACE FUNCTION public.sf_fin_dashboard_summary(p_company_id uuid)
 RETURNS TABLE(metric text, currency text, total numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_role text;
  v_super boolean;
BEGIN
  -- Permission check: owner / admin / super admin only
  SELECT p.role, COALESCE(p.is_super_admin, false)
    INTO v_role, v_super
    FROM profiles p
   WHERE p.id = auth.uid();

  IF v_role IS NULL OR (v_role NOT IN ('owner','admin') AND NOT v_super) THEN
    RAISE EXCEPTION 'Insufficient permissions to access financial data.';
  END IF;

  -- Reservations collected (paid_amount) - snapshot
  RETURN QUERY
  SELECT 'reservations_paid'::text, r.currency, COALESCE(SUM(r.paid_amount), 0)
    FROM reservations r
   WHERE r.company_id = p_company_id
     AND r.reservation_status NOT IN ('Cancelled','No Show')
   GROUP BY r.currency;

  -- Reservations unpaid balance (total - paid) - snapshot
  RETURN QUERY
  SELECT 'reservations_unpaid'::text, r.currency,
         COALESCE(SUM(GREATEST(r.total_amount - r.paid_amount, 0)), 0)
    FROM reservations r
   WHERE r.company_id = p_company_id
     AND r.reservation_status NOT IN ('Cancelled','No Show')
   GROUP BY r.currency;

  -- LTR collected (from transactions) - period-based
  RETURN QUERY
  SELECT 'ltr_collected'::text, rp.currency, COALESCE(SUM(tx.amount), 0)
    FROM rent_payment_transactions tx
    JOIN rent_payments rp ON rp.id = tx.rent_payment_id
   WHERE rp.company_id = p_company_id
   GROUP BY rp.currency;

  -- LTR open balance (amount_due - amount_paid) - snapshot
  RETURN QUERY
  SELECT 'ltr_open'::text, rp.currency,
         COALESCE(SUM(GREATEST(rp.amount_due - rp.amount_paid, 0)), 0)
    FROM rent_payments rp
   WHERE rp.company_id = p_company_id
     AND rp.payment_status NOT IN ('Paid','Cancelled')
   GROUP BY rp.currency;

  -- Security deposits held - snapshot
  RETURN QUERY
  SELECT 'deposits_held'::text, d.currency, COALESCE(SUM(d.deposit_amount), 0)
    FROM reservation_security_deposits d
   WHERE d.company_id = p_company_id
     AND d.status IN ('collected','held')
   GROUP BY d.currency;
END;
$function$;
