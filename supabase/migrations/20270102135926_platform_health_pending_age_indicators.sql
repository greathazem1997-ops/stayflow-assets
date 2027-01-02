create or replace function public.hv_platform_system_health_snapshot()
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare v_actor uuid:=auth.uid(); v_result jsonb;
begin
  if v_actor is null or not private.is_platform_staff(array['platform_owner','platform_super_admin']::text[])
     or not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active=true and p.is_platform_admin=true) then
    raise exception 'Active platform staff access required' using errcode='42501';
  end if;
  select jsonb_build_object(
    'generated_at',now(),
    'calendar_sync_24h',(select jsonb_build_object('total',count(*),'success',count(*) filter(where lower(status)='success'),'partial',count(*) filter(where lower(status)='partial'),'failed',count(*) filter(where lower(status) in ('failed','error')),'latest_at',max(created_at),'latest_status',(array_agg(status order by created_at desc))[1]) from public.calendar_sync_logs where created_at>=now()-interval '24 hours'),
    'xpay_webhooks_24h',(select jsonb_build_object('total',count(*),'failed',count(*) filter(where lower(coalesce(processing_status,'')) in ('failed','error','dead_letter')),'latest_at',max(received_at)) from public.xpay_webhook_events where received_at>=now()-interval '24 hours'),
    'support_queue',(select jsonb_build_object('total',count(*),'open',count(*) filter(where status in ('open','in_progress','waiting_for_customer','waiting_internal')),'urgent_open',count(*) filter(where priority='urgent' and status not in ('resolved','closed')),'latest_update',max(updated_at)) from public.hv_support_tickets),
    'maintenance_queue',(select jsonb_build_object('open_work_orders',count(*) filter(where status not in ('completed','closed','cancelled')),'urgent_work_orders',count(*) filter(where priority='urgent' and status not in ('completed','closed','cancelled'))) from public.maintenance_requests),
    'purchase_queue',(select jsonb_build_object('pending_approval',count(*) filter(where status='pending_approval'),'open',count(*) filter(where status not in ('received','rejected','cancelled')),'oldest_pending_at',min(created_at) filter(where status='pending_approval')) from public.maintenance_purchase_requests),
    'notifications_24h',(select coalesce(jsonb_object_agg(severity,n),'{}'::jsonb) from (select severity,count(*) n from public.notifications where created_at>=now()-interval '24 hours' group by severity) x),
    'subscriptions',(select coalesce(jsonb_object_agg(status,n),'{}'::jsonb) from (select status,count(*) n from public.subscriptions group by status) x)
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.hv_platform_system_health_snapshot() from public;
revoke all on function public.hv_platform_system_health_snapshot() from anon;
grant execute on function public.hv_platform_system_health_snapshot() to authenticated;