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
     AND p.permission_code NOT IN ('payouts_execute','refunds_execute','refunds_approve','payouts_approve','commissions_manage'))
 OR (r.role_key='platform_admin' AND p.permission_code IN (
   'dashboard_view','companies_view','companies_edit','users_view','users_edit',
   'saas_view','saas_manage_subscriptions','marketplace_view','hosts_view','hosts_edit',
   'guests_view','bookings_view','payments_view','payments_review','finance_reports_view',
   'support_view','support_assign','support_reply','support_resolve','operations_view',
   'analytics_view','audit_logs_view','integrations_view','settings_view'
 ))
 OR (r.role_key='marketplace_moderator' AND p.permission_code IN (
   'dashboard_view','marketplace_view','marketplace_moderate','marketplace_approve',
   'marketplace_reject','hosts_view','hosts_edit','guests_view','bookings_view',
   'payments_view','support_view','audit_logs_view'
 ))
 OR (r.role_key='support_agent' AND p.permission_code IN (
   'dashboard_view','support_view','support_assign','support_reply','support_resolve',
   'support_booking_details_view'
 ))
ON CONFLICT DO NOTHING;

-- Backfill current staff assignments without modifying the legacy source table.
INSERT INTO private.platform_staff_role_assignments(user_id,role_id,granted_by,granted_at,reason)
SELECT old.user_id,r.id,old.granted_by,old.granted_at,coalesce(old.reason,'Migrated from legacy platform_staff_roles')
FROM private.platform_staff_roles old
JOIN private.platform_roles r ON r.role_key=old.staff_role
WHERE old.revoked_at IS NULL
ON CONFLICT DO NOTHING;

-- Preserve every current direct user permission by granting the compatibility
-- bridge role to the user. This does not remove the old permission rows.
INSERT INTO private.platform_staff_role_assignments(user_id,role_id,granted_by,granted_at,reason)
SELECT DISTINCT up.user_id,r.id,up.granted_by,min(up.granted_at),
       'Compatibility bridge for pre-existing direct platform permissions'
FROM public.hv_user_admin_permissions up
JOIN private.platform_roles r ON r.role_key='legacy_permission_bridge'
JOIN public.profiles p ON p.id=up.user_id AND p.is_active=true
GROUP BY up.user_id,r.id,up.granted_by
ON CONFLICT DO NOTHING;

-- Translate existing legacy permission codes into the granular catalogue.
INSERT INTO private.platform_role_permissions(role_id,permission_id)
SELECT r.id,p.id
FROM private.platform_roles r
JOIN private.platform_permissions p ON
 (r.role_key='legacy_permission_bridge' AND p.permission_code IN (
   'marketplace_approve','support_booking_details_view','support_view',
   'support_assign','support_reply','support_resolve'
 ))
ON CONFLICT DO NOTHING;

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
  )
  OR EXISTS (
    SELECT 1
    FROM public.hv_user_admin_permissions up
    JOIN public.profiles profile ON profile.id=up.user_id AND profile.is_active=true
    WHERE up.user_id=(SELECT auth.uid())
      AND up.permission_code=p_permission
      AND profile.is_platform_admin=true
  );
$function$;

REVOKE ALL ON FUNCTION public.hv_has_platform_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hv_has_platform_permission(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_current_platform_permissions()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(array_agg(DISTINCT p.permission_code ORDER BY p.permission_code),ARRAY[]::text[])
  FROM private.platform_staff_role_assignments a
  JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
  JOIN private.platform_role_permissions rp ON rp.role_id=r.id
  JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
  JOIN public.profiles profile ON profile.id=a.user_id AND profile.is_active=true
  WHERE a.user_id=(SELECT auth.uid())
    AND a.revoked_at IS NULL
    AND (NOT p.is_protected OR r.role_key='platform_owner');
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
