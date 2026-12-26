-- Extend the Staging permission catalog to match the Production permission
-- catalog constraints, then seed the Guest Registration create permission.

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

insert into public.permission_catalog (
  module_key,
  action_key,
  display_name,
  description,
  is_active,
  sort_order
)
select
  'guest_registration_links',
  'create',
  'Create Guest Registration Links',
  'Allows an authorized company user to create secure guest registration links for reservations.',
  true,
  0
where not exists (
  select 1
  from public.permission_catalog
  where module_key = 'guest_registration_links'
    and action_key = 'create'
);
