-- Seed the permission used by the guest-registration link RPC.
-- Mirrors the active Production catalog entry without copying company grants.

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
