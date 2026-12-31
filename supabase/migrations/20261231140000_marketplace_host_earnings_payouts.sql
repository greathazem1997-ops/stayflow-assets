
-- Paymob is retired. New marketplace payment ledger entries default to XPay
-- and the database rejects legacy provider writes.
ALTER TABLE public.booking_payments ALTER COLUMN provider SET DEFAULT 'xpay';
ALTER TABLE public.booking_payments DROP CONSTRAINT IF EXISTS booking_payments_provider_xpay_only;
ALTER TABLE public.booking_payments
  ADD CONSTRAINT booking_payments_provider_xpay_only CHECK (provider='xpay');

-- Marketplace host earnings and manual bank payout foundation.
-- Default Homes commission: 8%. Host earnings become payable 3 days after checkout.

ALTER TABLE public.host_payouts
  ADD COLUMN IF NOT EXISTS payout_destination jsonb,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.host_payouts DROP CONSTRAINT IF EXISTS host_payouts_payout_method_check;
ALTER TABLE public.host_payouts
  ADD CONSTRAINT host_payouts_payout_method_check CHECK (payout_method = 'manual_bank');

CREATE TABLE IF NOT EXISTS public.host_payout_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL REFERENCES public.host_payouts(id) ON DELETE RESTRICT,
  earning_id uuid NOT NULL REFERENCES public.host_earnings(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency_code text NOT NULL REFERENCES public.hv_supported_currencies(code),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payout_id, earning_id)
);
CREATE INDEX IF NOT EXISTS host_payout_items_earning_idx ON public.host_payout_items(earning_id);
CREATE UNIQUE INDEX IF NOT EXISTS host_payouts_bank_reference_unique_idx ON public.host_payouts(bank_reference) WHERE bank_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS host_payout_items_payout_idx ON public.host_payout_items(payout_id);

CREATE TABLE IF NOT EXISTS public.host_earning_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  earning_id uuid NOT NULL REFERENCES public.host_earnings(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS host_earning_audit_logs_earning_idx ON public.host_earning_audit_logs(earning_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.host_payout_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payout_id uuid NOT NULL REFERENCES public.host_payouts(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS host_payout_audit_logs_payout_idx ON public.host_payout_audit_logs(payout_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.hv_commission_rule_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  commission_rule_id uuid REFERENCES public.hv_commission_rules(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  channel text NOT NULL,
  plan_code text NOT NULL,
  old_rate numeric(6,5),
  new_rate numeric(6,5) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS hv_commission_rules_one_open_active_idx
ON public.hv_commission_rules(channel,plan_code)
WHERE is_active=true AND effective_to IS NULL;

INSERT INTO public.hv_commission_rules(channel,plan_code,rate,effective_from,effective_to,is_active)
SELECT 'homes','default',0.08,now(),NULL,true
WHERE NOT EXISTS (
  SELECT 1 FROM public.hv_commission_rules
  WHERE channel='homes' AND plan_code='default'
    AND is_active=true AND effective_from<=now()
    AND (effective_to IS NULL OR effective_to>now())
);

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('host-payout-proofs','Host Payout Proofs',false,10485760,
  ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT(id) DO UPDATE SET
  public=false,file_size_limit=10485760,
  allowed_mime_types=ARRAY['application/pdf','image/jpeg','image/png'];

ALTER TABLE public.host_payout_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.host_payout_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.host_earning_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hv_commission_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hv_commission_rule_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hv_host_earnings_platform_read ON public.host_earnings;
CREATE POLICY hv_host_earnings_platform_read ON public.host_earnings FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('payouts_view'));
DROP POLICY IF EXISTS hv_host_payouts_platform_read ON public.host_payouts;
CREATE POLICY hv_host_payouts_platform_read ON public.host_payouts FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('payouts_view'));
DROP POLICY IF EXISTS hv_host_payout_items_read ON public.host_payout_items;
CREATE POLICY hv_host_payout_items_read ON public.host_payout_items FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('payouts_view')
  OR EXISTS (SELECT 1 FROM public.host_payouts hp WHERE hp.id=host_payout_items.payout_id AND hp.host_user_id=(SELECT auth.uid()))
);
DROP POLICY IF EXISTS hv_host_earning_audit_read ON public.host_earning_audit_logs;
CREATE POLICY hv_host_earning_audit_read ON public.host_earning_audit_logs FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('payouts_view')
  OR EXISTS (SELECT 1 FROM public.host_earnings he WHERE he.id=host_earning_audit_logs.earning_id AND he.host_user_id=(SELECT auth.uid()))
);
DROP POLICY IF EXISTS hv_host_payout_audit_read ON public.host_payout_audit_logs;
CREATE POLICY hv_host_payout_audit_read ON public.host_payout_audit_logs FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('payouts_view')
  OR EXISTS (SELECT 1 FROM public.host_payouts hp WHERE hp.id=host_payout_audit_logs.payout_id AND hp.host_user_id=(SELECT auth.uid()))
);
DROP POLICY IF EXISTS hv_commission_rules_platform_read ON public.hv_commission_rules;
CREATE POLICY hv_commission_rules_platform_read ON public.hv_commission_rules FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('commissions_view') OR public.hv_has_platform_permission('commissions_manage'));
DROP POLICY IF EXISTS hv_commission_rule_audit_platform_read ON public.hv_commission_rule_audit_logs;
CREATE POLICY hv_commission_rule_audit_platform_read ON public.hv_commission_rule_audit_logs FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('commissions_view') OR public.hv_has_platform_permission('commissions_manage'));

DROP POLICY IF EXISTS host_payout_proofs_read ON storage.objects;
CREATE POLICY host_payout_proofs_read ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id='host-payout-proofs'
  AND EXISTS (
    SELECT 1 FROM public.host_payouts hp
    WHERE hp.id::text=(storage.foldername(objects.name))[1]
      AND (hp.host_user_id=(SELECT auth.uid()) OR public.hv_has_platform_permission('payouts_view'))
  )
);
DROP POLICY IF EXISTS host_payout_proofs_insert ON storage.objects;
CREATE POLICY host_payout_proofs_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='host-payout-proofs'
  AND EXISTS (
    SELECT 1 FROM public.host_payouts hp
    WHERE hp.id::text=(storage.foldername(objects.name))[1]
      AND hp.status='approved'
      AND (public.hv_has_platform_permission('execute_payouts') OR public.hv_has_platform_permission('payouts_execute'))
  )
);

CREATE OR REPLACE FUNCTION private.hv_reject_host_payout_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Host payout audit records are immutable.' USING ERRCODE='42501';
END;
$function$;
DROP TRIGGER IF EXISTS host_payout_audit_immutable ON public.host_payout_audit_logs;
CREATE TRIGGER host_payout_audit_immutable
BEFORE UPDATE OR DELETE ON public.host_payout_audit_logs
FOR EACH ROW EXECUTE FUNCTION private.hv_reject_host_payout_audit_mutation();
REVOKE ALL ON FUNCTION private.hv_reject_host_payout_audit_mutation() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.hv_reject_host_earning_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Host earning audit records are immutable.' USING ERRCODE='42501';
END;
$function$;
DROP TRIGGER IF EXISTS host_earning_audit_immutable ON public.host_earning_audit_logs;
CREATE TRIGGER host_earning_audit_immutable
BEFORE UPDATE OR DELETE ON public.host_earning_audit_logs
FOR EACH ROW EXECUTE FUNCTION private.hv_reject_host_earning_audit_mutation();
REVOKE ALL ON FUNCTION private.hv_reject_host_earning_audit_mutation() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.hv_reject_commission_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Commission rule audit records are immutable.' USING ERRCODE='42501';
END;
$function$;
DROP TRIGGER IF EXISTS commission_rule_audit_immutable ON public.hv_commission_rule_audit_logs;
CREATE TRIGGER commission_rule_audit_immutable
BEFORE UPDATE OR DELETE ON public.hv_commission_rule_audit_logs
FOR EACH ROW EXECUTE FUNCTION private.hv_reject_commission_audit_mutation();
REVOKE ALL ON FUNCTION private.hv_reject_commission_audit_mutation() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.hv_is_host_earning_payout_eligible(p_earning_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.host_earnings e
    JOIN public.booking_core b ON b.id=e.booking_id
    WHERE e.id=p_earning_id
      AND e.status='pending_payout'
      AND e.release_at IS NOT NULL AND e.release_at<=now()
      AND b.payment_status='paid'
      AND b.booking_status IN ('confirmed','checked_in','completed')
  );
$function$;
REVOKE ALL ON FUNCTION private.hv_is_host_earning_payout_eligible(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.hv_host_refresh_earnings()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_user_id uuid := (SELECT auth.uid()); v_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.marketplace_host_accounts h
    JOIN public.profiles p ON p.id=h.user_id AND p.is_active=true
    WHERE h.user_id=v_user_id AND h.status='active'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.companies c ON c.id=p.company_id AND c.is_active=true
    JOIN public.marketplace_company_host_accounts h ON h.company_id=p.company_id
    WHERE p.id=v_user_id AND p.is_active=true AND h.status='active'
  ) THEN
    RAISE EXCEPTION 'An approved Marketplace Host account is required.' USING ERRCODE='42501';
  END IF;

  UPDATE public.host_earnings e
  SET status=CASE
    WHEN b.booking_status IN ('cancelled','rejected','expired','no_show') OR b.payment_status IS DISTINCT FROM 'paid' THEN 'held'
    WHEN e.release_at IS NOT NULL AND e.release_at<=now()
      AND b.booking_status IN ('confirmed','checked_in','completed') THEN 'available'
    ELSE e.status
  END
  FROM public.booking_core b
  WHERE b.id=e.booking_id AND e.host_user_id=v_user_id
    AND e.status IN ('pending','available');
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN v_count;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_host_refresh_earnings() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_host_refresh_earnings() TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_host_payouts_workflow_ready()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles approver
    CROSS JOIN public.profiles executor
    WHERE approver.id<>executor.id
      AND approver.is_active=true AND executor.is_active=true
      AND private.hv_user_has_platform_permission(approver.id,'payouts_view')
      AND private.hv_user_has_platform_permission(approver.id,'payouts_approve')
      AND private.hv_user_has_platform_permission(executor.id,'payouts_view')
      AND private.hv_user_has_platform_permission(executor.id,'payouts_execute')
  );
$function$;
REVOKE ALL ON FUNCTION public.hv_host_payouts_workflow_ready() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_host_payouts_workflow_ready() TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_host_request_payout(
  p_currency_code text,
  p_payout_destination jsonb,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_amount numeric(14,2);
  v_payout_id uuid;
  v_bank_name text;
  v_account_holder text;
  v_account_number text;
  v_country text;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE='42501'; END IF;
  IF p_currency_code IS NULL OR NOT EXISTS (SELECT 1 FROM public.hv_supported_currencies c WHERE c.code=p_currency_code) THEN
    RAISE EXCEPTION 'Unsupported payout currency.' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.marketplace_host_accounts h JOIN public.profiles p ON p.id=h.user_id AND p.is_active=true WHERE h.user_id=v_user_id AND h.status='active')
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p JOIN public.companies c ON c.id=p.company_id AND c.is_active=true
       JOIN public.marketplace_company_host_accounts h ON h.company_id=p.company_id
       WHERE p.id=v_user_id AND p.is_active=true AND h.status='active'
     ) THEN
    RAISE EXCEPTION 'An approved Marketplace Host account is required.' USING ERRCODE='42501';
  END IF;

  v_bank_name:=btrim(coalesce(p_payout_destination->>'bank_name',''));
  v_account_holder:=btrim(coalesce(p_payout_destination->>'account_holder',''));
  v_account_number:=regexp_replace(coalesce(p_payout_destination->>'account_number_or_iban',''),'\s','','g');
  v_country:=btrim(coalesce(p_payout_destination->>'country',''));
  IF length(v_bank_name)<2 OR length(v_bank_name)>120
     OR length(v_account_holder)<2 OR length(v_account_holder)>120
     OR length(v_account_number)<8 OR length(v_account_number)>64
     OR length(v_country)<2 OR length(v_country)>64 THEN
    RAISE EXCEPTION 'Enter valid bank name, account holder, account number/IBAN and country.' USING ERRCODE='22023';
  END IF;

  IF NOT public.hv_host_payouts_workflow_ready() THEN
    RAISE EXCEPTION 'Host payout processing is not configured. Finance must assign separate approver and executor roles first.' USING ERRCODE='55000';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text||':'||p_currency_code));
  PERFORM public.hv_host_refresh_earnings();

  IF EXISTS (
    SELECT 1 FROM public.host_payouts hp
    WHERE hp.host_user_id=v_user_id AND hp.currency_code=p_currency_code
      AND hp.status IN ('pending_approval','approved')
  ) THEN
    RAISE EXCEPTION 'A payout request for this currency is already in progress.' USING ERRCODE='55000';
  END IF;

  PERFORM 1 FROM public.host_earnings e
  WHERE e.host_user_id=v_user_id AND e.currency_code=p_currency_code AND e.status='available' AND e.host_net_amount>0
  FOR UPDATE;
  SELECT round(coalesce(sum(e.host_net_amount),0),2) INTO v_amount
  FROM public.host_earnings e
  WHERE e.host_user_id=v_user_id AND e.currency_code=p_currency_code AND e.status='available' AND e.host_net_amount>0;
  IF v_amount<=0 THEN RAISE EXCEPTION 'No released earnings are available for payout.' USING ERRCODE='55000'; END IF;

  INSERT INTO public.host_payouts(
    host_user_id,currency_code,amount,payout_method,status,payout_destination,notes
  ) VALUES (
    v_user_id,p_currency_code,v_amount,'manual_bank','pending_approval',
    jsonb_build_object('bank_name',v_bank_name,'account_holder',v_account_holder,
      'account_number_or_iban',v_account_number,'country',v_country,
      'swift_code',nullif(btrim(coalesce(p_payout_destination->>'swift_code','')),'')),
    left(btrim(coalesce(p_notes,'')),500)
  ) RETURNING id INTO v_payout_id;

  INSERT INTO public.host_payout_items(payout_id,earning_id,amount,currency_code)
  SELECT v_payout_id,e.id,e.host_net_amount,e.currency_code
  FROM public.host_earnings e
  WHERE e.host_user_id=v_user_id AND e.currency_code=p_currency_code AND e.status='available' AND e.host_net_amount>0;

  UPDATE public.host_earnings e SET status='pending_payout'
  WHERE e.host_user_id=v_user_id AND e.currency_code=p_currency_code AND e.status='available' AND e.host_net_amount>0;

  INSERT INTO public.host_payout_audit_logs(payout_id,actor_user_id,event_type,details)
  VALUES(v_payout_id,v_user_id,'payout_requested',jsonb_build_object('amount',v_amount,'currency',p_currency_code));
  RETURN v_payout_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_host_request_payout(text,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_host_request_payout(text,jsonb,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_approve_host_payout(
  p_payout_id uuid,p_approve boolean,p_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_payout public.host_payouts%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR p_approve IS NULL OR NOT public.hv_has_platform_permission('payouts_view') OR NOT (
    public.hv_has_platform_permission('approve_payouts')
    OR public.hv_has_platform_permission('payouts_approve')
  ) THEN RAISE EXCEPTION 'Payout approval permission required.' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_payout FROM public.host_payouts WHERE id=p_payout_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found.' USING ERRCODE='P0002'; END IF;
  IF v_payout.status<>'pending_approval' THEN RAISE EXCEPTION 'Only pending payout requests can be reviewed.' USING ERRCODE='55000'; END IF;
  IF v_payout.host_user_id=v_actor THEN RAISE EXCEPTION 'You cannot approve your own payout.' USING ERRCODE='42501'; END IF;

  IF p_approve AND EXISTS (
    SELECT 1 FROM public.host_payout_items i
    WHERE i.payout_id=p_payout_id
      AND NOT private.hv_is_host_earning_payout_eligible(i.earning_id)
  ) THEN
    UPDATE public.host_payouts SET status='rejected',rejected_by=v_actor,rejected_at=now(),
      rejection_reason='Automatic rejection: one or more underlying bookings are no longer payout-eligible.',updated_at=now()
    WHERE id=p_payout_id;
    UPDATE public.host_earnings e
    SET status=CASE WHEN private.hv_is_host_earning_payout_eligible(e.id) THEN 'available' ELSE 'held' END
    FROM public.host_payout_items i
    WHERE i.payout_id=p_payout_id AND i.earning_id=e.id AND e.status='pending_payout';
    INSERT INTO public.host_payout_audit_logs(payout_id,actor_user_id,event_type,details)
    VALUES(p_payout_id,v_actor,'payout_rejected',jsonb_build_object('reason','Underlying booking eligibility changed before approval','automatic',true));
    RETURN;
  END IF;

  IF p_approve THEN
    UPDATE public.host_payouts SET status='approved',approved_by=v_actor,
      notes=coalesce(nullif(left(btrim(coalesce(p_notes,'')),500),''),notes),updated_at=now()
    WHERE id=p_payout_id;
    INSERT INTO public.host_payout_audit_logs(payout_id,actor_user_id,event_type,details)
    VALUES(p_payout_id,v_actor,'payout_approved',jsonb_build_object('notes',left(coalesce(p_notes,''),500)));
  ELSE
    UPDATE public.host_payouts SET status='rejected',rejected_by=v_actor,rejected_at=now(),
      rejection_reason=left(btrim(coalesce(p_notes,'Payout request rejected.')),500),updated_at=now()
    WHERE id=p_payout_id;
    UPDATE public.host_earnings e
    SET status=CASE WHEN private.hv_is_host_earning_payout_eligible(e.id) THEN 'available' ELSE 'held' END
    FROM public.host_payout_items i
    WHERE i.payout_id=p_payout_id AND i.earning_id=e.id AND e.status='pending_payout';
    INSERT INTO public.host_payout_audit_logs(payout_id,actor_user_id,event_type,details)
    VALUES(p_payout_id,v_actor,'payout_rejected',jsonb_build_object('reason',left(coalesce(p_notes,'Payout request rejected.'),500)));
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_approve_host_payout(uuid,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_approve_host_payout(uuid,boolean,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_execute_host_payout(
  p_payout_id uuid,p_bank_reference text,p_proof_file_path text,p_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_payout public.host_payouts%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('payouts_view') OR NOT (
    public.hv_has_platform_permission('execute_payouts')
    OR public.hv_has_platform_permission('payouts_execute')
  ) THEN RAISE EXCEPTION 'Payout execution permission required.' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_payout FROM public.host_payouts WHERE id=p_payout_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found.' USING ERRCODE='P0002'; END IF;
  IF v_payout.status<>'approved' THEN RAISE EXCEPTION 'Only approved payout requests can be executed.' USING ERRCODE='55000'; END IF;
  IF v_payout.host_user_id=v_actor OR v_payout.approved_by=v_actor THEN
    RAISE EXCEPTION 'Payout execution must be performed by a different staff member from the approver and host.' USING ERRCODE='42501';
  END IF;
  IF length(btrim(coalesce(p_bank_reference,'')))<4 OR length(btrim(coalesce(p_bank_reference,'')))>120 THEN
    RAISE EXCEPTION 'A valid bank transfer reference is required.' USING ERRCODE='22023';
  END IF;
  IF (SELECT round(coalesce(sum(i.amount),0),2) FROM public.host_payout_items i WHERE i.payout_id=p_payout_id)<>v_payout.amount THEN
    RAISE EXCEPTION 'Payout item total does not match payout amount.' USING ERRCODE='55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.host_payout_items i
    WHERE i.payout_id=p_payout_id
      AND NOT private.hv_is_host_earning_payout_eligible(i.earning_id)
  ) THEN
    UPDATE public.host_payouts SET status='failed',
      rejection_reason='Underlying booking eligibility changed after approval; manual review required.',updated_at=now()
    WHERE id=p_payout_id;
    UPDATE public.host_earnings e
    SET status=CASE WHEN private.hv_is_host_earning_payout_eligible(e.id) THEN 'available' ELSE 'held' END
    FROM public.host_payout_items i
    WHERE i.payout_id=p_payout_id AND i.earning_id=e.id AND e.status='pending_payout';
    INSERT INTO public.host_payout_audit_logs(payout_id,actor_user_id,event_type,details)
    VALUES(p_payout_id,v_actor,'payout_failed',jsonb_build_object('reason','Underlying booking eligibility changed after approval','automatic',true));
    RETURN;
  END IF;


  IF p_proof_file_path IS NULL OR split_part(p_proof_file_path,'/',1)<>p_payout_id::text OR
     NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='host-payout-proofs' AND o.name=p_proof_file_path) THEN
    RAISE EXCEPTION 'Upload a valid payout proof before marking the payout paid.' USING ERRCODE='22023';
  END IF;

  UPDATE public.host_payouts SET status='paid',bank_reference=btrim(p_bank_reference),
    proof_file_path=p_proof_file_path,executed_by=v_actor,executed_at=now(),
    notes=coalesce(nullif(left(btrim(coalesce(p_notes,'')),500),''),notes),updated_at=now()
  WHERE id=p_payout_id;
  UPDATE public.host_earnings e SET status='paid'
  FROM public.host_payout_items i
  WHERE i.payout_id=p_payout_id AND i.earning_id=e.id AND e.status='pending_payout';
  INSERT INTO public.host_payout_audit_logs(payout_id,actor_user_id,event_type,details)
  VALUES(p_payout_id,v_actor,'payout_paid',jsonb_build_object('bank_reference',btrim(p_bank_reference),'proof_file_path',p_proof_file_path));
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_execute_host_payout(uuid,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_execute_host_payout(uuid,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_list_host_payouts(p_status text DEFAULT NULL,p_limit integer DEFAULT 100)
RETURNS TABLE(
  payout_id uuid,host_user_id uuid,host_name text,host_email text,
  currency_code text,amount numeric,status text,payout_method text,
  payout_destination jsonb,bank_reference text,proof_file_path text,
  requested_at timestamptz,approved_by uuid,executed_by uuid,executed_at timestamptz,
  rejected_at timestamptz,rejection_reason text,notes text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.hv_has_platform_permission('payouts_view') THEN
    RAISE EXCEPTION 'Payout visibility permission required.' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT hp.id,hp.host_user_id,coalesce(nullif(p.full_name::text,''),u.email::text),u.email::text,
    hp.currency_code,hp.amount,hp.status,hp.payout_method,hp.payout_destination,
    hp.bank_reference,hp.proof_file_path,hp.requested_at,hp.approved_by,
    hp.executed_by,hp.executed_at,hp.rejected_at,hp.rejection_reason,hp.notes
  FROM public.host_payouts hp
  JOIN public.profiles p ON p.id=hp.host_user_id
  JOIN auth.users u ON u.id=hp.host_user_id
  WHERE p_status IS NULL OR hp.status=p_status
  ORDER BY hp.requested_at DESC
  LIMIT greatest(1,least(coalesce(p_limit,100),500));
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_list_host_payouts(text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_list_host_payouts(text,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_set_commission_rule(
  p_channel text,p_plan_code text,p_rate numeric
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_old public.hv_commission_rules%ROWTYPE; v_new_id uuid; v_effective_from timestamptz:=clock_timestamp();
BEGIN
  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('commissions_view') OR NOT public.hv_has_platform_permission('commissions_manage') THEN
    RAISE EXCEPTION 'Commission management permission required.' USING ERRCODE='42501';
  END IF;
  IF p_channel IS NULL OR p_channel NOT IN ('homes','direct','airbnb','booking_com') OR
     nullif(btrim(coalesce(p_plan_code,'')),'') IS NULL OR
     p_rate IS NULL OR p_rate<0 OR p_rate>0.5 THEN
    RAISE EXCEPTION 'Invalid commission rule. Rate must be between 0%% and 50%%.' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_channel||':'||btrim(p_plan_code)));
  SELECT * INTO v_old FROM public.hv_commission_rules
  WHERE channel=p_channel AND plan_code=btrim(p_plan_code)
    AND is_active=true AND effective_to IS NULL
  ORDER BY effective_from DESC LIMIT 1 FOR UPDATE;
  IF FOUND THEN
    UPDATE public.hv_commission_rules SET effective_to=v_effective_from,is_active=false WHERE id=v_old.id;
  END IF;
  INSERT INTO public.hv_commission_rules(channel,plan_code,rate,effective_from,effective_to,is_active)
  VALUES(p_channel,btrim(p_plan_code),p_rate,v_effective_from,NULL,true)
  RETURNING id INTO v_new_id;
  INSERT INTO public.hv_commission_rule_audit_logs(commission_rule_id,actor_user_id,channel,plan_code,old_rate,new_rate)
  VALUES(v_new_id,v_actor,p_channel,btrim(p_plan_code),v_old.rate,p_rate);
  RETURN v_new_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_set_commission_rule(text,text,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_set_commission_rule(text,text,numeric) TO authenticated;

-- Cancelled or refunded bookings cannot be paid out automatically.
CREATE OR REPLACE FUNCTION private.hv_hold_earnings_on_booking_cancel()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NEW.booking_status IN ('cancelled','rejected','expired','no_show') OR NEW.payment_status='refunded' THEN
    UPDATE public.host_earnings SET status='held'
    WHERE booking_id=NEW.id AND status IN ('pending','available');
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS hv_hold_earnings_on_booking_cancel ON public.booking_core;
CREATE TRIGGER hv_hold_earnings_on_booking_cancel
AFTER UPDATE OF booking_status,payment_status ON public.booking_core
FOR EACH ROW EXECUTE FUNCTION private.hv_hold_earnings_on_booking_cancel();
REVOKE ALL ON FUNCTION private.hv_hold_earnings_on_booking_cancel() FROM PUBLIC,anon,authenticated,service_role;

-- Create the immutable host-earnings snapshot when XPay confirms a Homes payment.
CREATE OR REPLACE FUNCTION public.hv_confirm_homes_booking_payment(
  p_booking_id uuid,p_provider text,p_provider_transaction_id text,p_amount numeric,
  p_currency_code text,p_idempotency_key text,p_verified_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_booking public.booking_core%ROWTYPE;
  v_existing public.booking_payments%ROWTYPE;
  v_payment_id uuid;
  v_booking_mode text;
  v_listing_company_id uuid;
  v_now timestamptz:=clock_timestamp();
  v_commission_rate numeric(6,5);
  v_accommodation_net numeric(14,2);
  v_commission_amount numeric(14,2);
BEGIN
  IF coalesce(auth.role(),'')<>'service_role' THEN
    RAISE EXCEPTION 'Trusted payment processor required' USING ERRCODE='42501';
  END IF;
  IF p_booking_id IS NULL OR p_provider<>'xpay' OR p_provider_transaction_id IS NULL OR
     length(trim(p_provider_transaction_id))=0 OR p_idempotency_key IS NULL OR
     length(trim(p_idempotency_key))<12 OR p_amount IS NULL OR p_amount<=0 OR p_currency_code IS NULL THEN
    RAISE EXCEPTION 'Invalid XPay payment confirmation details' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_booking FROM public.booking_core WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND OR v_booking.source<>'homes' THEN RAISE EXCEPTION 'Homes booking not found' USING ERRCODE='P0002'; END IF;
  SELECT l.booking_mode,l.company_id INTO v_booking_mode,v_listing_company_id
  FROM public.marketplace_listings l WHERE l.id=v_booking.listing_id;
  SELECT * INTO v_existing FROM public.booking_payments WHERE idempotency_key=p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    IF v_existing.booking_id<>p_booking_id OR v_existing.provider<>p_provider OR
       v_existing.provider_transaction_id IS DISTINCT FROM p_provider_transaction_id OR
       v_existing.amount<>p_amount OR v_existing.currency_code<>p_currency_code OR v_existing.status<>'succeeded' THEN
      RAISE EXCEPTION 'Payment idempotency key conflicts with existing payment' USING ERRCODE='23505';
    END IF;
    IF v_booking.booking_status='confirmed' AND v_booking.payment_status='paid' THEN RETURN v_booking.id; END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=v_booking.host_user_id AND p.is_active=true
      AND (
        (v_listing_company_id IS NULL AND EXISTS (
          SELECT 1 FROM public.marketplace_host_accounts h
          WHERE h.user_id=p.id AND h.status='active'
        ))
        OR
        (v_listing_company_id IS NOT NULL AND p.company_id=v_listing_company_id AND EXISTS (
          SELECT 1 FROM public.companies c
          JOIN public.marketplace_company_host_accounts h ON h.company_id=c.id
          WHERE c.id=v_listing_company_id AND c.is_active=true AND h.status='active'
        ))
      )
  ) THEN
    RAISE EXCEPTION 'Host account is not active; payment requires manual reconciliation.' USING ERRCODE='55000';
  END IF;
  IF NOT ((v_booking_mode='instant' AND v_booking.booking_status='pending')
       OR (v_booking_mode='request_to_book' AND v_booking.booking_status='accepted')) THEN
    RAISE EXCEPTION 'Booking is not approved for payment' USING ERRCODE='55000';
  END IF;
  IF v_booking.pending_expires_at IS NULL OR v_booking.pending_expires_at<=v_now THEN
    RAISE EXCEPTION 'Booking payment hold has expired' USING ERRCODE='57014';
  END IF;
  IF p_currency_code<>v_booking.booking_currency OR p_amount<>v_booking.total_amount THEN
    RAISE EXCEPTION 'Verified payment amount or currency does not match booking total' USING ERRCODE='22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.booking_core b
    WHERE b.id<>v_booking.id AND b.listing_id=v_booking.listing_id
      AND b.check_in<v_booking.check_out AND b.check_out>v_booking.check_in
      AND ((b.booking_status IN ('confirmed','checked_in') OR (b.booking_status='accepted' AND b.pending_expires_at>v_now))
        OR (v_booking_mode='instant' AND b.booking_status='pending' AND (b.pending_expires_at IS NULL OR b.pending_expires_at>v_now)))
  ) THEN RAISE EXCEPTION 'Dates are no longer available; payment requires manual reconciliation' USING ERRCODE='23P01'; END IF;
  IF v_booking.source_property_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.reservations r
    WHERE r.property_id=v_booking.source_property_id AND r.archived_at IS NULL
      AND r.reservation_status IN ('Confirmed','Checked In')
      AND r.check_in<v_booking.check_out AND r.check_out>v_booking.check_in
  ) THEN RAISE EXCEPTION 'Dates are no longer available on the Hostavation unit calendar; payment requires manual reconciliation' USING ERRCODE='23P01'; END IF;

  INSERT INTO public.booking_payments(
    booking_id,provider,provider_transaction_id,idempotency_key,amount,currency_code,status,provider_payload,succeeded_at
  ) VALUES (
    p_booking_id,p_provider,p_provider_transaction_id,p_idempotency_key,p_amount,p_currency_code,'succeeded',
    coalesce(p_verified_payload,'{}'::jsonb),v_now
  ) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO v_payment_id;
  IF v_payment_id IS NULL THEN RAISE EXCEPTION 'Payment event already processed or conflicts with an existing event' USING ERRCODE='23505'; END IF;

  UPDATE public.booking_core SET booking_status='confirmed',payment_status='paid',pending_expires_at=NULL,updated_at=v_now
  WHERE id=p_booking_id;
  INSERT INTO public.booking_status_history(booking_id,status_type,old_status,new_status,changed_by,reason)
  VALUES(p_booking_id,'booking',v_booking.booking_status,'confirmed',NULL,'Payment verified by XPay webhook');
  INSERT INTO public.booking_status_history(booking_id,status_type,old_status,new_status,changed_by,reason)
  VALUES(p_booking_id,'payment','unpaid','paid',NULL,'Payment verified by XPay webhook');

  SELECT r.rate INTO v_commission_rate FROM public.hv_commission_rules r
  WHERE r.channel='homes' AND r.plan_code='default' AND r.is_active=true
    AND r.effective_from<=v_now AND (r.effective_to IS NULL OR r.effective_to>v_now)
  ORDER BY r.effective_from DESC LIMIT 1;
  IF v_commission_rate IS NULL THEN RAISE EXCEPTION 'Active Homes commission rule is missing.' USING ERRCODE='55000'; END IF;
  v_accommodation_net:=round(coalesce(v_booking.accommodation_net,greatest(v_booking.accommodation_gross-v_booking.discount_amount,0)),2);
  v_commission_amount:=round(v_accommodation_net*v_commission_rate,2);
  INSERT INTO public.host_earnings(
    booking_id,host_user_id,currency_code,accommodation_net,commission_rate,commission_amount,
    host_net_amount,release_at,status
  ) VALUES (
    v_booking.id,v_booking.host_user_id,v_booking.booking_currency,v_accommodation_net,
    v_commission_rate,v_commission_amount,greatest(v_accommodation_net-v_commission_amount,0),
    (v_booking.check_out::timestamp+interval '3 days') AT TIME ZONE 'UTC','pending'
  ) ON CONFLICT (booking_id) DO NOTHING;

  RETURN p_booking_id;
END;
$function$;

COMMENT ON TABLE public.host_payout_items IS 'Immutable allocation of host earnings into manual bank payout requests.';
COMMENT ON TABLE public.host_payout_audit_logs IS 'Append-only audit history for host payout requests, approvals, rejections and execution.';
COMMENT ON TABLE public.hv_commission_rule_audit_logs IS 'Append-only audit history for marketplace commission rule changes.';


CREATE OR REPLACE FUNCTION public.hv_platform_fail_host_payout(p_payout_id uuid,p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_payout public.host_payouts%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('payouts_view') OR NOT (
    public.hv_has_platform_permission('execute_payouts')
    OR public.hv_has_platform_permission('payouts_execute')
  ) THEN RAISE EXCEPTION 'Payout execution permission required.' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_payout FROM public.host_payouts WHERE id=p_payout_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found.' USING ERRCODE='P0002'; END IF;
  IF v_payout.status<>'approved' THEN RAISE EXCEPTION 'Only approved payouts can be marked failed.' USING ERRCODE='55000'; END IF;
  IF v_payout.host_user_id=v_actor OR v_payout.approved_by=v_actor THEN
    RAISE EXCEPTION 'Payout failure must be recorded by a different staff member from the approver and host.' USING ERRCODE='42501';
  END IF;
  IF length(btrim(coalesce(p_reason,'')))<4 THEN RAISE EXCEPTION 'A failure reason is required.' USING ERRCODE='22023'; END IF;
  UPDATE public.host_payouts SET status='failed',rejection_reason=left(btrim(p_reason),500),updated_at=now()
  WHERE id=p_payout_id;
  UPDATE public.host_earnings e
  SET status=CASE WHEN private.hv_is_host_earning_payout_eligible(e.id) THEN 'available' ELSE 'held' END
  FROM public.host_payout_items i
  WHERE i.payout_id=p_payout_id AND i.earning_id=e.id AND e.status='pending_payout';
  INSERT INTO public.host_payout_audit_logs(payout_id,actor_user_id,event_type,details)
  VALUES(p_payout_id,v_actor,'payout_failed',jsonb_build_object('reason',left(btrim(p_reason),500)));
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_fail_host_payout(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_fail_host_payout(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION private.hv_reject_host_payout_item_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Host payout item allocations are immutable.' USING ERRCODE='42501';
END;
$function$;
DROP TRIGGER IF EXISTS host_payout_items_immutable ON public.host_payout_items;
CREATE TRIGGER host_payout_items_immutable
BEFORE UPDATE OR DELETE ON public.host_payout_items
FOR EACH ROW EXECUTE FUNCTION private.hv_reject_host_payout_item_mutation();
REVOKE ALL ON FUNCTION private.hv_reject_host_payout_item_mutation() FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION public.hv_platform_hold_host_earning(p_earning_id uuid,p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_earning public.host_earnings%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('payouts_view') OR NOT (
    public.hv_has_platform_permission('approve_payouts') OR public.hv_has_platform_permission('payouts_approve')
  ) THEN RAISE EXCEPTION 'Payout approval permission required.' USING ERRCODE='42501'; END IF;
  IF length(btrim(coalesce(p_reason,'')))<4 THEN RAISE EXCEPTION 'A hold reason is required.' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_earning FROM public.host_earnings WHERE id=p_earning_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Host earning not found.' USING ERRCODE='P0002'; END IF;
  IF v_earning.status NOT IN ('pending','available') THEN RAISE EXCEPTION 'Only pending or available earnings can be held.' USING ERRCODE='55000'; END IF;
  UPDATE public.host_earnings SET status='held' WHERE id=p_earning_id;
  PERFORM pg_catalog.set_config('hostavation.earning_status_reason','',true);
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_hold_host_earning(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_hold_host_earning(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_release_host_earning(p_earning_id uuid,p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_actor uuid := (SELECT auth.uid()); v_earning public.host_earnings%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('payouts_view') OR NOT (
    public.hv_has_platform_permission('approve_payouts') OR public.hv_has_platform_permission('payouts_approve')
  ) THEN RAISE EXCEPTION 'Payout approval permission required.' USING ERRCODE='42501'; END IF;
  IF length(btrim(coalesce(p_reason,'')))<4 THEN RAISE EXCEPTION 'A release reason is required.' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_earning FROM public.host_earnings WHERE id=p_earning_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Host earning not found.' USING ERRCODE='P0002'; END IF;
  IF v_earning.status<>'held' OR v_earning.release_at IS NULL OR v_earning.release_at>now() THEN
    RAISE EXCEPTION 'Only held earnings past their release date can be released.' USING ERRCODE='55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.booking_core b WHERE b.id=v_earning.booking_id
    AND (b.booking_status NOT IN ('confirmed','checked_in','completed') OR b.payment_status IS DISTINCT FROM 'paid')) THEN
    RAISE EXCEPTION 'Cancelled or refunded booking earnings cannot be released.' USING ERRCODE='55000';
  END IF;
  UPDATE public.host_earnings SET status='available' WHERE id=p_earning_id;
  PERFORM pg_catalog.set_config('hostavation.earning_status_reason','',true);
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_release_host_earning(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_release_host_earning(uuid,text) TO authenticated;


CREATE OR REPLACE FUNCTION private.hv_audit_host_earning_status_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.host_earning_audit_logs(earning_id,actor_user_id,event_type,details)
    VALUES(NEW.id,(SELECT auth.uid()),'earning_status_changed',
      jsonb_build_object('old_status',OLD.status,'new_status',NEW.status));
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS host_earning_status_audit ON public.host_earnings;
CREATE TRIGGER host_earning_status_audit
AFTER UPDATE OF status ON public.host_earnings
FOR EACH ROW EXECUTE FUNCTION private.hv_audit_host_earning_status_change();
REVOKE ALL ON FUNCTION private.hv_audit_host_earning_status_change() FROM PUBLIC,anon,authenticated,service_role;


DROP POLICY IF EXISTS host_payout_proofs_delete ON storage.objects;
CREATE POLICY host_payout_proofs_delete ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id='host-payout-proofs'
  AND EXISTS (
    SELECT 1 FROM public.host_payouts hp
    WHERE hp.id::text=(storage.foldername(objects.name))[1]
      AND hp.status='approved'
      AND (public.hv_has_platform_permission('execute_payouts') OR public.hv_has_platform_permission('payouts_execute'))
  )
);
