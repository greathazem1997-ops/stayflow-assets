
-- Company SaaS access is now independent from historical profiles.company_id.
-- Existing company IDs remain intact for composite foreign keys and audit history.

CREATE OR REPLACE FUNCTION public.sf_exp_current_company_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_company_id uuid;
BEGIN
  SELECT p.company_id INTO v_company_id
  FROM public.profiles p
  JOIN public.companies c ON c.id=p.company_id AND c.is_active=true
  WHERE p.id=auth.uid()
    AND p.is_active=true
    AND (p.company_saas_access=true OR p.is_platform_admin=true)
  LIMIT 1;
  RETURN v_company_id;
END;
$function$;

CREATE OR REPLACE FUNCTION private.sf_internal_chat_is_active_member(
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
    SELECT 1
    FROM public.profiles p
    JOIN public.companies c ON c.id=p.company_id
    WHERE p.id=p_user_id
      AND p.company_id=p_company_id
      AND p.is_active=true
      AND p.company_saas_access=true
      AND c.is_active=true
      AND p_user_id=(SELECT auth.uid())
  );
$function$;

ALTER POLICY "Company managers read team profiles"
ON public.profiles
USING (
  company_id=public.current_user_company_id()
  AND public.can_manage_company_users()
  AND (company_saas_access=true OR id=(SELECT auth.uid()))
);

DO $policy_update$
DECLARE
  r record;
  v_using text;
  v_check text;
  v_sql text;
BEGIN
  FOR r IN
    SELECT * FROM pg_policies
    WHERE schemaname='public'
      AND tablename=ANY(ARRAY[
        'calendar_connections','calendar_sync_logs','company_plugins',
        'guest_documents','guests','reservation_channel_links',
        'reservation_deposit_transactions','reservation_payment_transactions',
        'reservation_security_deposits','reservations'
      ])
      AND (coalesce(qual,'') ILIKE '%profiles%' OR coalesce(with_check,'') ILIKE '%profiles%')
  LOOP
    v_using:=r.qual;
    v_check:=r.with_check;

    IF v_using IS NOT NULL THEN
      v_using:=replace(v_using,'p.is_active = true','p.is_active = true AND p.company_saas_access = true');
      v_using:=replace(v_using,'p.is_active=true','p.is_active=true AND p.company_saas_access=true');
      v_using:=replace(v_using,'profiles.is_active = true','profiles.is_active = true AND profiles.company_saas_access = true');
      v_using:=replace(v_using,'profiles.is_active=true','profiles.is_active=true AND profiles.company_saas_access=true');
    END IF;

    IF v_check IS NOT NULL THEN
      v_check:=replace(v_check,'p.is_active = true','p.is_active = true AND p.company_saas_access = true');
      v_check:=replace(v_check,'p.is_active=true','p.is_active=true AND p.company_saas_access=true');
      v_check:=replace(v_check,'profiles.is_active = true','profiles.is_active = true AND profiles.company_saas_access = true');
      v_check:=replace(v_check,'profiles.is_active=true','profiles.is_active=true AND profiles.company_saas_access=true');
    END IF;

    v_sql:=format('ALTER POLICY %I ON public.%I',r.policyname,r.tablename);
    IF r.qual IS NOT NULL THEN v_sql:=v_sql||' USING ('||v_using||')'; END IF;
    IF r.with_check IS NOT NULL THEN v_sql:=v_sql||' WITH CHECK ('||v_check||')'; END IF;
    EXECUTE v_sql;
  END LOOP;
END;
$policy_update$;

CREATE OR REPLACE FUNCTION public.hv_is_booking_participant(p_booking_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.booking_core b
    JOIN public.profiles p ON p.id=(SELECT auth.uid())
    LEFT JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE b.id=p_booking_id
      AND p.is_active=true
      AND (b.guest_user_id=p.id OR l.host_user_id=p.id)
  );
$function$;

DROP POLICY IF EXISTS hv_booking_participant_read ON public.booking_core;
CREATE POLICY hv_booking_participant_read
ON public.booking_core
FOR SELECT TO authenticated
USING (
  (
    guest_user_id=(SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.account_signup_requests s
      WHERE s.user_id=(SELECT auth.uid())
        AND s.account_type='guest'
        AND s.status='registered'
    )
  )
  OR EXISTS (
    SELECT 1 FROM public.marketplace_listings l
    WHERE l.id=booking_core.listing_id
      AND l.host_user_id=(SELECT auth.uid())
      AND (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id=(SELECT auth.uid()) AND p.is_active IS TRUE
        )
        OR EXISTS (
          SELECT 1 FROM public.account_signup_requests s
          WHERE s.user_id=(SELECT auth.uid())
            AND s.account_type='individual_host'
            AND s.status='registered'
        )
      )
  )
);

DO $function_guards$
DECLARE
  r record;
  v_definition text;
  v_guard text;
BEGIN
  FOR r IN
    SELECT p.oid,p.proname,pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.prokind='f'
      AND p.proname=ANY(ARRAY[
        'sf_exp_authorize',
        'sf_financial_kpi_summary',
        'sf_adjust_reservation_payment_balance',
        'sf_change_property_status',
        'sf_revert_reservation_checkin',
        'sf_get_employee_permissions',
        'sf_set_employee_permissions',
        'sf_set_maintenance_employee_permissions',
        'hv_publish_company_property_to_homes',
        'stayflow_company_lease_activate',
        'stayflow_company_lease_delete_draft',
        'stayflow_company_lease_terminate',
        'stayflow_delete_long_term_contract',
        'stayflow_recalculate_property_occupancy',
        'stayflow_create_notification'
      ])
  LOOP
    v_guard:=CASE r.proname
      WHEN 'sf_exp_authorize' THEN
        E'  IF NOT public.is_platform_admin() AND NOT public.sf_company_saas_access_enabled(p_company_id,auth.uid()) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this account.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'sf_financial_kpi_summary' THEN
        E'  IF NOT public.sf_company_saas_access_enabled(p_company_id,auth.uid()) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this account.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'sf_adjust_reservation_payment_balance' THEN
        E'  IF NOT public.is_platform_admin() AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.id=p_reservation_id AND public.sf_company_saas_access_enabled(r.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this reservation.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'sf_change_property_status' THEN
        E'  IF NOT public.is_platform_admin() AND NOT EXISTS (SELECT 1 FROM public.properties p WHERE p.id=p_property_id AND public.sf_company_saas_access_enabled(p.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this property.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'sf_revert_reservation_checkin' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.id=p_reservation_id AND public.sf_company_saas_access_enabled(r.company_id,auth.uid())) AND NOT public.is_platform_admin() THEN RAISE EXCEPTION ''Company SaaS access is disabled for this reservation.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'sf_get_employee_permissions' THEN
        E'  IF NOT public.is_platform_admin() AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=p_employee_id AND p.company_id=public.current_user_company_id() AND p.company_saas_access=true) THEN RAISE EXCEPTION ''Employee is outside the active company SaaS scope.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'sf_set_employee_permissions' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=p_employee_id AND p.company_id=public.current_user_company_id() AND p.company_saas_access=true) THEN RAISE EXCEPTION ''Employee is outside the active company SaaS scope.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'sf_set_maintenance_employee_permissions' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=p_employee_id AND p.company_id=public.current_user_company_id() AND p.company_saas_access=true) THEN RAISE EXCEPTION ''Employee is outside the active company SaaS scope.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'hv_publish_company_property_to_homes' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.properties p WHERE p.id=p_property_id AND public.sf_company_saas_access_enabled(p.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this property.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'stayflow_company_lease_activate' THEN
        E'  IF NOT public.is_platform_admin() AND NOT EXISTS (SELECT 1 FROM public.long_term_contracts c WHERE c.id=p_contract_id AND public.sf_company_saas_access_enabled(c.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this contract.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'stayflow_company_lease_delete_draft' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.long_term_contracts c WHERE c.id=p_contract_id AND public.sf_company_saas_access_enabled(c.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this contract.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'stayflow_company_lease_terminate' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.long_term_contracts c WHERE c.id=p_contract_id AND public.sf_company_saas_access_enabled(c.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this contract.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'stayflow_delete_long_term_contract' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.long_term_contracts c WHERE c.id=p_contract_id AND public.sf_company_saas_access_enabled(c.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this contract.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'stayflow_recalculate_property_occupancy' THEN
        E'  IF NOT EXISTS (SELECT 1 FROM public.properties p WHERE p.id=p_property_id AND public.sf_company_saas_access_enabled(p.company_id,auth.uid())) THEN RAISE EXCEPTION ''Company SaaS access is disabled for this property.'' USING ERRCODE=''42501''; END IF;'
      WHEN 'stayflow_create_notification' THEN
        E'  IF auth.uid() IS NOT NULL AND NOT public.sf_company_saas_access_enabled(p_company_id,auth.uid()) AND NOT public.is_platform_admin() THEN RAISE EXCEPTION ''Company SaaS access is disabled for this company.'' USING ERRCODE=''42501''; END IF;'
      ELSE NULL
    END;

    IF v_guard IS NULL THEN CONTINUE; END IF;
    v_definition:=r.definition;
    v_definition:=regexp_replace(v_definition,E'\r?\nbegin\r?\n',E'\nBEGIN\n'||v_guard||E'\n','i');
    IF v_definition=r.definition THEN
      RAISE EXCEPTION 'Could not safely add SaaS access guard to function %',r.proname;
    END IF;
    EXECUTE v_definition;
  END LOOP;
END;
$function_guards$;

-- Employee lookups and system-generated housekeeping assignments must exclude former company members.
DO $profile_filter$
DECLARE
  r record;
  v_definition text;
BEGIN
  FOR r IN
    SELECT p.oid,p.proname,pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prokind='f'
      AND p.proname=ANY(ARRAY[
        'sf_exp_create_expense','sf_exp_record_ledger_entry',
        'sf_internal_chat_create_conversation',
        'sf_internal_chat_search_colleagues',
        'sf_internal_chat_search_colleagues_with_avatars',
        'stayflow_create_housekeeping_task_on_checkout',
        'stayflow_validate_reservation_property',
        'company_lease_validate_payment',
        'stayflow_task_comment_notification',
        'stayflow_task_notification',
        'stayflow_validate_task_comment_company',
        'stayflow_process_company_lease_reminders',
        'stayflow_create_notification'
      ])
  LOOP
    v_definition:=r.definition;
    v_definition:=replace(v_definition,'p.is_active = true','p.is_active = true AND p.company_saas_access = true');
    v_definition:=replace(v_definition,'p.is_active=true','p.is_active=true AND p.company_saas_access=true');
    v_definition:=replace(v_definition,'p.is_active = TRUE','p.is_active = TRUE AND p.company_saas_access = TRUE');
    v_definition:=replace(v_definition,'p.is_active=TRUE','p.is_active=TRUE AND p.company_saas_access=TRUE');
    v_definition:=replace(v_definition,'pr.is_active = TRUE','pr.is_active = TRUE AND pr.company_saas_access = TRUE');
    v_definition:=replace(v_definition,'pr.is_active=TRUE','pr.is_active=TRUE AND pr.company_saas_access=TRUE');
    EXECUTE v_definition;
  END LOOP;
END;
$profile_filter$;

DO $notification_recipient_guard$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='stayflow_create_notification'
    AND p.prokind='f'
  LIMIT 1;

  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'stayflow_create_notification function was not found';
  END IF;

  v_definition:=regexp_replace(
    v_definition,
    E'\\r?\\nbegin\\r?\\n',
    E'\nBEGIN\n  IF p_recipient_user_id IS NOT NULL AND EXISTS (\n    SELECT 1 FROM public.profiles recipient\n    WHERE recipient.id=p_recipient_user_id\n      AND recipient.company_id=p_company_id\n      AND recipient.is_active=true\n      AND recipient.company_saas_access=false\n      AND coalesce(recipient.is_platform_admin,false)=false\n  ) THEN\n    RETURN NULL;\n  END IF;\n',
    'i'
  );

  EXECUTE v_definition;
END;
$notification_recipient_guard$;

CREATE OR REPLACE FUNCTION public.stayflow_validate_task_company()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.property_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.properties p
    WHERE p.id=NEW.property_id AND p.company_id=NEW.company_id
  ) THEN
    RAISE EXCEPTION 'The selected property does not belong to this company';
  END IF;

  IF NEW.assigned_to IS NOT NULL
     AND (TG_OP='INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
       WHERE p.id=NEW.assigned_to AND p.company_id=NEW.company_id
         AND p.is_active=true AND p.company_saas_access=true
     ) THEN
    RAISE EXCEPTION 'The assignee must have active SaaS access to this company';
  END IF;

  IF NEW.created_by IS NOT NULL
     AND (TG_OP='INSERT' OR NEW.created_by IS DISTINCT FROM OLD.created_by)
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
       WHERE p.id=NEW.created_by AND p.is_active=true
         AND p.company_id=NEW.company_id AND p.company_saas_access=true
     )
     AND NOT (
       public.is_platform_admin()
       AND NEW.created_by=(SELECT auth.uid())
     ) THEN
    RAISE EXCEPTION 'The task creator must have active SaaS access to this company or be a Platform Admin';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.stayflow_refresh_property_occupancy()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
  v_is_platform_admin boolean;
  v_company_saas_access boolean;
  v_property_id uuid;
  v_count integer:=0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;

  SELECT p.company_id,coalesce(p.is_platform_admin,false),coalesce(p.company_saas_access,false)
  INTO v_company_id,v_is_platform_admin,v_company_saas_access
  FROM public.profiles p
  WHERE p.id=auth.uid() AND p.is_active=true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active user profile not found' USING ERRCODE='42501';
  END IF;

  IF v_is_platform_admin THEN
    FOR v_property_id IN SELECT p.id FROM public.properties p
    LOOP
      PERFORM private.sf_recalculate_property_occupancy_audited(v_property_id,'system',auth.uid());
      v_count:=v_count+1;
    END LOOP;
  ELSE
    IF v_company_id IS NULL OR NOT v_company_saas_access
       OR public.current_user_company_id() IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'Company SaaS access is disabled for this account.' USING ERRCODE='42501';
    END IF;

    FOR v_property_id IN
      SELECT p.id FROM public.properties p WHERE p.company_id=v_company_id
    LOOP
      PERFORM private.sf_recalculate_property_occupancy_audited(v_property_id,'system',auth.uid());
      v_count:=v_count+1;
    END LOOP;
  END IF;

  RETURN v_count;
END;
$function$;

ALTER POLICY "Company members view guest documents"
ON storage.objects
USING (
  bucket_id='guest-documents'
  AND (storage.foldername(name))[1]=(
    SELECT p.company_id::text
    FROM public.profiles p
    WHERE p.id=auth.uid() AND p.is_active=true AND p.company_saas_access=true
  )
);

ALTER POLICY "Company members upload guest documents"
ON storage.objects
WITH CHECK (
  bucket_id='guest-documents'
  AND (storage.foldername(name))[1]=(
    SELECT p.company_id::text
    FROM public.profiles p
    WHERE p.id=auth.uid() AND p.is_active=true AND p.company_saas_access=true
  )
);

ALTER POLICY "Company members update guest documents"
ON storage.objects
USING (
  bucket_id='guest-documents'
  AND (storage.foldername(name))[1]=(
    SELECT p.company_id::text
    FROM public.profiles p
    WHERE p.id=auth.uid() AND p.is_active=true AND p.company_saas_access=true
  )
)
WITH CHECK (
  bucket_id='guest-documents'
  AND (storage.foldername(name))[1]=(
    SELECT p.company_id::text
    FROM public.profiles p
    WHERE p.id=auth.uid() AND p.is_active=true AND p.company_saas_access=true
  )
);

ALTER POLICY "Company members delete guest documents"
ON storage.objects
USING (
  bucket_id='guest-documents'
  AND (storage.foldername(name))[1]=(
    SELECT p.company_id::text
    FROM public.profiles p
    WHERE p.id=auth.uid() AND p.is_active=true AND p.company_saas_access=true
  )
);

DO $marketplace_company_conversion_guard$
DECLARE
  v_definition text;
  v_updated text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_definition
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='hv_approve_company_host'
    AND p.prokind='f'
  LIMIT 1;
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'hv_approve_company_host function was not found';
  END IF;
  v_updated:=replace(
    v_definition,
    E'  if v_actor is null then\n    raise exception ''Authentication required'' using errcode = ''42501'';\n  end if;\n',
    E'  if v_actor is null then\n    raise exception ''Authentication required'' using errcode = ''42501'';\n  end if;\n\n  if exists (select 1 from public.company_account_conversions c where c.company_id=p_company_id and c.status=''completed'') then\n    raise exception ''Company Host access cannot be reactivated after a company conversion.'' using errcode = ''42501'';\n  end if;\n'
  );
  IF v_updated=v_definition THEN
    RAISE EXCEPTION 'Could not add conversion guard to hv_approve_company_host';
  END IF;
  EXECUTE v_updated;

  SELECT pg_get_functiondef(p.oid) INTO v_definition
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='hv_host_dashboard_overview'
    AND p.prokind='f'
  LIMIT 1;
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'hv_host_dashboard_overview function was not found';
  END IF;
  v_updated:=replace(
    v_definition,
    '  v_profile_active boolean := false;',
    E'  v_profile_active boolean := false;\n  v_company_saas_access boolean := false;'
  );
  v_updated:=replace(
    v_updated,
    E'select p.company_id, p.role, p.is_active\n    into v_company_id, v_role, v_profile_active',
    E'select p.company_id, p.role, p.is_active, p.company_saas_access\n    into v_company_id, v_role, v_profile_active, v_company_saas_access'
  );
  v_updated:=replace(
    v_updated,
    E'if v_company_id is not null and v_profile_active is true\n     and v_role in (''owner'',''admin'') then',
    E'if v_company_id is not null and v_profile_active is true\n     and v_company_saas_access is true\n     and v_role in (''owner'',''admin'') then'
  );
  v_updated:=replace(
    v_updated,
    '  ) into v_individual_active;',
    E'  ) into v_individual_active;\n  v_individual_active := v_profile_active AND v_individual_active;'
  );
  v_updated:=replace(
    v_updated,
    '  ) into v_cohost_active;',
    E'  ) into v_cohost_active;\n  v_cohost_active := v_profile_active AND v_cohost_active;'
  );
  IF v_updated=v_definition
     OR position('v_company_saas_access boolean' in v_updated)=0
     OR position('v_individual_active := v_profile_active' in v_updated)=0
     OR position('v_cohost_active := v_profile_active' in v_updated)=0 THEN
    RAISE EXCEPTION 'Could not safely add individual and company access checks to hv_host_dashboard_overview';
  END IF;
  EXECUTE v_updated;
END;
$marketplace_company_conversion_guard$;


-- Converted Individual SaaS owners retain operational access to transferred
-- properties and their child records while company_id remains for historical
-- reservation and audit relationships.
CREATE OR REPLACE FUNCTION public.sf_pm_is_converted_personal_property(
  p_property_id uuid,
  p_company_id uuid,
  p_billing_account_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p_property_id IS NOT NULL
    AND p_company_id IS NOT NULL
    AND p_billing_account_id IS NOT NULL
    AND p_billing_account_id=private.sf_pm_personal_account_id()
    AND EXISTS (
      SELECT 1
      FROM public.company_account_conversions c
      WHERE c.company_id=p_company_id
        AND c.recipient_user_id=auth.uid()
        AND c.target_billing_account_id=p_billing_account_id
        AND c.conversion_type='individual_saas'
        AND c.status='completed'
    )
    AND EXISTS (
      SELECT 1
      FROM public.profiles profile
      WHERE profile.id=auth.uid()
        AND profile.company_id=p_company_id
        AND profile.is_active=true
        AND profile.company_saas_access=false
    )
    AND EXISTS (
      SELECT 1
      FROM public.properties p
      WHERE p.id=p_property_id
        AND p.company_id=p_company_id
        AND p.billing_account_id=p_billing_account_id
    );
$function$;

REVOKE ALL ON FUNCTION public.sf_pm_is_converted_personal_property(uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sf_pm_is_converted_personal_property(uuid,uuid,uuid) TO authenticated;

DO $converted_property_policies$
DECLARE
  t text;
  v_tables text[]:=ARRAY[
    'property_amenities','property_beds','property_details',
    'property_inventory','property_locations','property_media','property_utilities'
  ];
BEGIN
  DROP POLICY IF EXISTS sf_pm_converted_personal_select ON public.properties;
  DROP POLICY IF EXISTS sf_pm_converted_personal_update ON public.properties;
  DROP POLICY IF EXISTS sf_pm_converted_personal_delete ON public.properties;

  CREATE POLICY sf_pm_converted_personal_select ON public.properties
    FOR SELECT TO authenticated
    USING (public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id));
  CREATE POLICY sf_pm_converted_personal_update ON public.properties
    FOR UPDATE TO authenticated
    USING (public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id))
    WITH CHECK (public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id));
  CREATE POLICY sf_pm_converted_personal_delete ON public.properties
    FOR DELETE TO authenticated
    USING (public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id));

  FOREACH t IN ARRAY v_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS sf_pm_converted_personal_select ON public.%I',t);
    EXECUTE format('DROP POLICY IF EXISTS sf_pm_converted_personal_insert ON public.%I',t);
    EXECUTE format('DROP POLICY IF EXISTS sf_pm_converted_personal_update ON public.%I',t);
    EXECUTE format('DROP POLICY IF EXISTS sf_pm_converted_personal_delete ON public.%I',t);

    EXECUTE format(
      'CREATE POLICY sf_pm_converted_personal_select ON public.%I FOR SELECT TO authenticated USING (public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t);
    EXECUTE format(
      'CREATE POLICY sf_pm_converted_personal_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t);
    EXECUTE format(
      'CREATE POLICY sf_pm_converted_personal_update ON public.%I FOR UPDATE TO authenticated USING (public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id)) WITH CHECK (public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t);
    EXECUTE format(
      'CREATE POLICY sf_pm_converted_personal_delete ON public.%I FOR DELETE TO authenticated USING (public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t);
  END LOOP;
END;
$converted_property_policies$;

-- Restrictive permission policies also need the converted-personal exception;
-- permissive policies alone cannot override a restrictive Company SaaS check.
ALTER POLICY sf_perm_select ON public.properties
USING (
  (company_id IS NULL)
  OR sf_has_company_permission(company_id,(SELECT auth.uid()),'properties','view')
  OR public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id)
);
ALTER POLICY sf_perm_update ON public.properties
USING (
  (company_id IS NULL)
  OR sf_has_company_permission(company_id,(SELECT auth.uid()),'properties','edit')
  OR public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id)
)
WITH CHECK (
  (company_id IS NULL)
  OR sf_has_company_permission(company_id,(SELECT auth.uid()),'properties','edit')
  OR public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id)
);
ALTER POLICY sf_perm_delete ON public.properties
USING (
  (company_id IS NULL)
  OR sf_has_company_permission(company_id,(SELECT auth.uid()),'properties','delete')
  OR public.sf_pm_is_converted_personal_property(id,company_id,billing_account_id)
);

DO $converted_child_restrictive_policies$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'property_amenities','property_beds','property_details',
    'property_inventory','property_locations','property_media','property_utilities'
  ] LOOP
    EXECUTE format(
      'ALTER POLICY sf_perm_select ON public.%I USING ((company_id IS NULL AND billing_account_id=(SELECT private.sf_pm_personal_account_id())) OR sf_has_company_permission(company_id,(SELECT auth.uid()),''properties'',''view'') OR public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t
    );
    EXECUTE format(
      'ALTER POLICY sf_perm_insert ON public.%I WITH CHECK ((company_id IS NULL AND billing_account_id=(SELECT private.sf_pm_personal_account_id())) OR sf_has_company_permission(company_id,(SELECT auth.uid()),''properties'',''edit'') OR public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t
    );
    EXECUTE format(
      'ALTER POLICY sf_perm_update ON public.%I USING ((company_id IS NULL AND billing_account_id=(SELECT private.sf_pm_personal_account_id())) OR sf_has_company_permission(company_id,(SELECT auth.uid()),''properties'',''edit'') OR public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id)) WITH CHECK ((company_id IS NULL AND billing_account_id=(SELECT private.sf_pm_personal_account_id())) OR sf_has_company_permission(company_id,(SELECT auth.uid()),''properties'',''edit'') OR public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t
    );
    EXECUTE format(
      'ALTER POLICY sf_perm_delete ON public.%I USING ((company_id IS NULL AND billing_account_id=(SELECT private.sf_pm_personal_account_id())) OR sf_has_company_permission(company_id,(SELECT auth.uid()),''properties'',''delete'') OR public.sf_pm_is_converted_personal_property(property_id,company_id,billing_account_id))',t
    );
  END LOOP;
END;
$converted_child_restrictive_policies$;

-- Existing image objects keep their company/property storage path. Access is
-- granted only to the converted Individual SaaS owner of that exact property.
DROP POLICY IF EXISTS sf_pm_converted_personal_property_media_select ON storage.objects;
DROP POLICY IF EXISTS sf_pm_converted_personal_property_media_insert ON storage.objects;
DROP POLICY IF EXISTS sf_pm_converted_personal_property_media_update ON storage.objects;
DROP POLICY IF EXISTS sf_pm_converted_personal_property_media_delete ON storage.objects;

CREATE POLICY sf_pm_converted_personal_property_media_select
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id='property-media'
  AND array_length(storage.foldername(name),1)=2
  AND public.sf_pm_is_converted_personal_property(
    (storage.foldername(name))[2]::uuid,
    (storage.foldername(name))[1]::uuid,
    private.sf_pm_personal_account_id()
  )
);
CREATE POLICY sf_pm_converted_personal_property_media_insert
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='property-media'
  AND array_length(storage.foldername(name),1)=2
  AND public.sf_pm_is_converted_personal_property(
    (storage.foldername(name))[2]::uuid,
    (storage.foldername(name))[1]::uuid,
    private.sf_pm_personal_account_id()
  )
);
CREATE POLICY sf_pm_converted_personal_property_media_update
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id='property-media'
  AND array_length(storage.foldername(name),1)=2
  AND public.sf_pm_is_converted_personal_property(
    (storage.foldername(name))[2]::uuid,
    (storage.foldername(name))[1]::uuid,
    private.sf_pm_personal_account_id()
  )
)
WITH CHECK (
  bucket_id='property-media'
  AND array_length(storage.foldername(name),1)=2
  AND public.sf_pm_is_converted_personal_property(
    (storage.foldername(name))[2]::uuid,
    (storage.foldername(name))[1]::uuid,
    private.sf_pm_personal_account_id()
  )
);
CREATE POLICY sf_pm_converted_personal_property_media_delete
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id='property-media'
  AND array_length(storage.foldername(name),1)=2
  AND public.sf_pm_is_converted_personal_property(
    (storage.foldername(name))[2]::uuid,
    (storage.foldername(name))[1]::uuid,
    private.sf_pm_personal_account_id()
  )
);

REVOKE ALL ON FUNCTION public.sf_company_saas_access_enabled(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.sf_company_saas_access_enabled(uuid,uuid) TO authenticated;
