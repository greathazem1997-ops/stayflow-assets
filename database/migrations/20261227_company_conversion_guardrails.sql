
-- Additional guards for conversion eligibility and operational handover.

CREATE OR REPLACE FUNCTION public.sf_guard_company_account_conversion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_active_tasks integer:=0;
  v_open_maintenance_requests integer:=0;
  v_open_purchase_requests integer:=0;
  v_active_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_unit_count integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_wallet_balance numeric(14,2):=0;
BEGIN
  IF TG_OP='INSERT' AND NEW.conversion_type='individual_saas' THEN
    IF NEW.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=NEW.target_billing_account_id
        AND a.owner_user_id=NEW.recipient_user_id
        AND a.account_type='personal'
        AND a.company_id IS NULL
        AND a.status='active'
    ) THEN
      RAISE EXCEPTION 'The recipient must have an active personal billing account before Individual SaaS conversion.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=NEW.target_billing_account_id
        AND m.user_id<>NEW.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before conversion.';
    END IF;
""
  END IF;

  IF TG_OP='INSERT' THEN
    SELECT count(*)::integer INTO v_active_tasks
    FROM public.tasks t
    WHERE t.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(t.status)) NOT IN ('completed','cancelled');
    SELECT count(*)::integer INTO v_open_maintenance_requests
    FROM public.maintenance_requests m
    WHERE m.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(m.status)) NOT IN ('closed','cancelled','completed');
    SELECT count(*)::integer INTO v_open_purchase_requests
    FROM public.maintenance_purchase_requests r
    WHERE r.company_id=NEW.company_id
      AND r.status IN ('draft','pending_approval','approved','partially_received');
    IF v_active_tasks>0 OR v_open_maintenance_requests>0 OR v_open_purchase_requests>0 THEN
      RAISE EXCEPTION 'Resolve all open company tasks, maintenance requests, and maintenance purchase requests before conversion (tasks %, maintenance %, purchasing %).',
        v_active_tasks,v_open_maintenance_requests,v_open_purchase_requests;
    END IF;
  END IF;

  IF TG_OP='UPDATE' AND NEW.status='completed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Active Platform Admin access is required to finalize a company conversion.'
        USING ERRCODE='42501';
    END IF;

    IF NEW.source_billing_account_id IS NOT NULL THEN
      SELECT count(*)::integer INTO v_open_invoices
      FROM public.invoices
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status IN ('draft','issued','overdue');

      SELECT count(*)::integer INTO v_pending_payments
      FROM public.payments
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status IN ('pending','processing');

      SELECT count(*)::integer INTO v_pending_transfers
      FROM public.bank_transfer_submissions
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status='submitted';

      SELECT coalesce(sum(w.balance),0) INTO v_wallet_balance
      FROM public.wallets w
      WHERE w.billing_account_id=NEW.source_billing_account_id;

      IF EXISTS (
        SELECT 1 FROM public.subscriptions s
        WHERE s.billing_account_id=NEW.source_billing_account_id
          AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ) OR v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
        RAISE EXCEPTION 'Company billing changed after preparation. Resolve subscriptions, open invoices, pending payments, bank transfers, and wallet balance before finalization.';
      END IF;
    END IF;

    SELECT count(*)::integer INTO v_active_tasks
    FROM public.tasks t
    WHERE t.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(t.status)) NOT IN ('completed','cancelled');
    SELECT count(*)::integer INTO v_open_maintenance_requests
    FROM public.maintenance_requests m
    WHERE m.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(m.status)) NOT IN ('closed','cancelled','completed');
    SELECT count(*)::integer INTO v_open_purchase_requests
    FROM public.maintenance_purchase_requests r
    WHERE r.company_id=NEW.company_id
      AND r.status IN ('draft','pending_approval','approved','partially_received');
    IF v_active_tasks>0 OR v_open_maintenance_requests>0 OR v_open_purchase_requests>0 THEN
      RAISE EXCEPTION 'Company operations changed after preparation. Resolve all open tasks, maintenance requests, and maintenance purchase requests before finalization (tasks %, maintenance %, purchasing %).',
        v_active_tasks,v_open_maintenance_requests,v_open_purchase_requests;
    END IF;

    IF NEW.conversion_type='individual_saas' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.billing_accounts a
        WHERE a.id=NEW.target_billing_account_id
          AND a.owner_user_id=NEW.recipient_user_id
          AND a.account_type='personal'
          AND a.company_id IS NULL
          AND a.status='active'
      ) THEN
        RAISE EXCEPTION 'The recipient personal billing account is no longer active or correctly owned.';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.billing_account_members m
        WHERE m.billing_account_id=NEW.target_billing_account_id
          AND m.user_id<>NEW.recipient_user_id
      ) THEN
        RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalization.';
      END IF;
""
      SELECT count(*)::integer INTO v_active_properties
      FROM public.properties p
      WHERE p.company_id=NEW.company_id
        AND lower(pg_catalog.btrim(p.status))='active';

      SELECT count(*)::integer INTO v_active_personal_properties
      FROM public.properties p
      WHERE p.billing_account_id=NEW.target_billing_account_id
        AND p.company_id IS DISTINCT FROM NEW.company_id
        AND lower(pg_catalog.btrim(p.status))='active';

      SELECT s.unit_count INTO v_unit_count
      FROM public.subscriptions s
      JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
      WHERE s.billing_account_id=NEW.target_billing_account_id
        AND s.status IN ('active','grace_period')
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end + interval '7 days'>now()
      ORDER BY s.current_period_end DESC
      LIMIT 1;

      IF v_unit_count IS NULL OR v_unit_count<greatest(1,v_active_properties+v_active_personal_properties) THEN
        RAISE EXCEPTION 'The paid Individual SaaS capacity no longer covers the combined active property count.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS sf_guard_company_account_conversion_trg ON public.company_account_conversions;
CREATE TRIGGER sf_guard_company_account_conversion_trg
BEFORE INSERT OR UPDATE OF status ON public.company_account_conversions
FOR EACH ROW
EXECUTE FUNCTION public.sf_guard_company_account_conversion();

DROP TRIGGER IF EXISTS sf_company_conversion_after_finalize_trg ON public.company_account_conversions;
DROP FUNCTION IF EXISTS public.sf_company_conversion_after_finalize();

REVOKE ALL ON FUNCTION public.sf_guard_company_account_conversion() FROM PUBLIC,anon;
