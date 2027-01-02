create or replace function public.hv_platform_system_health_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if v_actor is null
     or not private.is_platform_staff(array['platform_owner','platform_super_admin']::text[])
     or not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active=true and p.is_platform_admin=true) then
    raise exception 'Active platform staff access required' using errcode='42501';
  end if;
  select jsonb_build_object(
    'generated_at',now(),
    'calendar_sync_24h',(select jsonb_build_object('total',count(*),'success',count(*) filter(where lower(status)='success'),'partial',count(*) filter(where lower(status)='partial'),'failed',count(*) filter(where lower(status) in ('failed','error')),'latest_at',max(created_at),'latest_status',(array_agg(status order by created_at desc))[1]) from public.calendar_sync_logs where created_at>=now()-interval '24 hours'),
    'xpay_webhooks_24h',(select jsonb_build_object('total',count(*),'failed',count(*) filter(where lower(coalesce(processing_status,'')) in ('failed','error','dead_letter')),'latest_at',max(received_at)) from public.xpay_webhook_events where received_at>=now()-interval '24 hours'),
    'support_queue',(select jsonb_build_object('total',count(*),'open',count(*) filter(where status in ('open','in_progress','waiting_for_customer','waiting_internal')),'urgent_open',count(*) filter(where priority='urgent' and status not in ('resolved','closed')),'latest_update',max(updated_at)) from public.hv_support_tickets),
    'maintenance_queue',(select jsonb_build_object('open_work_orders',count(*) filter(where status not in ('completed','closed','cancelled')),'urgent_work_orders',count(*) filter(where priority='urgent' and status not in ('completed','closed','cancelled'))) from public.maintenance_requests),
    'purchase_queue',(select jsonb_build_object('pending_approval',count(*) filter(where status='pending_approval'),'open',count(*) filter(where status not in ('received','rejected','cancelled'))) from public.maintenance_purchase_requests),
    'notifications_24h',(select coalesce(jsonb_object_agg(severity,n),'{}'::jsonb) from (select severity,count(*) n from public.notifications where created_at>=now()-interval '24 hours' group by severity) x),
    'subscriptions',(select coalesce(jsonb_object_agg(status,n),'{}'::jsonb) from (select status,count(*) n from public.subscriptions group by status) x)
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.hv_platform_system_health_snapshot() from public;
revoke all on function public.hv_platform_system_health_snapshot() from anon;
grant execute on function public.hv_platform_system_health_snapshot() to authenticated;

create or replace function public.hv_platform_audit_explorer_list(p_category text default 'all',p_search text default null,p_limit integer default 100,p_offset integer default 0)
returns table(created_at timestamptz,category text,actor_name text,company_name text,action text,target text,reason text)
language plpgsql stable security definer set search_path = ''
as $function$
declare v_actor uuid:=auth.uid(); v_category text:=lower(btrim(coalesce(p_category,'all'))); v_search text:=nullif(btrim(coalesce(p_search,'')),'');
begin
  if v_actor is null or not private.is_platform_staff(array['platform_owner']::text[])
     or not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active=true and p.is_platform_admin=true) then
    raise exception 'Active Platform Owner access required' using errcode='42501';
  end if;
  if v_category not in ('all','staff_role','company_user','branch','billing','company','marketplace_admin','listing_moderation','support_ticket','booking_access') then
    raise exception 'Invalid audit category' using errcode='22023';
  end if;
  return query
  with audit_rows as (
    select a.created_at,'staff_role'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,null::text,a.action::text,coalesce(nullif(target.full_name,''),a.target_user_id::text)::text,a.reason::text
    from private.platform_staff_role_audit a left join public.profiles actor on actor.id=a.actor_user_id left join public.profiles target on target.id=a.target_user_id where v_category in ('all','staff_role')
    union all
    select a.created_at,'company_user'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,c.name::text,a.new_values::text,coalesce(nullif(target.full_name,''),a.target_user_id::text)::text,a.reason::text
    from private.platform_company_user_audit a left join public.profiles actor on actor.id=a.actor_user_id left join public.profiles target on target.id=a.target_user_id left join public.companies c on c.id=a.company_id where v_category in ('all','company_user')
    union all
    select a.created_at,'branch'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,c.name::text,a.action::text,coalesce(nullif(b.name,''),a.branch_id::text)::text,a.reason::text
    from private.platform_branch_audit a left join public.profiles actor on actor.id=a.actor_user_id left join public.companies c on c.id=a.company_id left join public.company_branches b on b.id=a.branch_id where v_category in ('all','branch')
    union all
    select a.created_at,'billing'::text,coalesce(nullif(actor.full_name,''),a.actor_role,'System')::text,null::text,a.action::text,concat_ws(': ',a.entity_type,left(coalesce(a.entity_id::text,''),12))::text,a.reason::text
    from public.billing_audit_logs a left join public.profiles actor on actor.id=a.actor_user_id where v_category in ('all','billing')
    union all
    select a.created_at,'company'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,c.name::text,a.action::text,coalesce(c.name,a.company_id::text)::text,null::text
    from public.platform_company_audit_logs a left join public.profiles actor on actor.id=a.performed_by left join public.companies c on c.id=a.company_id where v_category in ('all','company')
    union all
    select a.created_at,'marketplace_admin'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,null::text,a.action::text,concat_ws(': ',a.entity_type,left(a.entity_id::text,12))::text,a.reason::text
    from public.platform_marketplace_admin_audit_logs a left join public.profiles actor on actor.id=a.performed_by where v_category in ('all','marketplace_admin')
    union all
    select a.created_at,'listing_moderation'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,null::text,a.action::text,concat('Listing ',left(a.listing_id::text,12))::text,a.reason::text
    from public.hv_listing_moderation_events a left join public.profiles actor on actor.id=a.actor_user_id where v_category in ('all','listing_moderation')
    union all
    select a.created_at,'support_ticket'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,null::text,a.event_type::text,concat('Ticket ',left(a.ticket_id::text,12))::text,a.event_note::text
    from public.hv_support_ticket_events a left join public.profiles actor on actor.id=a.actor_user_id where v_category in ('all','support_ticket')
    union all
    select a.accessed_at,'booking_access'::text,coalesce(nullif(actor.full_name,''),'Unknown user')::text,null::text,'booking_details_accessed'::text,concat('Booking ',left(a.booking_id::text,12))::text,a.access_reason::text
    from public.hv_booking_support_access_audit a left join public.profiles actor on actor.id=a.actor_user_id where v_category in ('all','booking_access')
  )
  select r.created_at,r.category,r.actor_name,r.company_name,r.action,r.target,r.reason from audit_rows r
  where v_search is null or concat_ws(' ',r.category,r.actor_name,r.company_name,r.action,r.target,r.reason) ilike '%'||v_search||'%'
  order by r.created_at desc limit greatest(1,least(coalesce(p_limit,100),200)) offset greatest(0,coalesce(p_offset,0));
end;
$function$;
revoke all on function public.hv_platform_audit_explorer_list(text,text,integer,integer) from public;
revoke all on function public.hv_platform_audit_explorer_list(text,text,integer,integer) from anon;
grant execute on function public.hv_platform_audit_explorer_list(text,text,integer,integer) to authenticated;