create or replace function public.hv_public_host_branding(p_listing_id uuid)
returns table(company_name text, company_logo_url text, host_name text, host_avatar_url text)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    c.name,
    case when c.logo_url ~* '^https?://' then c.logo_url else null end,
    p.full_name,
    case
      when coalesce(u.raw_user_meta_data->>'avatar_url', '') ~* '^https?://' then u.raw_user_meta_data->>'avatar_url'
      when coalesce(u.raw_user_meta_data->>'picture', '') ~* '^https?://' then u.raw_user_meta_data->>'picture'
      else null
    end
  from public.marketplace_listings l
  left join public.companies c on c.id = l.company_id
  left join public.profiles p on p.id = l.host_user_id and p.is_active = true
  left join auth.users u on u.id = l.host_user_id
  where l.id = p_listing_id
    and l.publication_status = 'published'
  limit 1;
$function$;

revoke all on function public.hv_public_host_branding(uuid) from public;
grant execute on function public.hv_public_host_branding(uuid) to anon, authenticated;
