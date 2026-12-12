-- StayFlow Expenses: enforce active-company and platform-admin authorization.
-- Intended for Staging first. Do not apply to Production without separate approval.
BEGIN;

CREATE OR REPLACE FUNCTION public.sf_exp_current_company_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
BEGIN
  SELECT p.company_id
    INTO v_company_id
    FROM public.profiles p
    JOIN public.companies c
      ON c.id = p.company_id
   WHERE p.id = auth.uid()
     AND p.is_active = true
     AND c.is_active = true;

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Insufficient permissions.';
  END IF;

  RETURN v_company_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sf_exp_authorize(p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
  v_role text;
  v_is_platform_admin boolean;
BEGIN
  SELECT p.company_id, p.role, p.is_platform_admin
    INTO v_company_id, v_role, v_is_platform_admin
    FROM public.profiles p
    JOIN public.companies c
      ON c.id = p.company_id
   WHERE p.id = auth.uid()
     AND p.is_active = true
     AND c.is_active = true;

  IF v_company_id IS NULL
     OR p_company_id IS NULL
     OR p_company_id IS DISTINCT FROM v_company_id
     OR v_is_platform_admin IS DISTINCT FROM false
     OR v_role IS NULL
     OR v_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Insufficient permissions.';
  END IF;
END;
$function$;

-- These SECURITY DEFINER helpers are internal implementation details.
-- Browser-facing roles must not be able to invoke them directly.
REVOKE ALL ON FUNCTION public.sf_exp_current_company_id()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sf_exp_authorize(uuid)
  FROM PUBLIC, anon, authenticated;

COMMIT;
