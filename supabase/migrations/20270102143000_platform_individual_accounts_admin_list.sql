-- Owner-only, read-only directory for individual SaaS billing accounts.
create or replace function public.sf_billing_admin_list_personal_accounts(
  p_search text default null,
  p_status text default 'all',
  p_limit integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null
     or not exists (
       select 1
       from public.profiles p
       where p.id = v_actor
         and p.is_active = true
         and private.is_platform_staff(array['platform_owner']::text[])
     ) then
    raise exception 'Active Platform Owner permission required.'
      using errcode = '42501';
  end if;

  if p_status is null or p_status not in ('all','active','inactive') then
    raise exception 'Invalid account status filter.'
      using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      ba.id,
      ba.account_name,
      ba.status,
      ba.created_at,
      ba.owner_user_id,
      coalesce(nullif(pr.full_name,''), u.email, 'Individual') as owner_name,
      u.email as owner_email,
      pr.phone as owner_phone,
      coalesce(pc.property_count,0)::integer as property_count,
      coalesce(pc.active_property_count,0)::integer as active_property_count,
      sub.id as subscription_id,
      sub.status as subscription_status,
      sub.current_period_end,
      sub.currency,
      sub.total_snapshot,
      plan.plan_name
    from public.billing_accounts ba
    left join public.profiles pr on pr.id = ba.owner_user_id
    left join auth.users u on u.id = ba.owner_user_id
    left join lateral (
      select count(*)::integer as property_count,
             count(*) filter (where lower(btrim(p.status)) = 'active')::integer as active_property_count
      from public.properties p
      where p.billing_account_id = ba.id
    ) pc on true
    left join lateral (
      select s.id,s.status,s.current_period_end,s.currency,s.total_snapshot,s.plan_id
      from public.subscriptions s
      where s.billing_account_id = ba.id
      order by s.created_at desc, s.id desc
      limit 1
    ) sub on true
    left join public.subscription_plans plan on plan.id = sub.plan_id
    where ba.account_type = 'personal'
      and (p_status = 'all' or ba.status = p_status)
      and (
        nullif(btrim(coalesce(p_search,'')),'') is null
        or ba.account_name ilike '%' || btrim(p_search) || '%'
        or coalesce(pr.full_name,'') ilike '%' || btrim(p_search) || '%'
        or coalesce(u.email,'') ilike '%' || btrim(p_search) || '%'
        or coalesce(pr.phone,'') ilike '%' || btrim(p_search) || '%'
      )
    order by ba.created_at desc
    limit greatest(1, least(coalesce(p_limit,200),500))
  ) x;

  return v_rows;
end;
$function$;

revoke all on function public.sf_billing_admin_list_personal_accounts(text,text,integer) from public;
revoke all on function public.sf_billing_admin_list_personal_accounts(text,text,integer) from anon;
grant execute on function public.sf_billing_admin_list_personal_accounts(text,text,integer) to authenticated;
