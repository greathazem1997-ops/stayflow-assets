create or replace function public.hv_platform_listing_taxonomy_admin_list(
  p_kind text default 'all',
  p_search text default null
)
returns table (
  taxonomy_kind text,
  taxonomy_value text,
  listing_count bigint,
  published_listing_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := lower(coalesce(p_kind,'all'));
  v_search text := nullif(btrim(coalesce(p_search,'')), '');
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id=(select auth.uid()) and p.is_active is true
  ) or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Marketplace taxonomy administration permission required' using errcode='42501';
  end if;
  if v_kind not in ('all','category','amenity') then
    raise exception 'Invalid taxonomy kind' using errcode='22023';
  end if;
  return query
  with categories as (
    select 'category'::text as kind,
      nullif(btrim(l.listing_data->'basic_information'->>'property_type'),'') as value,
      count(*)::bigint as total,
      count(*) filter(where l.publication_status='published')::bigint as published
    from public.marketplace_listings l
    group by 1,2
  ), amenities as (
    select 'amenity'::text as kind,
      nullif(btrim(a.value),'') as value,
      count(distinct l.id)::bigint as total,
      count(distinct l.id) filter(where l.publication_status='published')::bigint as published
    from public.marketplace_listings l
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(l.listing_data->'amenities')='array'
        then l.listing_data->'amenities' else '[]'::jsonb end
    ) a(value)
    group by 1,2
  ), combined as (
    select * from categories where value is not null
    union all
    select * from amenities where value is not null
  )
  select c.kind,c.value,c.total,c.published
  from combined c
  where (v_kind='all' or c.kind=v_kind)
    and (v_search is null or c.value ilike '%'||v_search||'%')
  order by c.kind,c.value;
end;
$$;
revoke all on function public.hv_platform_listing_taxonomy_admin_list(text,text) from public;
revoke all on function public.hv_platform_listing_taxonomy_admin_list(text,text) from anon;
grant execute on function public.hv_platform_listing_taxonomy_admin_list(text,text) to authenticated;
