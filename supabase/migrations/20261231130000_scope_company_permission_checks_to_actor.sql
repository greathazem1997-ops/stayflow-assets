-- Platform permission helper: prevent authenticated callers from probing
-- another user's company permissions. Existing RLS policies and RPCs call this
-- helper with auth.uid(), so legitimate self-checks remain unchanged.
CREATE OR REPLACE FUNCTION public.sf_has_company_permission(
  p_company_id uuid,
  p_user_id uuid,
  p_module text,
  p_action text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND p_user_id = (SELECT auth.uid())
    AND (
      EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.companies c
          ON c.id = p.company_id
         AND c.is_active = true
        WHERE p.id = p_user_id
          AND p.company_id = p_company_id
          AND p.is_active = true
          AND p.company_saas_access = true
          AND (p.role IN ('owner', 'admin') OR p.is_super_admin = true)
      )
      OR EXISTS (
        SELECT 1
        FROM public.company_user_permissions cup
        JOIN public.permission_catalog pc ON pc.id = cup.permission_id
        JOIN public.profiles p
          ON p.id = cup.user_id
         AND p.company_id = cup.company_id
         AND p.is_active = true
         AND p.company_saas_access = true
        JOIN public.companies c
          ON c.id = cup.company_id
         AND c.is_active = true
        WHERE cup.company_id = p_company_id
          AND cup.user_id = p_user_id
          AND p.role = 'employee'
          AND COALESCE(p.is_super_admin, false) = false
          AND pc.module_key = p_module
          AND pc.action_key = p_action
          AND pc.is_active = true
          AND cup.is_allowed = true
      )
    );
$function$;

COMMENT ON FUNCTION public.sf_has_company_permission(uuid,uuid,text,text)
IS 'Checks company permissions for the authenticated user only; prevents cross-user permission probing.';

-- is_platform_admin() is an authenticated policy helper, not a public API.
-- Keep it available to signed-in users for existing RLS policies, but not anon.
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- These are trigger-only SECURITY DEFINER functions. Do not expose direct
-- invocation to anon; retain execution for authenticated/service operations.
REVOKE ALL ON FUNCTION public.hv_sync_homes_booking_to_saas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hv_sync_homes_booking_to_saas() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.sf_ensure_ota_reservation_deposit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sf_ensure_ota_reservation_deposit() TO authenticated, service_role;
