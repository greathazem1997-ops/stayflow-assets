-- Company logo uploads (staging-tested configuration)
-- Public read is intentional: company logos are public marketplace branding.
-- Writes are restricted to active platform administrators and existing company folders.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-logos', 'company-logos', true, 2097152, array['image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists company_logos_public_read on storage.objects;
create policy company_logos_public_read on storage.objects
for select to public
using (bucket_id = 'company-logos');

drop policy if exists company_logos_admin_insert on storage.objects;
create policy company_logos_admin_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'company-logos'
  and array_length(storage.foldername(storage.objects.name), 1) = 1
  and (storage.foldername(storage.objects.name))[1] ~* '^[0-9a-f-]{36}$'
  and exists (
    select 1 from public.companies c
    where c.id::text = (storage.foldername(storage.objects.name))[1]
  )
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true and (p.is_super_admin = true or p.is_platform_admin = true))
);

drop policy if exists company_logos_admin_update on storage.objects;
create policy company_logos_admin_update on storage.objects
for update to authenticated
using (
  bucket_id = 'company-logos'
  and array_length(storage.foldername(storage.objects.name), 1) = 1
  and (storage.foldername(storage.objects.name))[1] ~* '^[0-9a-f-]{36}
)
with check (
  bucket_id = 'company-logos'
  and exists (
    select 1 from public.companies c
    where c.id::text = (storage.foldername(storage.objects.name))[1]
  )
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true and (p.is_super_admin = true or p.is_platform_admin = true))
);

drop policy if exists company_logos_admin_delete on storage.objects;
create policy company_logos_admin_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'company-logos'
  and exists (
    select 1 from public.companies c
    where c.id::text = (storage.foldername(storage.objects.name))[1]
  )
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true and (p.is_super_admin = true or p.is_platform_admin = true))
);

  and exists (
    select 1 from public.companies c
    where c.id::text = (storage.foldername(storage.objects.name))[1]
  )
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true and (p.is_super_admin = true or p.is_platform_admin = true))
)
with check (
  bucket_id = 'company-logos'
  and exists (
    select 1 from public.companies c
    where c.id::text = (storage.foldername(storage.objects.name))[1]
  )
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true and (p.is_super_admin = true or p.is_platform_admin = true))
);

drop policy if exists company_logos_admin_delete on storage.objects;
create policy company_logos_admin_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'company-logos'
  and exists (
    select 1 from public.companies c
    where c.id::text = (storage.foldername(storage.objects.name))[1]
  )
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true and (p.is_super_admin = true or p.is_platform_admin = true))
);
