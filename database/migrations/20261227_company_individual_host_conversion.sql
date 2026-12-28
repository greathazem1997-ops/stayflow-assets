
-- Hostavation: company to Individual Host conversion foundation.
-- Historical company_id values are retained; company membership and billing ownership are separated.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS company_saas_access boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS profiles_company_saas_access_idx ON public.profiles(company_id,company_saas_access);

CREATE TABLE public.company_account_conversions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  conversion_type text NOT NULL CHECK (conversion_type IN ('individual_saas','marketplace_host')),
  status text NOT NULL CHECK (status IN ('awaiting_subscription','ready_to_finalize','completed','cancelled')),
  source_billing_account_id uuid REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
  target_billing_account_id uuid REFERENCES public.billing_accounts(id) ON DELETE RESTRICT,
  target_billing_account_created boolean NOT NULL DEFAULT false,
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  finalized_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX company_account_conversions_one_per_company_idx
  ON public.company_account_conversions(company_id)
  WHERE status <> 'cancelled';
CREATE UNIQUE INDEX company_account_conversions_target_account_idx
  ON public.company_account_conversions(target_billing_account_id)
  WHERE target_billing_account_id IS NOT NULL AND status <> 'cancelled';
CREATE INDEX company_account_conversions_recipient_status_idx
  ON public.company_account_conversions(recipient_user_id,status);

CREATE TABLE public.company_account_conversion_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversion_id uuid NOT NULL REFERENCES public.company_account_conversions(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  performed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.company_account_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_account_conversion_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY company_account_conversions_platform_read
  ON public.company_account_conversions
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());
CREATE POLICY company_account_conversion_events_platform_read
  ON public.company_account_conversion_events
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

GRANT SELECT ON public.company_account_conversions TO authenticated;
GRANT SELECT ON public.company_account_conversion_events TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.company_account_conversions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.company_account_conversion_events FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.sf_guard_company_conversion_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_recipient uuid;
  v_conversion_type text;
BEGIN
  IF NEW.company_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT c.recipient_user_id,c.conversion_type
  INTO v_recipient,v_conversion_type
  FROM public.company_account_conversions c
  WHERE c.company_id=NEW.company_id
    AND c.status='completed'
  LIMIT 1;

  IF v_recipient IS NOT NULL
     AND NEW.id IS DISTINCT FROM v_recipient
     AND coalesce(NEW.is_platform_admin,false)=false
     AND coalesce(NEW.company_saas_access,true)=true THEN
    RAISE EXCEPTION 'This company SaaS account has been converted. Additional company SaaS access is not allowed.'
      USING ERRCODE='42501';
  END IF;

  IF v_recipient IS NOT NULL AND NEW.id=v_recipient THEN
    NEW.company_saas_access := false;
  ELSIF v_recipient IS NOT NULL AND coalesce(NEW.is_platform_admin,false)=false THEN
    NEW.company_saas_access := false;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS sf_guard_company_conversion_membership_trg ON public.profiles;
CREATE TRIGGER sf_guard_company_conversion_membership_trg
BEFORE INSERT OR UPDATE OF company_id,company_saas_access ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.sf_guard_company_conversion_membership();

CREATE OR REPLACE FUNCTION public.sf_company_saas_access_enabled(
  p_company_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=p_user_id AND p.company_id=p_company_id AND p.is_active=true
      AND (p.company_saas_access=true OR p.is_platform_admin=true)
  );
$function$;

CREATE OR REPLACE FUNCTION public.current_user_company_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p.company_id
  FROM public.profiles p
  JOIN public.companies c ON c.id=p.company_id
  WHERE p.id=(SELECT auth.uid())
    AND p.is_active=true
    AND c.is_active=true
    AND (p.company_saas_access=true OR p.is_platform_admin=true)
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_company_users()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=(SELECT auth.uid())
      AND p.is_active=true
      AND p.company_saas_access=true
      AND p.role IN ('owner','admin')
      AND p.company_id IS NOT NULL
  );
$function$;

CREATE OR REPLACE FUNCTION public.sf_has_company_permission(
  p_company_id uuid,p_user_id uuid,p_module text,p_action text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=p_user_id AND p.company_id=p_company_id AND p.is_active=true
      AND p.company_saas_access=true
      AND (p.role IN ('owner','admin') OR p.is_super_admin=true)
  )
  OR EXISTS (
    SELECT 1
    FROM public.company_user_permissions cup
    JOIN public.permission_catalog pc ON pc.id=cup.permission_id
    JOIN public.profiles p ON p.id=cup.user_id AND p.company_id=cup.company_id AND p.is_active=true
    WHERE cup.company_id=p_company_id AND cup.user_id=p_user_id
      AND p.company_saas_access=true
      AND p.role='employee'
      AND coalesce(p.is_super_admin,false)=false
      AND pc.module_key=p_module AND pc.action_key=p_action
      AND pc.is_active=true AND cup.is_allowed=true
  );
$function$;

CREATE OR REPLACE FUNCTION private.sf_pm_scope_role(p_billing_account_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  a public.billing_accounts%rowtype;
  p public.profiles%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO a FROM public.billing_accounts WHERE id=p_billing_account_id AND status='active';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO p FROM public.profiles WHERE id=auth.uid() AND is_active=true;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF a.account_type='personal' THEN
    IF a.owner_user_id=auth.uid() AND (
      EXISTS (
        SELECT 1 FROM public.account_signup_requests s
        WHERE s.user_id=auth.uid() AND s.account_type='individual_saas'
      )
      OR EXISTS (
        SELECT 1 FROM public.company_account_conversions c
        WHERE c.target_billing_account_id=a.id
          AND c.recipient_user_id=auth.uid()
          AND c.conversion_type='individual_saas'
          AND c.status='completed'
      )
    ) THEN
      RETURN 'owner';
    END IF;
    RETURN NULL;
  END IF;

  IF a.account_type='company' AND p.company_id=a.company_id AND p.is_platform_admin=false AND p.company_saas_access=true THEN
    IF p.role IN ('owner','admin') THEN RETURN p.role; END IF;
    IF p.role='employee' AND lower(btrim(coalesce(p.department,'')))='maintenance' THEN RETURN 'maintenance'; END IF;
  END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sf_pm_current_billing_account_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE p public.profiles%rowtype; v_id uuid;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE id=auth.uid() AND is_active=true;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF p.company_id IS NOT NULL THEN
    IF p.is_platform_admin THEN RETURN NULL; END IF;
    SELECT c.target_billing_account_id INTO v_id
    FROM public.company_account_conversions c
    WHERE c.company_id=p.company_id
      AND c.recipient_user_id=auth.uid()
      AND c.conversion_type='individual_saas'
      AND c.status='completed'
    LIMIT 1;
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    IF p.company_saas_access IS DISTINCT FROM true THEN RETURN NULL; END IF;

    SELECT id INTO v_id
    FROM public.billing_accounts
    WHERE company_id=p.company_id AND account_type='company' AND status='active'
    ORDER BY created_at DESC LIMIT 1;
    RETURN v_id;
  END IF;

  SELECT a.id INTO v_id
  FROM public.billing_accounts a
  WHERE a.owner_user_id=auth.uid()
    AND a.account_type='personal'
    AND a.status='active'
    AND EXISTS (
      SELECT 1 FROM public.account_signup_requests s
      WHERE s.user_id=auth.uid() AND s.account_type='individual_saas'
    )
  ORDER BY a.created_at DESC LIMIT 1;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sf_pm_get_converted_personal_property_context()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_conversion public.company_account_conversions%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_context jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;

  SELECT c.* INTO v_conversion
  FROM public.company_account_conversions c
  JOIN public.profiles p ON p.id=auth.uid() AND p.company_id=c.company_id AND p.is_active=true AND p.company_saas_access=false
  WHERE c.recipient_user_id=auth.uid()
    AND c.conversion_type='individual_saas'
    AND c.status='completed'
  ORDER BY c.completed_at DESC LIMIT 1;

  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT s.* INTO v_subscription
  FROM public.subscriptions s
  JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
  WHERE s.billing_account_id=v_conversion.target_billing_account_id
    AND s.status IN ('active','grace_period')
    AND s.unit_count BETWEEN 1 AND 20
    AND s.current_period_end IS NOT NULL
    AND s.current_period_end + interval '7 days' > now()
  ORDER BY s.current_period_end DESC LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'converted',true,'subscription_active',false,
      'company_id',v_conversion.company_id,
      'billing_account_id',v_conversion.target_billing_account_id
    );
  END IF;

  v_context := public.sf_pm_get_personal_property_context();
  RETURN v_context || jsonb_build_object(
    'converted',true,'subscription_active',true,
    'company_id',v_conversion.company_id,'conversion_id',v_conversion.id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.sf_pm_enforce_property_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_subscription_id uuid;
  v_unit_count integer;
  v_period_end timestamptz;
  v_count integer;
  v_conversion_id uuid;
  v_conversion record;
BEGIN
  IF NEW.company_id IS NOT NULL THEN
    IF TG_OP='INSERT' THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.company_id::text,0));
    ELSIF OLD.company_id IS DISTINCT FROM NEW.company_id
       OR OLD.billing_account_id IS DISTINCT FROM NEW.billing_account_id
       OR OLD.status IS DISTINCT FROM NEW.status THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.company_id::text,0));
    END IF;
  END IF;

  IF TG_OP='UPDATE' THEN
    IF (OLD.company_id IS NULL AND
        (NEW.company_id IS NOT NULL OR OLD.billing_account_id IS DISTINCT FROM NEW.billing_account_id))
       OR (OLD.company_id IS NOT NULL AND NEW.company_id IS DISTINCT FROM OLD.company_id) THEN
      RAISE EXCEPTION 'Property ownership cannot be reassigned between tenants' USING ERRCODE='42501';
    END IF;
  END IF;

  v_conversion_id := NULLIF(current_setting('hostavation.company_conversion_transfer',true),'')::uuid;

  IF NEW.company_id IS NOT NULL THEN
    IF NEW.billing_account_id IS NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.company_account_conversions c
        WHERE c.company_id=NEW.company_id
          AND c.conversion_type='individual_saas'
          AND c.status='completed'
      ) THEN
        RAISE EXCEPTION 'Converted Individual SaaS properties must remain linked to the personal billing account'
          USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=NEW.billing_account_id AND a.company_id=NEW.company_id AND a.account_type='company'
    ) THEN
      RETURN NEW;
    END IF;

    IF v_conversion_id IS NOT NULL AND public.is_platform_admin() AND EXISTS (
      SELECT 1 FROM public.company_account_conversions c
      WHERE c.id=v_conversion_id AND c.company_id=NEW.company_id
        AND c.target_billing_account_id=NEW.billing_account_id
        AND c.conversion_type='individual_saas'
        AND c.status IN ('awaiting_subscription','ready_to_finalize')
    ) THEN
      RETURN NEW;
    END IF;

    SELECT c.* INTO v_conversion
    FROM public.company_account_conversions c
    WHERE c.company_id=NEW.company_id
      AND c.recipient_user_id=auth.uid()
      AND c.target_billing_account_id=NEW.billing_account_id
      AND c.conversion_type='individual_saas'
      AND c.status='completed'
    LIMIT 1;

    IF NOT FOUND OR private.sf_pm_personal_account_id() IS DISTINCT FROM NEW.billing_account_id THEN
      RAISE EXCEPTION 'Company billing account does not match this property tenant' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NEW.billing_account_id IS NULL THEN
      RAISE EXCEPTION 'A property must belong to a company or a personal billing account' USING ERRCODE='23514';
    END IF;
    IF private.sf_pm_personal_account_id() IS DISTINCT FROM NEW.billing_account_id THEN
      RAISE EXCEPTION 'Active Individual SaaS subscription required' USING ERRCODE='42501';
    END IF;
  END IF;

  SELECT s.id,s.unit_count,s.current_period_end
    INTO v_subscription_id,v_unit_count,v_period_end
  FROM public.subscriptions s
  JOIN public.billing_accounts a ON a.id=s.billing_account_id
  WHERE s.billing_account_id=NEW.billing_account_id
    AND a.owner_user_id=auth.uid()
    AND a.account_type='personal'
    AND a.status='active'
    AND s.status IN ('active','grace_period')
    AND s.current_period_end + interval '7 days' > now()
  ORDER BY s.current_period_end DESC
  LIMIT 1 FOR UPDATE OF s;

  IF v_subscription_id IS NULL OR v_unit_count IS NULL OR v_unit_count<1 THEN
    RAISE EXCEPTION 'An active Individual SaaS subscription with property capacity is required' USING ERRCODE='42501';
  END IF;

  IF lower(pg_catalog.btrim(NEW.status))<>'active' THEN RETURN NEW; END IF;

  SELECT count(*)::integer INTO v_count
  FROM public.properties p
  WHERE p.billing_account_id=NEW.billing_account_id
    AND lower(pg_catalog.btrim(p.status))='active'
    AND (TG_OP='INSERT' OR p.id<>NEW.id);

  IF v_count>=v_unit_count THEN
    RAISE EXCEPTION 'Property capacity reached. Upgrade your subscription to add another property.' USING ERRCODE='23514';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.sf_pm_validate_property_child_tenant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
  v_billing_account_id uuid;
  v_conversion_id uuid;
BEGIN
  SELECT p.company_id,p.billing_account_id INTO v_company_id,v_billing_account_id
  FROM public.properties p WHERE p.id=NEW.property_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Property not found' USING ERRCODE='23503'; END IF;

  v_conversion_id := NULLIF(current_setting('hostavation.company_conversion_transfer',true),'')::uuid;

  IF v_company_id IS NULL AND v_billing_account_id IS NOT NULL THEN
    IF NEW.company_id IS NOT NULL
       OR NEW.billing_account_id IS DISTINCT FROM v_billing_account_id
       OR private.sf_pm_personal_account_id() IS DISTINCT FROM v_billing_account_id THEN
      RAISE EXCEPTION 'Personal property access denied' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;

  IF v_company_id IS NOT NULL THEN
    IF NEW.company_id IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'Property tenant mismatch' USING ERRCODE='42501';
    END IF;

    IF NEW.billing_account_id IS NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.company_account_conversions c
        WHERE c.company_id=v_company_id AND c.conversion_type='individual_saas' AND c.status='completed'
      ) THEN
        RAISE EXCEPTION 'Converted Individual SaaS property details must use the personal billing account'
          USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END IF;

    IF v_conversion_id IS NOT NULL AND public.is_platform_admin() AND EXISTS (
      SELECT 1 FROM public.company_account_conversions c
      WHERE c.id=v_conversion_id AND c.company_id=v_company_id
        AND c.target_billing_account_id=NEW.billing_account_id
        AND c.conversion_type='individual_saas'
        AND c.status IN ('awaiting_subscription','ready_to_finalize')
    ) THEN
      RETURN NEW;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.company_account_conversions c
      WHERE c.company_id=v_company_id AND c.recipient_user_id=auth.uid()
        AND c.target_billing_account_id=NEW.billing_account_id
        AND c.conversion_type='individual_saas' AND c.status='completed'
    ) AND private.sf_pm_personal_account_id()=NEW.billing_account_id THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Property tenant mismatch' USING ERRCODE='42501';
  END IF;

  RAISE EXCEPTION 'Property tenant is not configured' USING ERRCODE='23514';
END;
$function$;

CREATE OR REPLACE FUNCTION public.sf_validate_property_media()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_property_id uuid;
  v_company_id uuid;
  v_billing_account_id uuid;
  v_media_count integer;
  v_conversion_id uuid;
BEGIN
  v_conversion_id := NULLIF(current_setting('hostavation.company_conversion_transfer',true),'')::uuid;

  IF TG_OP='UPDATE' THEN
    IF NEW.property_id IS DISTINCT FROM OLD.property_id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
      RAISE EXCEPTION 'Property media ownership and storage path are immutable';
    END IF;

    IF NEW.billing_account_id IS DISTINCT FROM OLD.billing_account_id
       AND NOT (
         v_conversion_id IS NOT NULL
         AND public.is_platform_admin()
         AND EXISTS (
           SELECT 1 FROM public.company_account_conversions c
           WHERE c.id=v_conversion_id
             AND c.company_id=OLD.company_id
             AND c.target_billing_account_id=NEW.billing_account_id
             AND c.conversion_type='individual_saas'
             AND c.status IN ('awaiting_subscription','ready_to_finalize')
         )
       ) THEN
      RAISE EXCEPTION 'Property media ownership and storage path are immutable';
    END IF;
  END IF;

  IF NEW.file_size > 5242880 OR NEW.file_size <= 0 THEN
    RAISE EXCEPTION 'Each property image must be between 1 byte and 5 MB';
  END IF;

  IF NEW.mime_type NOT IN ('image/jpeg','image/png','image/webp') THEN
    RAISE EXCEPTION 'Unsupported property image format';
  END IF;

  SELECT p.id,p.company_id,p.billing_account_id
    INTO v_property_id,v_company_id,v_billing_account_id
  FROM public.properties p
  WHERE p.id=NEW.property_id
    AND (
      (
        p.company_id IS NOT NULL
        AND p.company_id=NEW.company_id
        AND (
          NEW.billing_account_id IS NULL
          OR (
            NEW.billing_account_id=p.billing_account_id
            AND EXISTS (
              SELECT 1 FROM public.company_account_conversions c
              WHERE c.company_id=p.company_id
                AND c.recipient_user_id=auth.uid()
                AND c.target_billing_account_id=p.billing_account_id
                AND c.conversion_type='individual_saas'
                AND c.status='completed'
                AND public.sf_pm_current_billing_account_id()=p.billing_account_id
            )
          )
          OR (
            v_conversion_id IS NOT NULL
            AND public.is_platform_admin()
            AND EXISTS (
              SELECT 1 FROM public.company_account_conversions c
              WHERE c.id=v_conversion_id
                AND c.company_id=p.company_id
                AND c.target_billing_account_id=NEW.billing_account_id
                AND c.conversion_type='individual_saas'
                AND c.status IN ('awaiting_subscription','ready_to_finalize')
            )
          )
        )
      )
      OR
      (
        p.company_id IS NULL
        AND NEW.company_id IS NULL
        AND p.billing_account_id=NEW.billing_account_id
        AND NEW.billing_account_id=public.sf_pm_current_billing_account_id()
      )
    )
  FOR UPDATE;

  IF v_property_id IS NULL THEN
    RAISE EXCEPTION 'Property does not exist in the specified tenant';
  END IF;

  SELECT count(*)::integer
    INTO v_media_count
  FROM public.property_media m
  WHERE m.property_id=NEW.property_id
    AND m.company_id IS NOT DISTINCT FROM NEW.company_id
    AND m.billing_account_id IS NOT DISTINCT FROM NEW.billing_account_id
    AND m.id IS DISTINCT FROM NEW.id;

  IF v_media_count >= 30 THEN
    RAISE EXCEPTION 'A property cannot have more than 30 images';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sf_pm_create_purchase_request(
  p_billing_account_id uuid,
  p_property_id uuid,
  p_maintenance_request_id uuid,
  p_request_title text,
  p_purpose text,
  p_currency text,
  p_items jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  r text;
  a public.billing_accounts%rowtype;
  rid uuid;
  item jsonb;
  total numeric(20,4):=0;
  v_company_id uuid;
BEGIN
  r:=private.sf_pm_scope_role(p_billing_account_id);
  IF r IS NULL THEN RAISE EXCEPTION 'SaaS Maintenance access is required.' USING ERRCODE='42501'; END IF;
  IF p_request_title IS NULL OR length(btrim(p_request_title)) NOT BETWEEN 2 AND 160 THEN RAISE EXCEPTION 'Enter a valid purchase title.'; END IF;
  IF coalesce(p_currency,'') !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'Invalid currency.'; END IF;
  IF coalesce(jsonb_typeof(p_items),'')<>'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'Add at least one purchase item.'; END IF;

  SELECT * INTO a FROM public.billing_accounts WHERE id=p_billing_account_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active billing account not found.' USING ERRCODE='42501'; END IF;

  IF a.account_type='company' THEN
    v_company_id:=a.company_id;
    IF NOT public.sf_has_company_permission(v_company_id,auth.uid(),'purchasing','create') THEN
      RAISE EXCEPTION 'Permission denied: create purchase requests' USING ERRCODE='42501';
    END IF;
  ELSE
    SELECT c.company_id INTO v_company_id
    FROM public.company_account_conversions c
    WHERE c.target_billing_account_id=a.id AND c.recipient_user_id=auth.uid()
      AND c.conversion_type='individual_saas' AND c.status='completed'
    LIMIT 1;
    IF v_company_id IS NOT NULL
       AND NOT public.sf_has_company_permission(v_company_id,auth.uid(),'purchasing','create') THEN
      RAISE EXCEPTION 'Permission denied: create purchase requests' USING ERRCODE='42501';
    END IF;
  END IF;

  IF p_property_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id=p_property_id AND p.billing_account_id=p_billing_account_id
      AND (
        (a.account_type='personal' AND (
          p.company_id IS NULL OR (v_company_id IS NOT NULL AND p.company_id=v_company_id)
        ))
        OR (a.account_type='company' AND p.company_id=a.company_id)
      )
  ) THEN
    RAISE EXCEPTION 'Property is outside this SaaS account.' USING ERRCODE='42501';
  END IF;

  IF p_maintenance_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.maintenance_requests m
    WHERE m.id=p_maintenance_request_id AND m.company_id=v_company_id
      AND v_company_id IS NOT NULL
      AND (r IN ('owner','admin') OR m.assigned_to=auth.uid() OR m.created_by=auth.uid())
  ) THEN
    RAISE EXCEPTION 'Maintenance request is outside your authorized scope.' USING ERRCODE='42501';
  END IF;

  INSERT INTO public.maintenance_purchase_requests(
    billing_account_id,company_id,property_id,maintenance_request_id,
    request_title,purpose,currency,requested_by
  ) VALUES (
    p_billing_account_id,v_company_id,p_property_id,p_maintenance_request_id,
    btrim(p_request_title),nullif(btrim(p_purpose),''),p_currency,auth.uid()
  ) RETURNING id INTO rid;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF nullif(btrim(item->>'name'),'') IS NULL
       OR coalesce((item->>'quantity')::numeric,0)<=0
       OR coalesce((item->>'unit_price')::numeric,-1)<0 THEN
      RAISE EXCEPTION 'Each item needs a name, positive quantity and non-negative unit price.';
    END IF;
    total:=total+((item->>'quantity')::numeric*(item->>'unit_price')::numeric);
    INSERT INTO public.maintenance_purchase_items(
      purchase_request_id,item_name,description,quantity,unit,unit_price
    ) VALUES (
      rid,btrim(item->>'name'),nullif(btrim(item->>'description'),''),
      (item->>'quantity')::numeric,coalesce(nullif(btrim(item->>'unit'),''),'piece'),
      (item->>'unit_price')::numeric
    );
  END LOOP;

  UPDATE public.maintenance_purchase_requests SET requested_total=total,updated_at=now() WHERE id=rid;
  INSERT INTO public.maintenance_purchase_activity(purchase_request_id,actor_id,activity_type,details)
  VALUES (
    rid,auth.uid(),'purchase_request_created',
    jsonb_build_object('requested_total',total,'currency',p_currency,
      'purchase_type',case when p_maintenance_request_id is null then 'general' else 'maintenance' end)
  );
  RETURN rid;
END;
$function$;

CREATE OR REPLACE FUNCTION public.platform_admin_finalize_company_conversion(p_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_conversion public.company_account_conversions%rowtype;
  v_recipient public.profiles%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_listing_count integer:=0;
  v_review_count integer:=0;
  v_booking_count integer:=0;
  v_booking_reassigned_count integer:=0;
  v_host_earnings_count integer:=0;
  v_host_payouts_count integer:=0;
  v_profile_count integer:=0;
  v_old_host jsonb:='{}'::jsonb;
  v_old_company_host jsonb:='{}'::jsonb;
  v_source_account_status text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,0));
  PERFORM 1 FROM public.companies WHERE id=p_company_id FOR UPDATE;

  IF v_actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=v_actor AND p.is_active=true AND p.is_platform_admin=true
  ) THEN RAISE EXCEPTION 'Active Platform Admin access is required.' USING ERRCODE='42501'; END IF;

  SELECT * INTO v_conversion FROM public.company_account_conversions WHERE company_id=p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No company conversion request was found.'; END IF;
  IF v_conversion.status='completed' THEN
    RETURN jsonb_build_object('success',true,'already_completed',true,'conversion_id',v_conversion.id,
      'conversion_type',v_conversion.conversion_type,'status',v_conversion.status);
  END IF;
  IF v_conversion.status NOT IN ('awaiting_subscription','ready_to_finalize') THEN
    RAISE EXCEPTION 'This conversion is not ready to finalize.';
  END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=v_conversion.recipient_user_id AND is_active=true FOR UPDATE;
  IF NOT FOUND OR v_recipient.company_id IS DISTINCT FROM p_company_id THEN
    RAISE EXCEPTION 'The selected recipient is no longer an active member of this company.';
  END IF;

  IF v_conversion.conversion_type='individual_saas' THEN
    IF v_conversion.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=v_conversion.target_billing_account_id
        AND a.owner_user_id=v_conversion.recipient_user_id
        AND a.account_type='personal' AND a.status='active'
    ) THEN RAISE EXCEPTION 'The recipient Individual SaaS billing account is not active.'; END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.marketplace_host_accounts h
      WHERE h.user_id=v_conversion.recipient_user_id AND h.status='active'
    ) THEN RAISE EXCEPTION 'An approved individual Marketplace Host account is required.'; END IF;

    SELECT s.* INTO v_subscription
    FROM public.subscriptions s
    JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
    WHERE s.billing_account_id=v_conversion.target_billing_account_id
      AND s.status IN ('active','grace_period')
      AND s.unit_count BETWEEN 1 AND 20
      AND s.current_period_end IS NOT NULL
      AND s.current_period_end + interval '7 days'>now()
    ORDER BY s.current_period_end DESC LIMIT 1 FOR UPDATE OF s;
    IF NOT FOUND THEN RAISE EXCEPTION 'The recipient must complete an active Individual SaaS subscription before final conversion.'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_conversion.target_billing_account_id
        AND m.user_id<>v_conversion.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalizing the conversion.';
    END IF;

    SELECT count(*)::integer INTO v_active_company_properties
    FROM public.properties p WHERE p.company_id=p_company_id AND lower(pg_catalog.btrim(p.status))='active';
    SELECT count(*)::integer INTO v_active_personal_properties
    FROM public.properties p WHERE p.billing_account_id=v_conversion.target_billing_account_id
      AND p.company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(p.status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 OR v_subscription.unit_count<v_required_units THEN
      RAISE EXCEPTION 'The Individual SaaS subscription capacity is below the total active property count (% active properties). Upgrade the plan or deactivate properties before finalizing.',v_required_units;
    END IF;

    PERFORM set_config('hostavation.company_conversion_transfer',v_conversion.id::text,true);
    UPDATE public.properties SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_amenities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_beds SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_details SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_inventory SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_locations SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_media SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_utilities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    PERFORM set_config('hostavation.company_conversion_transfer','',true);
  END IF;

  SELECT to_jsonb(h) INTO v_old_host FROM public.marketplace_host_accounts h
  WHERE h.user_id=v_conversion.recipient_user_id;
  SELECT to_jsonb(ch) INTO v_old_company_host FROM public.marketplace_company_host_accounts ch
  WHERE ch.company_id=p_company_id;

  UPDATE public.marketplace_host_accounts
  SET host_type=CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      status='active',approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,v_actor),
      suspended_at=NULL,suspension_reason=NULL,updated_at=now()
  WHERE user_id=v_conversion.recipient_user_id;

  INSERT INTO public.marketplace_host_admin_audit_logs(
    host_user_id,action,reason,old_values,new_values,performed_by
  ) VALUES (
    v_conversion.recipient_user_id,'company_conversion_finalized',
    'Company account converted to '||v_conversion.conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      'status','active','source_company_id',p_company_id,'conversion_id',v_conversion.id),
    v_actor
  );

  UPDATE public.marketplace_company_host_accounts
  SET status='suspended',suspended_at=now(),
      suspension_reason='Company converted to an individual host account',updated_at=now()
  WHERE company_id=p_company_id AND status<>'suspended';

  UPDATE public.marketplace_listings
  SET host_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE company_id=p_company_id AND host_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_listing_count=ROW_COUNT;

  UPDATE public.marketplace_reviews r
  SET reviewee_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE r.reviewer_role='guest'
    AND r.listing_id IN (SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id)
    AND r.reviewee_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_review_count=ROW_COUNT;

  SELECT count(*)::integer INTO v_booking_count
  FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
  WHERE l.company_id=p_company_id;
  SELECT count(*)::integer INTO v_host_earnings_count
  FROM public.host_earnings e
  WHERE e.booking_id IN (
    SELECT b.id FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );
  SELECT count(*)::integer INTO v_host_payouts_count
  FROM public.host_payouts p
  WHERE p.host_user_id IN (
    SELECT DISTINCT b.host_user_id
    FROM public.booking_core b
    JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );

  -- Reassign unsettled marketplace bookings to the new host. Earnings-backed bookings
  -- retain their original host attribution so completed financial history is unchanged.
  UPDATE public.booking_core b
  SET host_user_id=v_conversion.recipient_user_id
  WHERE b.listing_id IN (
    SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id
  )
    AND b.host_user_id IS DISTINCT FROM v_conversion.recipient_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.host_earnings e WHERE e.booking_id=b.id
    );
  GET DIAGNOSTICS v_booking_reassigned_count=ROW_COUNT;

  IF v_conversion.conversion_type='individual_saas' THEN
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND id<>v_conversion.recipient_user_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.profiles
    SET role='owner',company_saas_access=false
    WHERE id=v_conversion.recipient_user_id AND company_id=p_company_id;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id AND user_id<>v_conversion.recipient_user_id;
  ELSE
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id;
  END IF;

  SELECT count(*)::integer INTO v_profile_count
  FROM public.profiles
  WHERE company_id=p_company_id AND company_saas_access=true
    AND coalesce(is_platform_admin,false)=false;

  IF v_conversion.source_billing_account_id IS NOT NULL THEN
    SELECT status INTO v_source_account_status FROM public.billing_accounts
    WHERE id=v_conversion.source_billing_account_id FOR UPDATE;
    DELETE FROM public.billing_account_members WHERE billing_account_id=v_conversion.source_billing_account_id;
    UPDATE public.billing_accounts SET status='closed',updated_at=now()
    WHERE id=v_conversion.source_billing_account_id AND status<>'closed';
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,old_values,new_values
    ) VALUES (
      v_conversion.source_billing_account_id,v_actor,'platform_admin',
      'company_account_closed_by_conversion','billing_account',v_conversion.source_billing_account_id,
      'Company SaaS billing access closed after conversion.',
      jsonb_build_object('status',v_source_account_status),
      jsonb_build_object('status','closed','conversion_id',v_conversion.id)
    );
  END IF;

  UPDATE public.company_account_conversions
  SET status='completed',finalized_by=v_actor,completed_at=now(),updated_at=now(),
      snapshot=coalesce(snapshot,'{}'::jsonb)||jsonb_build_object(
        'active_company_properties',v_active_company_properties,
        'active_personal_properties',v_active_personal_properties,
        'required_unit_count',v_required_units,
        'marketplace_listings_transferred',v_listing_count,
        'guest_reviews_reassigned',v_review_count,
        'marketplace_bookings_visible_to_recipient',v_booking_count,
        'marketplace_bookings_transferred',v_booking_reassigned_count,
        'host_earnings_preserved',v_host_earnings_count,
        'host_payouts_preserved',v_host_payouts_count,
        'profiles_remaining_in_company',v_profile_count,
        'unsettled_bookings_transferred',v_booking_reassigned_count,
        'settled_booking_host_user_id_preserved',true,
        'company_host_account_suspended',true
      )
  WHERE id=v_conversion.id;

  INSERT INTO public.company_account_conversion_events(
    conversion_id,company_id,event_type,details,performed_by
  ) VALUES (
    v_conversion.id,p_company_id,'conversion_completed',
    jsonb_build_object('conversion_type',v_conversion.conversion_type,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count,
      'settled_booking_host_user_id_preserved',true,
      'host_earnings_and_payouts_not_reassigned',true),
    v_actor
  );

  INSERT INTO public.platform_company_audit_logs(company_id,action,old_values,new_values,performed_by)
  VALUES (
    p_company_id,'company_converted_to_individual_host',
    jsonb_build_object('conversion_status',v_conversion.status,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'company_host',coalesce(v_old_company_host,'{}'::jsonb)),
    jsonb_build_object('conversion_id',v_conversion.id,'conversion_type',v_conversion.conversion_type,
      'conversion_status','completed','recipient_user_id',v_conversion.recipient_user_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count),
    v_actor
  );

  IF v_conversion.target_billing_account_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values
    ) VALUES (
      v_conversion.target_billing_account_id,v_actor,'platform_admin',
      'personal_account_received_company_properties','company_conversion',v_conversion.id,
      'Individual SaaS conversion completed.',
      jsonb_build_object('company_id',p_company_id,'property_count',v_active_company_properties)
    );
  END IF;

  RETURN jsonb_build_object('success',true,'conversion_id',v_conversion.id,
    'conversion_type',v_conversion.conversion_type,'status','completed',
    'marketplace_listings_transferred',v_listing_count,'guest_reviews_reassigned',v_review_count,
    'marketplace_bookings_visible_to_recipient',v_booking_count,
    'host_earnings_preserved',v_host_earnings_count,'host_payouts_preserved',v_host_payouts_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.platform_admin_prepare_company_conversion(
  p_company_id uuid,p_recipient_user_id uuid,p_conversion_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_company public.companies%rowtype;
  v_recipient public.profiles%rowtype;
  v_existing public.company_account_conversions%rowtype;
  v_source_id uuid;
  v_source_count integer:=0;
  v_source_subscriptions integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_open_purchase_requests integer:=0;
  v_open_maintenance_requests integer:=0;
  v_wallet_balance numeric(14,2):=0;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_personal_account public.billing_accounts%rowtype;
  v_personal_count integer:=0;
  v_personal_created boolean:=false;
  v_active_sub_count integer:=0;
  v_subscription public.subscriptions%rowtype;
  v_conversion_id uuid;
  v_status text;
  v_host public.marketplace_host_accounts%rowtype;
  v_old_host jsonb:='{}'::jsonb;
  v_host_type text;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=v_actor AND p.is_active=true AND p.is_platform_admin=true
  ) THEN RAISE EXCEPTION 'Active Platform Admin access is required.' USING ERRCODE='42501'; END IF;
  IF p_conversion_type NOT IN ('individual_saas','marketplace_host') THEN RAISE EXCEPTION 'Unsupported conversion type.'; END IF;

  SELECT * INTO v_company FROM public.companies WHERE id=p_company_id FOR UPDATE;
  IF NOT FOUND OR v_company.is_active IS DISTINCT FROM true THEN RAISE EXCEPTION 'An active company is required for conversion.'; END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=p_recipient_user_id AND company_id=p_company_id AND is_active=true
  FOR UPDATE;
  IF NOT FOUND OR coalesce(v_recipient.is_platform_admin,false) OR coalesce(v_recipient.is_super_admin,false) THEN
    RAISE EXCEPTION 'Select an active regular company member as the new individual host.';
  END IF;

  SELECT * INTO v_existing FROM public.company_account_conversions
  WHERE company_id=p_company_id AND status<>'cancelled' FOR UPDATE;
  IF FOUND THEN
    IF v_existing.recipient_user_id=p_recipient_user_id
       AND v_existing.conversion_type=p_conversion_type
       AND v_existing.status IN ('awaiting_subscription','ready_to_finalize') THEN
      RETURN jsonb_build_object('success',true,'already_prepared',true,
        'conversion_id',v_existing.id,'conversion_type',v_existing.conversion_type,
        'status',v_existing.status,'target_billing_account_id',v_existing.target_billing_account_id,
        'required_unit_count',coalesce((v_existing.snapshot->>'required_unit_count')::integer,1));
    END IF;
    RAISE EXCEPTION 'This company already has a pending or completed conversion.';
  END IF;

  SELECT count(*)::integer INTO v_source_count FROM public.billing_accounts
  WHERE company_id=p_company_id AND account_type='company' AND status<>'closed';
  IF v_source_count>1 THEN RAISE EXCEPTION 'More than one open company billing account exists. Resolve billing account duplication before conversion.'; END IF;

  IF v_source_count=1 THEN
    SELECT id INTO v_source_id FROM public.billing_accounts
    WHERE company_id=p_company_id AND account_type='company' AND status<>'closed'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    SELECT count(*)::integer INTO v_source_subscriptions FROM public.subscriptions
    WHERE billing_account_id=v_source_id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_source_subscriptions>0 THEN RAISE EXCEPTION 'Resolve or cancel the company subscription before conversion. Existing subscription history will be preserved.'; END IF;

    SELECT count(*)::integer INTO v_open_invoices FROM public.invoices
    WHERE billing_account_id=v_source_id AND status IN ('draft','issued','overdue');
    SELECT count(*)::integer INTO v_pending_payments FROM public.payments
    WHERE billing_account_id=v_source_id AND status IN ('pending','processing');
    SELECT count(*)::integer INTO v_pending_transfers FROM public.bank_transfer_submissions
    WHERE billing_account_id=v_source_id AND status='submitted';
    SELECT coalesce(sum(balance),0) INTO v_wallet_balance FROM public.wallets
    WHERE billing_account_id=v_source_id;
    IF v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
      RAISE EXCEPTION 'Resolve outstanding company billing items before conversion (invoices %, payments %, bank transfers %, wallet balance %).',
        v_open_invoices,v_pending_payments,v_pending_transfers,v_wallet_balance;
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_open_purchase_requests FROM public.maintenance_purchase_requests
  WHERE company_id=p_company_id AND status IN ('draft','pending_approval','approved','partially_received');
  SELECT count(*)::integer INTO v_open_maintenance_requests FROM public.maintenance_requests
  WHERE company_id=p_company_id
    AND lower(pg_catalog.btrim(status)) NOT IN ('closed','cancelled','completed');
  IF v_open_purchase_requests>0 OR v_open_maintenance_requests>0 THEN
    RAISE EXCEPTION 'Complete or cancel all open maintenance requests and maintenance purchase requests before conversion (maintenance %, purchasing %).',
      v_open_maintenance_requests,v_open_purchase_requests;
  END IF;

  IF p_conversion_type='individual_saas' THEN
    SELECT count(*)::integer INTO v_active_company_properties FROM public.properties
    WHERE company_id=p_company_id AND lower(pg_catalog.btrim(status))='active';

    SELECT count(*)::integer INTO v_personal_count FROM public.billing_accounts
    WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed';
    IF v_personal_count>1 THEN RAISE EXCEPTION 'The selected user has multiple personal billing accounts. Resolve them before conversion.'; END IF;

    IF v_personal_count=1 THEN
      SELECT * INTO v_personal_account FROM public.billing_accounts
      WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
      IF v_personal_account.status<>'active' THEN RAISE EXCEPTION 'The selected user already has a non-active personal billing account. Resolve it before conversion.'; END IF;
      IF EXISTS (SELECT 1 FROM public.company_account_conversions c
        WHERE c.target_billing_account_id=v_personal_account.id AND c.status<>'cancelled') THEN
        RAISE EXCEPTION 'The selected personal billing account is already linked to another company conversion.';
      END IF;
    ELSE
      INSERT INTO public.billing_accounts(account_name,account_type,owner_user_id,company_id,status)
      VALUES(left(coalesce(nullif(btrim(v_recipient.full_name),''),'Individual Host')||' · Individual SaaS',200),
        'personal',p_recipient_user_id,NULL,'active')
      RETURNING * INTO v_personal_account;
      v_personal_created:=true;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_personal_account.id
        AND m.user_id<>p_recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The selected personal billing account has other members. Remove them before converting the company.';
    END IF;

    INSERT INTO public.billing_account_members(billing_account_id,user_id,member_role,added_by)
    VALUES(v_personal_account.id,p_recipient_user_id,'owner',v_actor)
    ON CONFLICT (billing_account_id,user_id) DO UPDATE SET member_role='owner';

    INSERT INTO public.wallets(billing_account_id,currency,balance)
    VALUES(v_personal_account.id,'EGP',0) ON CONFLICT DO NOTHING;

    SELECT count(*)::integer INTO v_active_personal_properties FROM public.properties
    WHERE billing_account_id=v_personal_account.id AND company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 THEN
      RAISE EXCEPTION 'Individual SaaS plans support up to 20 active properties. This company has % active properties and the selected user already has % active personal properties. Reduce the active count before conversion.',
        v_active_company_properties,v_active_personal_properties;
    END IF;

    SELECT count(*)::integer INTO v_active_sub_count FROM public.subscriptions
    WHERE billing_account_id=v_personal_account.id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_active_sub_count>1 THEN RAISE EXCEPTION 'The selected personal account has multiple current or pending subscriptions. Resolve them before conversion.'; END IF;
    IF v_active_sub_count=1 THEN
      SELECT s.* INTO v_subscription FROM public.subscriptions s
      WHERE s.billing_account_id=v_personal_account.id
        AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
      IF v_subscription.status IN ('active','grace_period')
         AND v_subscription.current_period_end + interval '7 days'>now()
         AND v_subscription.unit_count>=v_required_units THEN
        v_status:='ready_to_finalize';
      ELSIF v_subscription.status IN ('active','grace_period') THEN
        RAISE EXCEPTION 'The selected user already has an Individual SaaS subscription, but its capacity is below the combined active property count. Upgrade or resolve that subscription first.';
      ELSE
        RAISE EXCEPTION 'The selected personal account has a pending, suspended, or past-due subscription. Resolve it before conversion.';
      END IF;
    ELSE
      IF NOT EXISTS (
        SELECT 1 FROM public.payment_methods pm
        WHERE pm.method_code='xpay_card'
          AND pm.provider='xpay'
          AND pm.is_active=true
          AND pm.is_customer_visible=true
      ) THEN
        RAISE EXCEPTION 'XPay card checkout is not active for customers. Activate and verify XPay before preparing an Individual SaaS conversion that requires a new subscription.';
      END IF;
      v_status:='awaiting_subscription';
    END IF;
    v_host_type:='saas_linked';
  ELSE
    v_status:='ready_to_finalize';
    v_host_type:='standalone';
  END IF;

  SELECT * INTO v_host FROM public.marketplace_host_accounts WHERE user_id=p_recipient_user_id FOR UPDATE;
  v_old_host:=CASE WHEN FOUND THEN to_jsonb(v_host) ELSE '{}'::jsonb END;
  IF FOUND THEN
    UPDATE public.marketplace_host_accounts
    SET host_type=v_host_type,status='active',approved_at=coalesce(approved_at,now()),
      approved_by=coalesce(approved_by,v_actor),suspended_at=NULL,suspension_reason=NULL,updated_at=now()
    WHERE user_id=p_recipient_user_id;
  ELSE
    INSERT INTO public.marketplace_host_accounts(user_id,host_type,status,approved_at,approved_by)
    VALUES(p_recipient_user_id,v_host_type,'active',now(),v_actor);
  END IF;

  INSERT INTO public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by)
  VALUES(p_recipient_user_id,'company_conversion_prepared',
    'Platform Admin prepared company conversion to '||p_conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',v_host_type,'status','active','company_id',p_company_id),v_actor);

  INSERT INTO public.company_account_conversions(
    company_id,recipient_user_id,conversion_type,status,source_billing_account_id,target_billing_account_id,
    target_billing_account_created,requested_by,snapshot
  ) VALUES(
    p_company_id,p_recipient_user_id,p_conversion_type,v_status,v_source_id,
    CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
    v_personal_created,v_actor,
    jsonb_build_object('active_company_properties',v_active_company_properties,
      'active_personal_properties',v_active_personal_properties,'required_unit_count',v_required_units,
      'company_open_purchase_requests',v_open_purchase_requests,'source_open_invoices',v_open_invoices,
      'source_pending_payments',v_pending_payments,'source_pending_bank_transfers',v_pending_transfers,
      'source_wallet_balance',v_wallet_balance)
  ) RETURNING id INTO v_conversion_id;

  INSERT INTO public.company_account_conversion_events(conversion_id,company_id,event_type,details,performed_by)
  VALUES(v_conversion_id,p_company_id,'conversion_prepared',
    jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id,
      'status',v_status,'source_billing_account_id',v_source_id,
      'target_billing_account_id',CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
      'target_billing_account_created',v_personal_created,'required_unit_count',v_required_units),v_actor);

  IF v_source_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values)
    VALUES(v_source_id,v_actor,'platform_admin','company_conversion_prepared','company_conversion',v_conversion_id,
      'Company conversion prepared; source billing account remains active until finalization.',
      jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id));
  END IF;

  IF v_status='ready_to_finalize' THEN
    v_result:=public.platform_admin_finalize_company_conversion(p_company_id);
    RETURN v_result||jsonb_build_object('prepared',true,'required_unit_count',v_required_units);
  END IF;

  RETURN jsonb_build_object('success',true,'prepared',true,'conversion_id',v_conversion_id,
    'conversion_type',p_conversion_type,'status',v_status,'recipient_user_id',p_recipient_user_id,
    'target_billing_account_id',v_personal_account.id,'target_billing_account_created',v_personal_created,
    'required_unit_count',v_required_units,
    'next_step','The recipient must complete the Individual SaaS subscription checkout. Platform Admin can finalize after XPay confirms payment.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.sf_billing_get_my_pending_company_conversion()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_conversion public.company_account_conversions%rowtype;
  v_company_active integer:=0;
  v_personal_active integer:=0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_conversion FROM public.company_account_conversions c
  WHERE c.recipient_user_id=auth.uid() AND c.conversion_type='individual_saas'
    AND c.status='awaiting_subscription'
  ORDER BY c.created_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT count(*)::integer INTO v_company_active FROM public.properties p
  WHERE p.company_id=v_conversion.company_id AND lower(pg_catalog.btrim(p.status))='active';
  SELECT count(*)::integer INTO v_personal_active FROM public.properties p
  WHERE p.billing_account_id=v_conversion.target_billing_account_id
    AND p.company_id IS DISTINCT FROM v_conversion.company_id
    AND lower(pg_catalog.btrim(p.status))='active';

  RETURN jsonb_build_object('conversion_id',v_conversion.id,'company_id',v_conversion.company_id,
    'billing_account_id',v_conversion.target_billing_account_id,
    'required_unit_count',greatest(1,v_company_active+v_personal_active),
    'company_active_properties',v_company_active,'existing_personal_active_properties',v_personal_active);
END;
$function$;

REVOKE ALL ON FUNCTION public.sf_pm_get_converted_personal_property_context() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sf_pm_get_converted_personal_property_context() TO authenticated;
REVOKE ALL ON FUNCTION public.platform_admin_prepare_company_conversion(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.platform_admin_prepare_company_conversion(uuid,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.platform_admin_finalize_company_conversion(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.platform_admin_finalize_company_conversion(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.sf_billing_get_my_pending_company_conversion() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sf_billing_get_my_pending_company_conversion() TO authenticated;
REVOKE ALL ON FUNCTION public.sf_guard_company_conversion_membership() FROM PUBLIC,anon;
