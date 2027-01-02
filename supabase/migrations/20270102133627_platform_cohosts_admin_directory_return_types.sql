create or replace function public.hv_platform_cohosts_admin_list(
  p_search text default null,
  p_status text default 'all',
  p_limit integer default 200
)
returns table (
  cohost_id uuid, listing_id uuid, listing_title text, publication_status text,
  host_user_id uuid, host_name text, host_email text, cohost_user_id uuid,
  cohost_name text, cohost_email text, cohost_status text, permissions text[],
  invited_by uuid, created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search,'')), '');
  v_status text := lower(coalesce(p_status,'all'));
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;
  if not exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active is true)
     or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Platform marketplace administration permission required' using errcode='42501';
  end if;
  if v_status not in ('all','invited','active','revoked') then
    raise exception 'Invalid co-host status filter' using errcode='22023';
  end if;
  return query
  select c.id, c.listing_id, l.title::text, l.publication_status::text,
         l.host_user_id, coalesce(hp.full_name,'Host')::text, hu.email::text,
         c.cohost_user_id, coalesce(cp.full_name,'Co-host')::text, cu.email::text,
         c.status::text,
         coalesce((select array_agg(x.permission_code order by x.permission_code)
                   from public.marketplace_cohost_permissions x where x.cohost_id=c.id), '{}'::text[]),
         c.invited_by, c.created_at
  from public.marketplace_listing_cohosts c
  join public.marketplace_listings l on l.id=c.listing_id
  left join public.profiles hp on hp.id=l.host_user_id
  left join auth.users hu on hu.id=l.host_user_id
  left join public.profiles cp on cp.id=c.cohost_user_id
  left join auth.users cu on cu.id=c.cohost_user_id
  where (v_status='all' or c.status=v_status)
    and (v_search is null or l.title ilike '%'||v_search||'%'
      or coalesce(hp.full_name,'') ilike '%'||v_search||'%'
      or coalesce(hu.email,'') ilike '%'||v_search||'%'
      or coalesce(cp.full_name,'') ilike '%'||v_search||'%'
      or coalesce(cu.email,'') ilike '%'||v_search||'%')
  order by c.created_at desc, c.id
  limit greatest(1,least(coalesce(p_limit,200),500));
end;
$$;
revoke all on function public.hv_platform_cohosts_admin_list(text,text,integer) from public;
revoke all on function public.hv_platform_cohosts_admin_list(text,text,integer) from anon;
grant execute on function public.hv_platform_cohosts_admin_list(text,text,integer) to authenticated;
