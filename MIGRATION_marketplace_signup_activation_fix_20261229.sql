-- Hostavation marketplace signup activation fix
-- Marketplace Guest and Individual Host accounts become active after auth user creation.
-- SaaS account types retain the existing review/approval workflow.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_account_type text;
  v_company_name text;
  v_status text;
  v_marketplace_active boolean;
begin
  v_account_type := coalesce(new.raw_user_meta_data ->> 'account_type', 'guest');
  if v_account_type not in ('guest','individual_host','individual_saas','company_saas') then
    v_account_type := 'guest';
  end if;

  v_company_name := nullif(btrim(new.raw_user_meta_data ->> 'company_name'), '');
  if v_account_type = 'company_saas' and (v_company_name is null or length(v_company_name) < 2) then
    raise exception 'A valid company name is required for company signup';
  end if;
  if v_account_type <> 'company_saas' then v_company_name := null; end if;

  v_status := case
    when v_account_type in ('individual_saas','company_saas') then 'pending_review'
    else 'registered'
  end;
  v_marketplace_active := v_account_type in ('guest','individual_host');

  insert into public.profiles (id, full_name, phone, is_active, company_saas_access)
  values (
    new.id,
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'phone'), ''),
    v_marketplace_active,
    case when v_marketplace_active then false else true end
  )
  on conflict (id) do update
    set full_name = coalesce(public.profiles.full_name, excluded.full_name),
        phone = coalesce(public.profiles.phone, excluded.phone),
        is_active = case when v_marketplace_active then true else public.profiles.is_active end,
        company_saas_access = case when v_marketplace_active then false else public.profiles.company_saas_access end;

  insert into public.account_signup_requests (user_id, account_type, company_name, status)
  values (new.id, v_account_type, v_company_name, v_status)
  on conflict (user_id) do nothing;

  return new;
end;
$function$;
