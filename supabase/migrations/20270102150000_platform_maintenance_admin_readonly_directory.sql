create or replace function public.hv_platform_maintenance_admin_list(
  p_kind text default 'all',
  p_status text default null,
  p_search text default null,
  p_limit integer default 200,
  p_offset integer default 0
)
returns table(
  request_kind text, request_id uuid, company_name text, property_name text,
  title text, category text, priority text, status text, currency text,
  requested_amount numeric, approved_amount numeric, created_at timestamptz,
  updated_at timestamptz, requester_name text, assignee_name text, activity_count bigint
)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_kind text := lower(btrim(coalesce(p_kind,'all')));
  v_status text := nullif(btrim(coalesce(p_status,'')),'');
  v_search text := nullif(btrim(coalesce(p_search,'')),'');
begin
  if auth.uid() is null
     or not private.is_platform_staff(array['platform_owner','platform_super_admin']::text[])
     or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active=true and p.is_platform_admin=true) then
    raise exception 'Active platform staff access required' using errcode='42501';
  end if;
  if v_kind not in ('all','maintenance','purchase') then
    raise exception 'Invalid request kind' using errcode='22023';
  end if;
  return query
  with combined as (
    select 'maintenance'::text,r.id,coalesce(c.name,'Individual account')::text,
      coalesce(pr.property_name,'—')::text,r.title::text,r.issue_type::text,r.priority::text,
      r.status::text,r.currency::text,r.estimated_cost::numeric,r.actual_cost::numeric,
      r.requested_at,r.updated_at,requester.full_name::text,assignee.full_name::text,
      (select count(*) from public.maintenance_request_activity a where a.maintenance_request_id=r.id)::bigint
    from public.maintenance_requests r
    left join public.companies c on c.id=r.company_id
    left join public.properties pr on pr.id=r.property_id
    left join public.profiles requester on requester.id=r.created_by
    left join public.profiles assignee on assignee.id=r.assigned_to
    where v_kind in ('all','maintenance')
      and (v_status is null or r.status=v_status)
      and (v_search is null or r.title ilike '%'||v_search||'%' or coalesce(c.name,'') ilike '%'||v_search||'%' or coalesce(pr.property_name,'') ilike '%'||v_search||'%')
    union all
    select 'purchase'::text,m.id,coalesce(c.name,'Individual account')::text,
      coalesce(pr.property_name,'—')::text,m.request_title::text,'Purchase request'::text,null::text,
      m.status::text,m.currency::text,m.requested_total::numeric,m.approved_total::numeric,
      m.created_at,m.updated_at,requester.full_name::text,null::text,
      (select count(*) from public.maintenance_purchase_activity a where a.purchase_request_id=m.id)::bigint
    from public.maintenance_purchase_requests m
    left join public.companies c on c.id=m.company_id
    left join public.properties pr on pr.id=m.property_id
    left join public.profiles requester on requester.id=m.requested_by
    where v_kind in ('all','purchase')
      and (v_status is null or m.status=v_status)
      and (v_search is null or m.request_title ilike '%'||v_search||'%' or coalesce(c.name,'') ilike '%'||v_search||'%' or coalesce(pr.property_name,'') ilike '%'||v_search||'%')
  )
  select * from combined order by created_at desc, request_id
  limit greatest(1,least(coalesce(p_limit,200),500)) offset greatest(0,coalesce(p_offset,0));
end;
$function$;
revoke all on function public.hv_platform_maintenance_admin_list(text,text,text,integer,integer) from public;
revoke all on function public.hv_platform_maintenance_admin_list(text,text,text,integer,integer) from anon;
grant execute on function public.hv_platform_maintenance_admin_list(text,text,text,integer,integer) to authenticated;
