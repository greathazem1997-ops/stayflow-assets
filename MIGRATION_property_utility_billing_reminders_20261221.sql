-- Hostavation property utility billing dates and in-app reminders
-- Cairo local time reminders: bills 3 days before and on due date;
-- service renewals 7 days, 3 days before and on renewal date.

alter table public.property_utilities
  add column if not exists landline_bill_due_date date,
  add column if not exists landline_renewal_date date,
  add column if not exists internet_bill_due_date date,
  add column if not exists internet_renewal_date date;

create or replace function public.stayflow_process_property_utility_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cairo_now timestamp;
  v_cairo_date date;
  v_days integer;
  v_record record;
  v_event_type text;
  v_title text;
  v_severity text;
  v_day_label text;
begin
  v_cairo_now := clock_timestamp() at time zone 'Africa/Cairo';
  if v_cairo_now::time < time '09:00:00'
     or v_cairo_now::time >= time '09:05:00' then
    return;
  end if;
  v_cairo_date := v_cairo_now::date;

  foreach v_days in array array[7,3,0]
  loop
    for v_record in
      select p.id as property_id,p.company_id,p.property_name,
             d.service_name,d.reminder_kind,d.reminder_date
      from public.properties p
      join public.property_utilities u
        on u.property_id=p.id and u.company_id=p.company_id
      cross join lateral (
        values
          ('Landline'::text,'BillDue'::text,u.landline_bill_due_date),
          ('Landline'::text,'Renewal'::text,u.landline_renewal_date),
          ('Internet'::text,'BillDue'::text,u.internet_bill_due_date),
          ('Internet'::text,'Renewal'::text,u.internet_renewal_date)
      ) as d(service_name,reminder_kind,reminder_date)
      where d.reminder_date=v_cairo_date+v_days
        and (d.reminder_kind='Renewal' or v_days in (3,0))
    loop
      v_day_label:=case when v_days=0 then 'Today'
                        else 'in '||v_days::text||' days' end;
      v_event_type:='PropertyUtility'||v_record.service_name||v_record.reminder_kind||
        case when v_days=0 then 'Today' else v_days::text||'Days' end;
      v_title:=v_record.service_name||' '||
        case when v_record.reminder_kind='BillDue' then 'Bill Due ' else 'Renewal Due ' end||
        v_day_label;
      v_severity:=case when v_days<=3 then 'Warning' else 'Info' end;

      perform public.stayflow_create_notification(
        p_company_id:=v_record.company_id,
        p_source_module:='Properties',
        p_event_type:=v_event_type,
        p_title:=v_title,
        p_message:=v_record.service_name||' '||
          case when v_record.reminder_kind='BillDue' then 'bill is due ' else 'service renewal is due ' end||
          v_day_label||' for '||coalesce(v_record.property_name,'a property')||
          '. Date: '||v_record.reminder_date::text||'.',
        p_severity:=v_severity,
        p_entity_type:='property',
        p_entity_id:=v_record.property_id,
        p_action_url:='/properties',
        p_dedupe_key:='property_utility:'||v_record.property_id::text||':'||
          lower(v_record.service_name)||':'||lower(v_record.reminder_kind)||':'||
          v_record.reminder_date::text||':in_'||v_days::text,
        p_metadata:=jsonb_build_object(
          'property_id',v_record.property_id,
          'service',v_record.service_name,
          'reminder_kind',v_record.reminder_kind,
          'reminder_date',v_record.reminder_date,
          'days_remaining',v_days
        )
      );
    end loop;
  end loop;
end;
$function$;

revoke all on function public.stayflow_process_property_utility_reminders() from public,anon,authenticated;
grant execute on function public.stayflow_process_property_utility_reminders() to service_role;

do $schedule$
declare v_job_id bigint;
begin
  select jobid into v_job_id from cron.job
  where jobname='stayflow-property-utility-reminders' limit 1;
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;
  perform cron.schedule(
    'stayflow-property-utility-reminders',
    '* * * * *',
    'select public.stayflow_process_property_utility_reminders();'
  );
end;
$schedule$;
