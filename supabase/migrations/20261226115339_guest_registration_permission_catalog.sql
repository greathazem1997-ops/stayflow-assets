-- Extend the Staging permission catalog to support the same Guest Registration module
-- that already exists in Production, then seed its active create permission.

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
    'guest_registration_links'
  ]::text[]));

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
