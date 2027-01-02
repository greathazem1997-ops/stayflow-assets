-- Hostavation Production security hardening: platform staff authorization
-- Keeps public marketplace endpoints unchanged. Restricts owner-only administrative
-- mutations to active platform_owner staff and makes permission checks honor staff
-- revocation and active profile state.

BEGIN;

CREATE OR REPLACE FUNCTION private.is_platform_staff(
  p_roles text[] DEFAULT ARRAY['platform_owner'::text, 'platform_super_admin'::text]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM private.platform_staff_roles r
    JOIN public.profiles p ON p.id = r.user_id
    WHERE r.user_id = (SELECT auth.uid())
      AND r.revoked_at IS NULL
      AND r.staff_role = ANY (p_roles)
      AND p.is_active = true
      AND p.is_platform_admin = true
  );
$function$;

CREATE OR REPLACE FUNCTION public.hv_has_admin_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.is_active = true
      AND p.is_platform_admin = true
      AND private.is_platform_staff(ARRAY['platform_owner'::text, 'platform_super_admin'::text])
      AND (
        EXISTS (
          SELECT 1
          FROM public.hv_user_admin_permissions up
          WHERE up.user_id = p.id
            AND up.permission_code = p_permission
        )
        OR EXISTS (
          SELECT 1
          FROM private.platform_staff_roles sr
          JOIN private.platform_staff_role_permissions rp
            ON rp.staff_role = sr.staff_role
          WHERE sr.user_id = p.id
            AND sr.revoked_at IS NULL
            AND rp.permission_code = p_permission
        )
      )
  );
$function$;

-- Owner-only controls. Preserve the existing function bodies and business logic;
-- replace only the old broad "is_platform_admin" authorization predicate.
DO $migration$
DECLARE
  v_signature regprocedure;
  v_definition text;
  v_updated text;
  v_count integer := 0;
  v_signatures regprocedure[] := ARRAY[
    'public.platform_admin_update_company(uuid,text,text,text,text,boolean)'::regprocedure,
    'public.platform_admin_update_employee_role(uuid,text)'::regprocedure,
    'public.platform_admin_prepare_company_conversion(uuid,uuid,text)'::regprocedure,
    'public.platform_admin_finalize_company_conversion(uuid)'::regprocedure,
    'public.sf_billing_admin_grant_complimentary(uuid,text)'::regprocedure,
    'public.sf_billing_admin_release_paid_checkout(uuid,text)'::regprocedure
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_signatures LOOP
    v_definition := pg_catalog.pg_get_functiondef(v_signature);
    v_updated := v_definition;

    v_updated := pg_catalog.replace(
      v_updated,
      'p.is_platform_admin = true',
      'private.is_platform_staff(ARRAY[''platform_owner''::text])'
    );
    v_updated := pg_catalog.replace(
      v_updated,
      'p.is_platform_admin=true',
      'private.is_platform_staff(ARRAY[''platform_owner''::text])'
    );
    v_updated := pg_catalog.replace(
      v_updated,
      'is_active AND is_platform_admin',
      'is_active AND private.is_platform_staff(ARRAY[''platform_owner''::text])'
    );

    IF v_updated = v_definition THEN
      IF pg_catalog.position('private.is_platform_staff(ARRAY[''platform_owner''::text])' in v_definition) = 0 THEN
        RAISE EXCEPTION 'Expected authorization predicate was not found in %; aborting migration.', v_signature;
      END IF;
    ELSE
      EXECUTE v_updated;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  IF v_count <> 6 THEN
    RAISE EXCEPTION 'Expected 6 owner-only functions to be hardened; updated %.', v_count;
  END IF;
END;
$migration$;

COMMIT;
