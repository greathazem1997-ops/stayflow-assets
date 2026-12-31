-- Hostavation Platform RBAC foundation (additive, legacy-compatible).
-- Does not rewrite or delete legacy platform_staff_roles or permission grants.

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.platform_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_key text NOT NULL UNIQUE,
  role_name text NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  is_owner_only boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_roles_key_format CHECK (role_key ~ '^[a-z][a-z0-9_]{2,63}$')
);

CREATE TABLE IF NOT EXISTS private.platform_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permission_code text NOT NULL UNIQUE,
  module_key text NOT NULL,
  action_key text NOT NULL,
  description text NOT NULL,
  is_protected boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_permissions_code_format CHECK (permission_code ~ '^[a-z][a-z0-9_]{2,95}$'),
  CONSTRAINT platform_permissions_module_action_unique UNIQUE(module_key, action_key)
);

CREATE TABLE IF NOT EXISTS private.platform_role_permissions (
  role_id uuid NOT NULL REFERENCES private.platform_roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES private.platform_permissions(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS private.platform_staff_role_assignments (
  assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES private.platform_roles(id) ON DELETE RESTRICT,
  granted_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  reason text,
  CONSTRAINT platform_staff_assignment_revocation CHECK (
    (revoked_at IS NULL AND revoked_by IS NULL) OR revoked_at IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_staff_one_active_role_per_user
  ON private.platform_staff_role_assignments(user_id, role_id)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS platform_staff_assignments_user_active_idx
  ON private.platform_staff_role_assignments(user_id, revoked_at);
CREATE INDEX IF NOT EXISTS platform_role_permissions_permission_idx
  ON private.platform_role_permissions(permission_id, role_id);

CREATE TABLE IF NOT EXISTS private.platform_staff_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  role_key text,
  permission_code text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_staff_audit_logs_created_idx
  ON private.platform_staff_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS platform_staff_audit_logs_target_idx
  ON private.platform_staff_audit_logs(target_user_id, created_at DESC);

ALTER TABLE private.platform_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.platform_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.platform_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.platform_staff_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.platform_staff_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.platform_roles, private.platform_permissions,
  private.platform_role_permissions, private.platform_staff_role_assignments,
  private.platform_staff_audit_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE private.platform_staff_audit_logs_id_seq FROM PUBLIC, anon, authenticated;

INSERT INTO private.platform_roles(role_key, role_name, description, is_system, is_owner_only)
VALUES
 ('platform_owner','Platform Owner','Full platform authority, including protected security and ownership controls.',true,true),
 ('platform_super_admin','Platform Super Admin','Broad platform administration excluding owner-only protected controls.',true,false),
 ('platform_admin','Platform Admin','Platform operations according to explicitly assigned permissions.',true,false),
 ('marketplace_moderator','Marketplace Moderator','Marketplace listings, hosts, reviews and moderation.',true,false),
 ('support_agent','Support Agent','Customer support workflows with audited access to booking details.',true,false),
 ('legacy_permission_bridge','Legacy Permission Bridge','Temporary compatibility role for existing direct platform permission grants.',true,false)
ON CONFLICT(role_key) DO UPDATE SET role_name=EXCLUDED.role_name, description=EXCLUDED.description;

INSERT INTO private.platform_permissions(permission_code,module_key,action_key,description,is_protected)
VALUES
 ('dashboard_view','dashboard','view','View platform dashboard.',false),
 ('dashboard_export','dashboard','export','Export platform dashboard data.',false),
 ('companies_view','companies','view','View companies.',false),
 ('companies_create','companies','create','Create companies.',false),
 ('companies_edit','companies','edit','Edit company profiles.',false),
 ('companies_suspend','companies','suspend','Suspend or reactivate companies.',false),
 ('company_conversions_manage','company_conversions','manage','Prepare and finalize company-to-individual account conversions.',false),
 ('company_users_manage','company_users','manage','Change company employee roles through platform administration.',false),
 ('users_view','users','view','View platform users.',false),
 ('users_edit','users','edit','Edit platform user profiles.',false),
 ('users_activate','users','activate','Activate platform users.',false),
 ('users_suspend','users','suspend','Suspend platform users.',false),
 ('saas_view','saas','view','View SaaS plans and subscriptions.',false),
 ('saas_manage_plans','saas','manage_plans','Manage SaaS plans.',false),
 ('saas_manage_subscriptions','saas','manage_subscriptions','Manage SaaS subscriptions.',false),
 ('marketplace_view','marketplace','view','View marketplace operations.',false),
 ('marketplace_moderate','marketplace','moderate','Moderate marketplace content.',false),
 ('marketplace_approve','marketplace','approve','Approve marketplace listings and hosts.',false),
 ('marketplace_reject','marketplace','reject','Reject marketplace listings and hosts.',false),
 ('hosts_view','hosts','view','View marketplace hosts.',false),
 ('hosts_edit','hosts','edit','Edit host records.',false),
 ('hosts_approve','hosts','approve','Approve marketplace host accounts.',false),
 ('hosts_suspend','hosts','suspend','Suspend marketplace hosts.',false),
 ('guests_view','guests','view','View marketplace guests.',false),
 ('guests_edit','guests','edit','Edit guest records.',false),
 ('bookings_view','bookings','view','View marketplace bookings.',false),
 ('bookings_manage','bookings','manage','Manage marketplace bookings.',false),
 ('bookings_cancel','bookings','cancel','Cancel marketplace bookings.',false),
 ('payments_view','payments','view','View marketplace payment records.',false),
 ('payments_review','payments','review','Review marketplace payments.',false),
 ('refunds_view','refunds','view','View refund requests.',false),
 ('refunds_approve','refunds','approve','Approve or reject refunds.',false),
 ('refunds_execute','refunds','execute','Execute approved refunds.',false),
 ('commissions_view','commissions','view','View commissions.',false),
 ('commissions_manage','commissions','manage','Manage commission rules.',false),
 ('payouts_view','payouts','view','View host payouts.',false),
 ('payouts_approve','payouts','approve','Approve or reject payouts.',false),
 ('payouts_execute','payouts','execute','Execute and settle payouts.',false),
 ('finance_reports_view','finance_reports','view','View platform financial reports.',false),
 ('finance_reports_export','finance_reports','export','Export platform financial reports.',false),
 ('support_view','support','view','View support tickets.',false),
 ('support_assign','support','assign','Assign support tickets.',false),
 ('support_reply','support','reply','Reply to support tickets.',false),
 ('support_resolve','support','resolve','Resolve support tickets.',false),
 ('support_booking_details_view','support','booking_details_view','View specific booking details for support; access must be audited.',false),
 ('operations_view','operations','view','View platform operations.',false),
 ('operations_manage','operations','manage','Manage platform operations.',false),
 ('analytics_view','analytics','view','View platform analytics.',false),
 ('analytics_export','analytics','export','Export platform analytics.',false),
 ('audit_logs_view','audit_logs','view','View immutable platform audit logs.',false),
 ('audit_logs_export','audit_logs','export','Export platform audit logs.',false),
 ('integrations_view','integrations','view','View integrations.',false),
 ('integrations_configure','integrations','configure','Configure platform integrations.',false),
 ('settings_view','settings','view','View platform settings.',false),
 ('settings_edit','settings','edit','Edit platform settings.',false),
 ('staff_view','staff','view','View platform staff and assignments.',false),
 ('staff_manage_roles','staff','manage_roles','Create and assign non-owner platform roles.',false),
 ('staff_manage_permissions','staff','manage_permissions','Manage non-protected role permissions.',false),
 ('staff_view_audit','staff','view_audit','View platform staff security audit.',false),
 ('owner_transfer','security','owner_transfer','Transfer platform ownership.',true),
 ('owner_create','security','owner_create','Create or appoint another platform owner.',true),
 ('owner_account_manage','security','owner_account_manage','Modify or disable the platform owner.',true),
 ('protected_permissions_manage','security','protected_permissions_manage','Grant or alter protected permissions.',true),
 ('security_controls_manage','security','security_controls_manage','Change core platform security controls.',true),
 ('audit_logs_tamper','security','audit_logs_tamper','Modify or delete immutable audit logs.',true)
  ,('companies_convert','companies','convert','Prepare and finalize controlled company account conversions.',false)
  ,('manage_bookings','bookings','legacy_manage','Legacy-compatible marketplace booking management.',false)
  ,('approve_refunds','refunds','legacy_approve','Legacy-compatible refund approval.',false)
  ,('approve_payouts','payouts','legacy_approve','Legacy-compatible payout approval.',false)
  ,('execute_payouts','payouts','legacy_execute','Legacy-compatible payout execution.',false)
  ,('manage_commissions','commissions','legacy_manage','Legacy-compatible commission management.',false)
  ,('manage_tax_rules','settings','legacy_manage_tax','Legacy-compatible tax and fee rule management.',false)
  ,('view_financial_reports','finance_reports','legacy_view','Legacy-compatible financial report viewing.',false)
  ,('manage_listings_review','marketplace','legacy_review','Legacy-compatible listing review and moderation.',false)
  ,('support_view_booking_details','support','legacy_view_booking_details','Legacy-compatible audited booking-detail access for support.',false)
  ,('support_manage_tickets','support','legacy_manage_tickets','Legacy-compatible support ticket management.',false)
ON CONFLICT(permission_code) DO UPDATE SET
 module_key=EXCLUDED.module_key, action_key=EXCLUDED.action_key,
 description=EXCLUDED.description, is_protected=EXCLUDED.is_protected;

-- Baseline role grants. Platform Super Admin intentionally excludes protected
-- security permissions and financial execution/approval permissions.
INSERT INTO private.platform_role_permissions(role_id,permission_id)
SELECT r.id,p.id
FROM private.platform_roles r
JOIN private.platform_permissions p ON
 (r.role_key='platform_owner')
 OR (r.role_key='platform_super_admin' AND p.is_protected=false
     AND p.permission_code NOT IN ('payouts_execute','refunds_execute','refunds_approve','payouts_approve','commissions_manage','execute_payouts','approve_refunds','approve_payouts','manage_commissions','manage_tax_rules'))
 OR (r.role_key='platform_admin' AND p.permission_code IN (
   'dashboard_view','companies_view','companies_create','companies_edit','company_conversions_manage','company_users_manage','users_view','users_edit',
   'saas_view','saas_manage_subscriptions','marketplace_view','marketplace_moderate','marketplace_approve','marketplace_reject','hosts_view','hosts_edit','hosts_approve','hosts_suspend',
   'guests_view','bookings_view','payments_view','payments_review','finance_reports_view',
   'support_view','support_assign','support_reply','support_resolve','operations_view',
   'analytics_view','audit_logs_view','integrations_view','settings_view'
 ))
 OR (r.role_key='marketplace_moderator' AND p.permission_code IN (
   'marketplace_view','marketplace_moderate','marketplace_approve',
   'marketplace_reject','hosts_view','hosts_edit','hosts_approve','guests_view','bookings_view',
   'support_view_booking_details'
 ))
 OR (r.role_key='support_agent' AND p.permission_code IN (
   'support_view','support_assign','support_reply','support_resolve',
   'support_booking_details_view'
 ))
  OR (r.role_key='platform_admin' AND p.permission_code IN (
    'manage_bookings','manage_listings_review','support_view_booking_details','support_manage_tickets'
  ))
  OR (r.role_key='marketplace_moderator' AND p.permission_code IN ('manage_listings_review'))
  OR (r.role_key='support_agent' AND p.permission_code IN ('support_manage_tickets','support_view_booking_details'))
ON CONFLICT DO NOTHING;

-- Backfill current staff assignments without modifying the legacy source table.
INSERT INTO private.platform_staff_role_assignments(user_id,role_id,granted_by,granted_at,reason)
SELECT old.user_id,r.id,old.granted_by,old.granted_at,coalesce(old.reason,'Migrated from legacy platform_staff_roles')
FROM private.platform_staff_roles old
JOIN private.platform_roles r ON r.role_key=old.staff_role
WHERE old.revoked_at IS NULL
ON CONFLICT DO NOTHING;

-- Migrate each user's legacy direct grants into a dedicated, isolated compatibility role.
-- This preserves exact user-level permissions while allowing role revocation to remove them.
INSERT INTO private.platform_roles(role_key,role_name,description,is_system,is_active,is_owner_only,created_by)
SELECT 'legacy_user_'||replace(up.user_id::text,'-',''),
       'Migrated legacy permissions',
       'Per-user compatibility role created from legacy direct platform permission grants.',
       false,true,false,(array_agg(up.granted_by ORDER BY up.granted_at))[1]
FROM public.hv_user_admin_permissions up
JOIN public.profiles profile ON profile.id=up.user_id AND profile.is_active=true
GROUP BY up.user_id
ON CONFLICT(role_key) DO NOTHING;

INSERT INTO private.platform_role_permissions(role_id,permission_id)
SELECT r.id,p.id
FROM public.hv_user_admin_permissions up
JOIN private.platform_roles r ON r.role_key='legacy_user_'||replace(up.user_id::text,'-','')
JOIN private.platform_permissions p ON p.permission_code=up.permission_code AND p.is_active=true
WHERE p.is_protected=false
ON CONFLICT DO NOTHING;

INSERT INTO private.platform_staff_role_assignments(user_id,role_id,granted_by,granted_at,reason)
SELECT up.user_id,r.id,(array_agg(up.granted_by ORDER BY up.granted_at))[1],min(up.granted_at),
       'Migrated from individual legacy platform permissions'
FROM public.hv_user_admin_permissions up
JOIN private.platform_roles r ON r.role_key='legacy_user_'||replace(up.user_id::text,'-','')
JOIN public.profiles profile ON profile.id=up.user_id AND profile.is_active=true
GROUP BY up.user_id,r.id
ON CONFLICT DO NOTHING;

-- The legacy table is retained as a rollback snapshot only; runtime authorization
-- reads the dedicated role assignment and permission tables exclusively.

CREATE OR REPLACE FUNCTION public.hv_has_platform_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
    JOIN private.platform_role_permissions rp ON rp.role_id=r.id
    JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
    JOIN public.profiles profile ON profile.id=a.user_id AND profile.is_active=true
    WHERE a.user_id=(SELECT auth.uid())
      AND a.revoked_at IS NULL
      AND p.permission_code=p_permission
      AND (NOT p.is_protected OR r.role_key='platform_owner')
  );
$function$;

REVOKE ALL ON FUNCTION public.hv_has_platform_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hv_has_platform_permission(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.hv_user_has_platform_permission(p_user_id uuid,p_permission text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id=p_user_id AND profile.is_active=true
  ) AND (
    EXISTS (
      SELECT 1 FROM private.platform_staff_role_assignments a
      JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
      JOIN private.platform_role_permissions rp ON rp.role_id=r.id
      JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
      WHERE a.user_id=p_user_id AND a.revoked_at IS NULL
        AND p.permission_code = ANY (
          CASE p_permission
            WHEN 'payouts_approve' THEN ARRAY['payouts_approve','approve_payouts']::text[]
            WHEN 'approve_payouts' THEN ARRAY['payouts_approve','approve_payouts']::text[]
            WHEN 'payouts_execute' THEN ARRAY['payouts_execute','execute_payouts']::text[]
            WHEN 'execute_payouts' THEN ARRAY['payouts_execute','execute_payouts']::text[]
            WHEN 'commissions_manage' THEN ARRAY['commissions_manage','manage_commissions']::text[]
            WHEN 'manage_commissions' THEN ARRAY['commissions_manage','manage_commissions']::text[]
            WHEN 'finance_reports_view' THEN ARRAY['finance_reports_view','view_financial_reports']::text[]
            WHEN 'view_financial_reports' THEN ARRAY['finance_reports_view','view_financial_reports']::text[]
            WHEN 'refunds_approve' THEN ARRAY['refunds_approve','approve_refunds']::text[]
            WHEN 'approve_refunds' THEN ARRAY['refunds_approve','approve_refunds']::text[]
            WHEN 'bookings_manage' THEN ARRAY['bookings_manage','manage_bookings']::text[]
            WHEN 'manage_bookings' THEN ARRAY['bookings_manage','manage_bookings']::text[]
            WHEN 'company_conversions_manage' THEN ARRAY['company_conversions_manage','companies_convert']::text[]
            WHEN 'companies_convert' THEN ARRAY['company_conversions_manage','companies_convert']::text[]
            WHEN 'support_booking_details_view' THEN ARRAY['support_booking_details_view','support_view_booking_details']::text[]
            WHEN 'support_view_booking_details' THEN ARRAY['support_booking_details_view','support_view_booking_details']::text[]
            ELSE ARRAY[p_permission]::text[]
          END
        )
        AND (NOT p.is_protected OR r.role_key='platform_owner')
    )
  );
$function$;
REVOKE ALL ON FUNCTION private.hv_user_has_platform_permission(uuid,text) FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION public.hv_current_platform_permissions()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH assigned_permissions AS (
    SELECT p.permission_code
    FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
    JOIN private.platform_role_permissions rp ON rp.role_id=r.id
    JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
    JOIN public.profiles profile ON profile.id=a.user_id AND profile.is_active=true
    WHERE a.user_id=(SELECT auth.uid())
      AND a.revoked_at IS NULL
      AND (NOT p.is_protected OR r.role_key='platform_owner')
  ),
  effective_permissions AS (
    SELECT permission_code FROM assigned_permissions
    UNION
    SELECT CASE permission_code
      WHEN 'approve_payouts' THEN 'payouts_approve'
      WHEN 'execute_payouts' THEN 'payouts_execute'
      WHEN 'manage_commissions' THEN 'commissions_manage'
      WHEN 'view_financial_reports' THEN 'finance_reports_view'
      WHEN 'approve_refunds' THEN 'refunds_approve'
      WHEN 'manage_bookings' THEN 'bookings_manage'
      WHEN 'companies_convert' THEN 'company_conversions_manage'
      WHEN 'support_booking_details_view' THEN 'support_view_booking_details'
      WHEN 'support_view_booking_details' THEN 'support_booking_details_view'
      WHEN 'payouts_approve' THEN 'approve_payouts'
      WHEN 'payouts_execute' THEN 'execute_payouts'
      WHEN 'commissions_manage' THEN 'manage_commissions'
      WHEN 'finance_reports_view' THEN 'view_financial_reports'
      WHEN 'refunds_approve' THEN 'approve_refunds'
      WHEN 'bookings_manage' THEN 'manage_bookings'
      WHEN 'company_conversions_manage' THEN 'companies_convert'
      ELSE NULL
    END
    FROM assigned_permissions
  )
  SELECT COALESCE(array_agg(DISTINCT effective_permissions.permission_code ORDER BY effective_permissions.permission_code),ARRAY[]::text[])
  FROM effective_permissions
  WHERE effective_permissions.permission_code IS NOT NULL;
$function$;

REVOKE ALL ON FUNCTION public.hv_current_platform_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hv_current_platform_permissions() TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_has_admin_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.hv_has_platform_permission(p_permission);
$function$;

REVOKE ALL ON FUNCTION public.hv_has_admin_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hv_has_admin_permission(text) TO authenticated;

COMMENT ON SCHEMA private IS 'Private Hostavation authorization and audit data; never expose directly through the public API.';

CREATE OR REPLACE FUNCTION private.hv_is_platform_owner(p_user_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.role_key='platform_owner' AND r.is_active=true
    JOIN public.profiles p ON p.id=a.user_id AND p.is_active=true
    WHERE a.user_id=coalesce(p_user_id,(SELECT auth.uid())) AND a.revoked_at IS NULL
  );
$function$;

-- Keep legacy callers compatible with the new role assignment source while
-- retaining the old table as a read-only compatibility source.
CREATE OR REPLACE FUNCTION private.is_platform_staff(
  p_roles text[] DEFAULT ARRAY['platform_owner'::text,'platform_super_admin'::text]
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM private.platform_staff_roles old
    WHERE old.user_id=(SELECT auth.uid())
      AND old.revoked_at IS NULL
      AND old.staff_role=ANY(p_roles)
  )
  OR EXISTS (
    SELECT 1 FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
    JOIN public.profiles p ON p.id=a.user_id AND p.is_active=true
    WHERE a.user_id=(SELECT auth.uid())
      AND a.revoked_at IS NULL
      AND r.role_key=ANY(p_roles)
  );
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_create_custom_role(
  p_role_key text, p_role_name text, p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_id uuid;
BEGIN
  IF NOT private.hv_is_platform_owner((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Platform Owner permission required.' USING ERRCODE='42501';
  END IF;
  IF p_role_key IS NULL OR p_role_key !~ '^[a-z][a-z0-9_]{2,63}$'
     OR p_role_key IN ('platform_owner','platform_super_admin','platform_admin',
                       'marketplace_moderator','support_agent','legacy_permission_bridge') THEN
    RAISE EXCEPTION 'Invalid or reserved role key.';
  END IF;
  IF length(btrim(coalesce(p_role_name,''))) < 3 THEN
    RAISE EXCEPTION 'Role name must contain at least 3 characters.';
  END IF;
  INSERT INTO private.platform_roles(role_key,role_name,description,is_system,is_owner_only,created_by)
  VALUES(p_role_key,btrim(p_role_name),nullif(btrim(p_description),''),false,false,(SELECT auth.uid()))
  RETURNING id INTO v_id;
  INSERT INTO private.platform_staff_audit_logs(actor_user_id,event_type,role_key,details)
  VALUES((SELECT auth.uid()),'role_created',p_role_key,jsonb_build_object('role_name',p_role_name));
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_set_role_permission(
  p_role_key text, p_permission_code text, p_granted boolean
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_role private.platform_roles%ROWTYPE; v_permission private.platform_permissions%ROWTYPE;
BEGIN
  IF NOT private.hv_is_platform_owner((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Platform Owner permission required.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_role FROM private.platform_roles WHERE role_key=p_role_key AND is_active=true FOR UPDATE;
  SELECT * INTO v_permission FROM private.platform_permissions WHERE permission_code=p_permission_code AND is_active=true;
  IF v_role.id IS NULL OR v_permission.id IS NULL THEN RAISE EXCEPTION 'Role or permission not found.'; END IF;
  IF v_permission.is_protected AND v_role.role_key <> 'platform_owner' THEN
    RAISE EXCEPTION 'Protected permissions are exclusive to Platform Owner.' USING ERRCODE='42501';
  END IF;
  IF v_role.role_key='platform_owner' AND NOT p_granted THEN
    RAISE EXCEPTION 'Platform Owner baseline permissions cannot be removed.';
  END IF;
  IF v_role.is_system AND v_role.role_key IN ('platform_super_admin','platform_admin','marketplace_moderator','support_agent')
     AND p_granted AND p_permission_code IN ('owner_transfer','owner_create','owner_account_manage',
       'protected_permissions_manage','security_controls_manage','audit_logs_tamper') THEN
    RAISE EXCEPTION 'Protected permission cannot be granted to this role.' USING ERRCODE='42501';
  END IF;
  IF p_granted THEN
    INSERT INTO private.platform_role_permissions(role_id,permission_id,granted_by)
    VALUES(v_role.id,v_permission.id,(SELECT auth.uid())) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM private.platform_role_permissions WHERE role_id=v_role.id AND permission_id=v_permission.id;
  END IF;
  INSERT INTO private.platform_staff_audit_logs(actor_user_id,event_type,role_key,permission_code,details)
  VALUES((SELECT auth.uid()),CASE WHEN p_granted THEN 'permission_granted' ELSE 'permission_revoked' END,
         p_role_key,p_permission_code,'{}'::jsonb);
END;
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_assign_role(
  p_user_id uuid, p_role_key text, p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_role private.platform_roles%ROWTYPE; v_assignment uuid;
BEGIN
  IF NOT private.hv_is_platform_owner((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Platform Owner permission required.' USING ERRCODE='42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id=(SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Self-assignment is not allowed; Platform Owner already controls role grants.';
  END IF;
  SELECT * INTO v_role FROM private.platform_roles WHERE role_key=p_role_key AND is_active=true;
  IF v_role.id IS NULL THEN RAISE EXCEPTION 'Active role not found.'; END IF;
  IF p_role_key='platform_owner' THEN
    RAISE EXCEPTION 'Platform ownership cannot be assigned through staff role management.' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=p_user_id AND p.is_active=true) THEN
    RAISE EXCEPTION 'Target user is missing or inactive.';
  END IF;
  INSERT INTO private.platform_staff_role_assignments(user_id,role_id,granted_by,reason)
  VALUES(p_user_id,v_role.id,(SELECT auth.uid()),nullif(btrim(p_reason),''))
  ON CONFLICT (user_id,role_id) WHERE revoked_at IS NULL DO NOTHING
  RETURNING assignment_id INTO v_assignment;
  IF v_assignment IS NULL THEN
    SELECT assignment_id INTO v_assignment FROM private.platform_staff_role_assignments
    WHERE user_id=p_user_id AND role_id=v_role.id AND revoked_at IS NULL;
  ELSE
    INSERT INTO private.platform_staff_audit_logs(actor_user_id,target_user_id,event_type,role_key,details)
    VALUES((SELECT auth.uid()),p_user_id,'role_assigned',p_role_key,
      jsonb_build_object('assignment_id',v_assignment,'reason',p_reason));
  END IF;
  RETURN v_assignment;
END;
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_revoke_role(
  p_user_id uuid, p_role_key text, p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_role_id uuid; v_count integer;
BEGIN
  IF NOT private.hv_is_platform_owner((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Platform Owner permission required.' USING ERRCODE='42501';
  END IF;
  IF p_role_key='platform_owner' THEN
    RAISE EXCEPTION 'Platform Owner assignment cannot be revoked here.' USING ERRCODE='42501';
  END IF;
  SELECT id INTO v_role_id FROM private.platform_roles WHERE role_key=p_role_key;
  IF v_role_id IS NULL THEN RAISE EXCEPTION 'Role not found.'; END IF;
  UPDATE private.platform_staff_role_assignments
  SET revoked_at=now(),revoked_by=(SELECT auth.uid()),
      reason=concat_ws(' | ',nullif(reason,''),nullif(btrim(p_reason),''))
  WHERE user_id=p_user_id AND role_id=v_role_id AND revoked_at IS NULL;
  GET DIAGNOSTICS v_count=ROW_COUNT;
  IF v_count>0 THEN
    INSERT INTO private.platform_staff_audit_logs(actor_user_id,target_user_id,event_type,role_key,details)
    VALUES((SELECT auth.uid()),p_user_id,'role_revoked',p_role_key,jsonb_build_object('reason',p_reason));
  END IF;
  RETURN v_count>0;
END;
$function$;

REVOKE ALL ON FUNCTION private.hv_is_platform_owner(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hv_platform_create_custom_role(text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hv_platform_set_role_permission(text,text,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hv_platform_assign_role(uuid,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hv_platform_revoke_role(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_create_custom_role(text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hv_platform_set_role_permission(text,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hv_platform_assign_role(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hv_platform_revoke_role(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_current_platform_roles()
RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT COALESCE(array_agg(DISTINCT r.role_key ORDER BY r.role_key),ARRAY[]::text[])
  FROM private.platform_staff_role_assignments a
  JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
  JOIN public.profiles p ON p.id=a.user_id AND p.is_active=true
  WHERE a.user_id=(SELECT auth.uid()) AND a.revoked_at IS NULL;
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_roles_catalog()
RETURNS TABLE(role_key text,role_name text,description text,is_system boolean,is_active boolean,
              permission_codes text[],active_staff_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT r.role_key,r.role_name,r.description,r.is_system,r.is_active,
    COALESCE(array_agg(DISTINCT p.permission_code) FILTER(WHERE p.permission_code IS NOT NULL),ARRAY[]::text[]),
    (SELECT count(DISTINCT a.user_id) FROM private.platform_staff_role_assignments a
      JOIN public.profiles pr ON pr.id=a.user_id AND pr.is_active=true
      WHERE a.role_id=r.id AND a.revoked_at IS NULL)
  FROM private.platform_roles r
  LEFT JOIN private.platform_role_permissions rp ON rp.role_id=r.id
  LEFT JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
  WHERE r.role_key <> 'legacy_permission_bridge'
    AND (private.hv_is_platform_owner((SELECT auth.uid()))
     OR public.hv_has_platform_permission('staff_view'))
  GROUP BY r.id;
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_permissions_catalog()
RETURNS TABLE(permission_code text,module_key text,action_key text,description text,is_protected boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p.permission_code,p.module_key,p.action_key,p.description,p.is_protected
  FROM private.platform_permissions p
  WHERE p.is_active=true
    AND (private.hv_is_platform_owner((SELECT auth.uid())) OR public.hv_has_platform_permission('staff_view'))
  ORDER BY p.module_key,p.action_key;
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_staff_directory()
RETURNS TABLE(user_id uuid,full_name text,email text,is_active boolean,role_keys text[],granted_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p.id,p.full_name,u.email,p.is_active,
    COALESCE(array_agg(DISTINCT r.role_key) FILTER(WHERE r.role_key IS NOT NULL AND r.role_key <> 'legacy_permission_bridge'),ARRAY[]::text[]),
    min(a.granted_at)
  FROM private.platform_staff_role_assignments a
  JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
  JOIN public.profiles p ON p.id=a.user_id
  LEFT JOIN auth.users u ON u.id=p.id
  WHERE a.revoked_at IS NULL
    AND (private.hv_is_platform_owner((SELECT auth.uid())) OR public.hv_has_platform_permission('staff_view'))
  GROUP BY p.id,p.full_name,u.email,p.is_active
  ORDER BY min(a.granted_at);
$function$;

CREATE OR REPLACE FUNCTION public.hv_platform_staff_audit_feed(p_limit integer DEFAULT 100)
RETURNS TABLE(id bigint,actor_user_id uuid,target_user_id uuid,event_type text,role_key text,
              permission_code text,details jsonb,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT l.id,l.actor_user_id,l.target_user_id,l.event_type,l.role_key,l.permission_code,l.details,l.created_at
  FROM private.platform_staff_audit_logs l
  WHERE private.hv_is_platform_owner((SELECT auth.uid()))
     OR public.hv_has_platform_permission('staff_view_audit')
  ORDER BY l.created_at DESC,l.id DESC
  LIMIT greatest(1,least(coalesce(p_limit,100),500));
$function$;

REVOKE ALL ON FUNCTION public.hv_current_platform_roles() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.hv_platform_roles_catalog() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.hv_platform_permissions_catalog() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.hv_platform_staff_directory() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.hv_platform_staff_audit_feed(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_current_platform_roles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.hv_platform_roles_catalog() TO authenticated;
GRANT EXECUTE ON FUNCTION public.hv_platform_permissions_catalog() TO authenticated;
GRANT EXECUTE ON FUNCTION public.hv_platform_staff_directory() TO authenticated;
GRANT EXECUTE ON FUNCTION public.hv_platform_staff_audit_feed(integer) TO authenticated;

-- Audit rows are append-only for all application roles, including service_role.
CREATE OR REPLACE FUNCTION private.hv_reject_platform_staff_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Platform staff audit records are immutable.' USING ERRCODE='42501';
END;
$function$;

DROP TRIGGER IF EXISTS platform_staff_audit_immutable ON private.platform_staff_audit_logs;
CREATE TRIGGER platform_staff_audit_immutable
BEFORE UPDATE OR DELETE ON private.platform_staff_audit_logs
FOR EACH ROW EXECUTE FUNCTION private.hv_reject_platform_staff_audit_mutation();

REVOKE ALL ON FUNCTION private.hv_reject_platform_staff_audit_mutation() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON private.platform_roles,private.platform_permissions,
  private.platform_role_permissions,private.platform_staff_role_assignments,
  private.platform_staff_audit_logs FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE private.platform_staff_audit_logs_id_seq FROM PUBLIC,anon,authenticated,service_role;

-- Prevent accidental deactivation or demotion of the sole designated Platform
-- Owner. A future explicit owner-transfer workflow must add its own guarded path.
CREATE OR REPLACE FUNCTION private.hv_protect_platform_owner_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.role_key='platform_owner' AND r.is_active=true
    WHERE a.user_id=OLD.id AND a.revoked_at IS NULL
  ) THEN
    IF TG_OP='DELETE' THEN
      RAISE EXCEPTION 'Platform Owner profile cannot be deleted outside an approved ownership transfer.' USING ERRCODE='42501';
    END IF;
    IF NEW.is_active IS DISTINCT FROM true OR NEW.is_platform_admin IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Platform Owner access cannot be disabled outside an approved ownership transfer.' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS profiles_protect_platform_owner ON public.profiles;
CREATE TRIGGER profiles_protect_platform_owner
BEFORE UPDATE OF is_active,is_platform_admin OR DELETE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.hv_protect_platform_owner_profile();

REVOKE ALL ON FUNCTION private.hv_protect_platform_owner_profile() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.hv_platform_find_users(p_query text,p_limit integer DEFAULT 20)
RETURNS TABLE(user_id uuid,full_name text,email text,company_id uuid,profile_role text,is_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p.id,p.full_name,u.email,p.company_id,p.role,p.is_active
  FROM public.profiles p
  JOIN auth.users u ON u.id=p.id
  WHERE private.hv_is_platform_owner((SELECT auth.uid()))
    AND p.is_active=true
    AND length(btrim(coalesce(p_query,'')))>=2
    AND (
      coalesce(p.full_name,'') ILIKE '%'||btrim(p_query)||'%'
      OR coalesce(u.email,'') ILIKE '%'||btrim(p_query)||'%'
      OR p.id::text=btrim(p_query)
    )
  ORDER BY
    CASE WHEN lower(coalesce(u.email,''))=lower(btrim(p_query)) THEN 0 ELSE 1 END,
    coalesce(p.full_name,u.email),p.id
  LIMIT greatest(1,least(coalesce(p_limit,20),50));
$function$;

REVOKE ALL ON FUNCTION public.hv_platform_find_users(text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_find_users(text,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_set_custom_role_active(p_role_key text,p_is_active boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_role private.platform_roles%ROWTYPE;
BEGIN
  IF NOT private.hv_is_platform_owner((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Platform Owner permission required.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_role FROM private.platform_roles WHERE role_key=p_role_key FOR UPDATE;
  IF v_role.id IS NULL OR v_role.is_system=true OR p_role_key='legacy_permission_bridge' THEN
    RAISE EXCEPTION 'Only custom roles can be activated or deactivated.' USING ERRCODE='42501';
  END IF;
  IF v_role.is_active IS DISTINCT FROM p_is_active THEN
    UPDATE private.platform_roles SET is_active=p_is_active,updated_at=now() WHERE id=v_role.id;
    INSERT INTO private.platform_staff_audit_logs(actor_user_id,event_type,role_key,details)
    VALUES((SELECT auth.uid()),CASE WHEN p_is_active THEN 'role_activated' ELSE 'role_deactivated' END,
      p_role_key,jsonb_build_object('previous_active',v_role.is_active,'is_active',p_is_active));
  END IF;
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_set_custom_role_active(text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_set_custom_role_active(text,boolean) TO authenticated;
