-- Bring the Staging permission catalog constraints into exact parity with
-- the Production module/action allowlists used by Hostavation.

alter table public.permission_catalog
  drop constraint if exists permission_catalog_module_check;

alter table public.permission_catalog
  add constraint permission_catalog_module_check
  check (module_key = any (array[
    'dashboard',
    'properties',
    'reservations',
    'guests',
    'long_term_rentals',
    'housekeeping',
    'tasks',
    'employees',
    'financial_management',
    'reports',
    'payment_methods',
    'payment_verification',
    'booking_links',
    'guest_registration_links',
    'internal_chat',
    'calendar',
    'maintenance',
    'purchasing',
    'plugins'
  ]::text[]));

alter table public.permission_catalog
  drop constraint if exists permission_catalog_action_check;

alter table public.permission_catalog
  add constraint permission_catalog_action_check
  check (action_key = any (array[
    'view',
    'create',
    'edit',
    'delete',
    'manage',
    'status',
    'financial_close'
  ]::text[]));

alter table public.permission_catalog
  drop constraint if exists permission_catalog_scoped_action_check;

alter table public.permission_catalog
  add constraint permission_catalog_scoped_action_check
  check (
    (action_key <> 'status' or module_key = 'housekeeping')
    and
    (action_key <> 'financial_close' or module_key in ('housekeeping', 'maintenance'))
  );
