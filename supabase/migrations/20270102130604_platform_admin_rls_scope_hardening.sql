-- Restrict platform-wide profile and company audit reads to active, assigned platform staff.
BEGIN;

DROP POLICY IF EXISTS "Super admin reads all profiles" ON public.profiles;
CREATE POLICY "Platform staff reads all profiles"
ON public.profiles
FOR SELECT
TO authenticated
USING (
  private.is_platform_staff(ARRAY['platform_owner'::text, 'platform_super_admin'::text])
);

DROP POLICY IF EXISTS platform_company_audit_logs_admin_read ON public.platform_company_audit_logs;
CREATE POLICY platform_company_audit_logs_admin_read
ON public.platform_company_audit_logs
FOR SELECT
TO authenticated
USING (
  private.is_platform_staff(ARRAY['platform_owner'::text, 'platform_super_admin'::text])
);

COMMIT;
