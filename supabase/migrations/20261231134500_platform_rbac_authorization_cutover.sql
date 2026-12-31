-- Granular RBAC authorization for Platform Admin, Marketplace Moderator and Support Agent.
CREATE OR REPLACE FUNCTION private.hv_user_has_platform_permission(p_user_id uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id=p_user_id AND profile.is_active=true
  ) AND EXISTS (
    SELECT 1 FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
    JOIN private.platform_role_permissions rp ON rp.role_id=r.id
    JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
    WHERE a.user_id=p_user_id AND a.revoked_at IS NULL
      AND p.permission_code=p_permission
      AND (NOT p.is_protected OR r.role_key='platform_owner')
  );
$function$;
CREATE OR REPLACE FUNCTION public.hv_has_platform_permission(p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT private.hv_user_has_platform_permission((SELECT auth.uid()),p_permission);
$function$;
REVOKE ALL ON FUNCTION private.hv_user_has_platform_permission(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hv_has_platform_permission(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_has_platform_permission(text) TO authenticated;

-- Keep legacy RPC callers on the new role-based authorization source.
-- The legacy permission table is retained only as a rollback snapshot.
CREATE OR REPLACE FUNCTION public.hv_has_admin_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.hv_has_platform_permission(p_permission);
$function$;
REVOKE ALL ON FUNCTION public.hv_has_admin_permission(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_has_admin_permission(text) TO authenticated;

DROP POLICY IF EXISTS platform_rbac_companies_select ON public.companies;
CREATE POLICY platform_rbac_companies_select ON public.companies FOR SELECT TO authenticated USING (public.hv_has_platform_permission('companies_view') OR (public.hv_has_platform_permission('manage_listings_review') AND EXISTS (SELECT 1 FROM public.marketplace_company_host_accounts h WHERE h.company_id=companies.id)));
DROP POLICY IF EXISTS platform_rbac_companies_insert ON public.companies;
CREATE POLICY platform_rbac_companies_insert ON public.companies FOR INSERT TO authenticated WITH CHECK (public.hv_has_platform_permission('companies_create'));
DROP POLICY IF EXISTS platform_rbac_companies_update ON public.companies;
CREATE POLICY platform_rbac_companies_update ON public.companies FOR UPDATE TO authenticated USING (public.hv_has_platform_permission('companies_edit')) WITH CHECK (public.hv_has_platform_permission('companies_edit'));
DROP POLICY IF EXISTS platform_rbac_profiles_select ON public.profiles;
CREATE POLICY platform_rbac_profiles_select ON public.profiles FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('users_view') OR public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('guests_view'));
DROP POLICY IF EXISTS platform_rbac_properties_select ON public.properties;
CREATE POLICY platform_rbac_properties_select ON public.properties FOR SELECT TO authenticated USING (public.hv_has_platform_permission('dashboard_view'));
DROP POLICY IF EXISTS platform_rbac_signup_requests_select ON public.account_signup_requests;
CREATE POLICY platform_rbac_signup_requests_select ON public.account_signup_requests FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('users_view') OR public.hv_has_platform_permission('guests_view'));
DROP POLICY IF EXISTS platform_rbac_booking_core_select ON public.booking_core;
CREATE POLICY platform_rbac_booking_core_select ON public.booking_core FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('bookings_view') OR public.hv_has_platform_permission('manage_bookings'));
DROP POLICY IF EXISTS platform_rbac_payments_select ON public.payments;
CREATE POLICY platform_rbac_payments_select ON public.payments FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('finance_reports_view') OR public.hv_has_platform_permission('view_financial_reports'));
DROP POLICY IF EXISTS platform_rbac_fee_transactions_select ON public.reservation_service_fee_transactions;
CREATE POLICY platform_rbac_fee_transactions_select ON public.reservation_service_fee_transactions FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('finance_reports_view') OR public.hv_has_platform_permission('view_financial_reports'));
DROP POLICY IF EXISTS platform_rbac_subscriptions_select ON public.subscriptions;
CREATE POLICY platform_rbac_subscriptions_select ON public.subscriptions FOR SELECT TO authenticated USING (public.hv_has_platform_permission('saas_view'));
DROP POLICY IF EXISTS platform_rbac_company_audit_select ON public.platform_company_audit_logs;
CREATE POLICY platform_rbac_company_audit_select ON public.platform_company_audit_logs FOR SELECT TO authenticated USING (public.hv_has_platform_permission('audit_logs_view'));
DROP POLICY IF EXISTS platform_rbac_company_host_accounts_select ON public.marketplace_company_host_accounts;
CREATE POLICY platform_rbac_company_host_accounts_select ON public.marketplace_company_host_accounts FOR SELECT TO authenticated USING (public.hv_has_platform_permission('manage_listings_review'));
DROP POLICY IF EXISTS platform_rbac_host_admin_audit_select ON public.marketplace_host_admin_audit_logs;
CREATE POLICY platform_rbac_host_admin_audit_select ON public.marketplace_host_admin_audit_logs FOR SELECT TO authenticated USING (public.hv_has_platform_permission('manage_listings_review'));
DROP POLICY IF EXISTS platform_rbac_review_moderation_audit_select ON public.marketplace_review_moderation_audit;
CREATE POLICY platform_rbac_review_moderation_audit_select ON public.marketplace_review_moderation_audit FOR SELECT TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate'));
DROP POLICY IF EXISTS platform_rbac_review_reports_select ON public.marketplace_review_reports;
CREATE POLICY platform_rbac_review_reports_select ON public.marketplace_review_reports FOR SELECT TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate'));
DROP POLICY IF EXISTS platform_rbac_reviews_select ON public.marketplace_reviews;
CREATE POLICY platform_rbac_reviews_select ON public.marketplace_reviews FOR SELECT TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate'));

CREATE OR REPLACE FUNCTION public.hv_approve_company_host(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_company_name text;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if exists (select 1 from public.company_account_conversions c where c.company_id=p_company_id and c.status='completed') then
    raise exception 'Company Host access cannot be reactivated after a company conversion.' using errcode = '42501';
  end if;

  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to approve company Hosts' using errcode = '42501';
  end if;

  select c.name into v_company_name
  from public.companies c
  where c.id = p_company_id and c.is_active = true;

  if v_company_name is null then
    raise exception 'Active company not found' using errcode = 'P0002';
  end if;

  insert into public.marketplace_company_host_accounts
    (company_id, status, approved_at, approved_by, suspended_at, suspension_reason, updated_at)
  values
    (p_company_id, 'active', now(), v_actor, null, null, now())
  on conflict (company_id) do update
    set status = 'active',
        approved_at = now(),
        approved_by = v_actor,
        suspended_at = null,
        suspension_reason = null,
        updated_at = now();

  return jsonb_build_object(
    'success', true,
    'company_id', p_company_id,
    'company_name', v_company_name,
    'status', 'active'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_approve_marketplace_listing(p_listing_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_listing public.marketplace_listings%rowtype;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to review marketplace listings';
  end if;

  select * into v_listing
  from public.marketplace_listings
  where id = p_listing_id
  for update;

  if not found then raise exception 'Listing not found'; end if;
  if v_listing.publication_status <> 'pending_review' then
    raise exception 'Only pending listings can be approved';
  end if;

  update public.marketplace_listings
  set publication_status = 'published', updated_at = now()
  where id = p_listing_id;

  insert into public.hv_listing_moderation_events(listing_id, actor_user_id, action)
  values (p_listing_id, v_actor, 'approved');

  return jsonb_build_object('success', true, 'listing_id', p_listing_id, 'status', 'published');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_reject_marketplace_listing(p_listing_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_listing public.marketplace_listings%rowtype;
  v_reason text := btrim(coalesce(p_reason,''));
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to review marketplace listings';
  end if;
  if length(v_reason) < 3 then raise exception 'A rejection reason of at least 3 characters is required'; end if;

  select * into v_listing
  from public.marketplace_listings
  where id = p_listing_id
  for update;

  if not found then raise exception 'Listing not found'; end if;
  if v_listing.publication_status <> 'pending_review' then
    raise exception 'Only pending listings can be rejected';
  end if;

  update public.marketplace_listings
  set publication_status = 'rejected', updated_at = now()
  where id = p_listing_id;

  insert into public.hv_listing_moderation_events(listing_id, actor_user_id, action, reason)
  values (p_listing_id, v_actor, 'rejected', v_reason);

  return jsonb_build_object('success', true, 'listing_id', p_listing_id, 'status', 'rejected');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_get_ticket(p_ticket_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_ticket jsonb; v_messages jsonb;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 select jsonb_build_object('id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
 'requester_name',p.full_name,'requester_phone',p.phone,'service_area',t.service_area,'category',t.category,
 'subject',t.subject,'description',t.description,'priority',t.priority,'status',t.status,
 'company_id',t.company_id,'company_name',c.name,'billing_account_id',t.billing_account_id,
 'billing_account_name',ba.account_name,'subscription_id',t.subscription_id,'booking_id',t.booking_id,
 'assigned_to',t.assigned_to,'assignee_name',ap.full_name,'created_at',t.created_at,'updated_at',t.updated_at)
 into v_ticket from public.hv_support_tickets t
 left join public.profiles p on p.id=t.requester_user_id
 left join public.companies c on c.id=t.company_id
 left join public.billing_accounts ba on ba.id=t.billing_account_id
 left join public.profiles ap on ap.id=t.assigned_to where t.id=p_ticket_id;
 if v_ticket is null then raise exception 'Ticket not found' using errcode='P0002'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_user_id',m.sender_user_id,
 'sender_name',p.full_name,'sender_role',m.sender_role,'message',m.message,
 'is_internal_note',m.is_internal_note,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
 into v_messages from public.hv_support_ticket_messages m
 left join public.profiles p on p.id=m.sender_user_id where m.ticket_id=p_ticket_id;
 return jsonb_build_object('ticket',v_ticket,'messages',v_messages);
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_list_tickets(p_status text DEFAULT NULL::text, p_service_area text DEFAULT NULL::text, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_rows jsonb;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(x order by (x->>'updated_at') desc),'[]'::jsonb) into v_rows
 from (
  select jsonb_build_object(
   'id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
   'requester_name',p.full_name,'requester_phone',p.phone,'requester_role',p.role,
   'service_area',t.service_area,'category',t.category,'subject',t.subject,
   'description',t.description,'priority',t.priority,'status',t.status,
   'company_id',t.company_id,'company_name',c.name,
   'billing_account_id',t.billing_account_id,'billing_account_name',ba.account_name,
   'subscription_id',t.subscription_id,'booking_id',t.booking_id,
   'assigned_to',t.assigned_to,'assignee_name',ap.full_name,
   'created_at',t.created_at,'updated_at',t.updated_at,'last_message_at',t.last_message_at
  ) x from public.hv_support_tickets t
  left join public.profiles p on p.id=t.requester_user_id
  left join public.companies c on c.id=t.company_id
  left join public.billing_accounts ba on ba.id=t.billing_account_id
  left join public.profiles ap on ap.id=t.assigned_to
  where (p_status is null or t.status=p_status)
    and (p_service_area is null or t.service_area=p_service_area)
  order by t.updated_at desc limit greatest(1,least(coalesce(p_limit,100),250))
 ) q;
 return v_rows;
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_reply(p_ticket_id uuid, p_message text, p_is_internal_note boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_message_id uuid; v_status text;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 if p_message is null or char_length(btrim(p_message))<1 or char_length(p_message)>10000 then
  raise exception 'Message must contain 1 to 10000 characters' using errcode='22023';
 end if;
 select status into v_status from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 insert into public.hv_support_ticket_messages(ticket_id,sender_user_id,sender_role,message,is_internal_note)
 values(p_ticket_id,v_actor,'support',btrim(p_message),coalesce(p_is_internal_note,false))
 returning id into v_message_id;
 update public.hv_support_tickets set last_message_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_ticket_id;
 insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,event_note)
 values(p_ticket_id,v_actor,case when coalesce(p_is_internal_note,false) then 'internal_note_added' else 'message_added' end,'Support response recorded');
 return v_message_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_update_ticket(p_ticket_id uuid, p_status text DEFAULT NULL::text, p_priority text DEFAULT NULL::text, p_assigned_to uuid DEFAULT NULL::uuid, p_update_assignment boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_old_status text; v_old_priority text; v_old_assignee uuid;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 if p_status is not null and p_status not in ('open','in_progress','waiting_for_customer','waiting_internal','resolved','closed') then
  raise exception 'Invalid ticket status' using errcode='22023';
 end if;
 if p_priority is not null and p_priority not in ('low','normal','high','urgent') then
  raise exception 'Invalid ticket priority' using errcode='22023';
 end if;
 if p_update_assignment and p_assigned_to is not null and not private.hv_user_has_platform_permission(p_assigned_to,'support_manage_tickets') then
  raise exception 'Assignee must be an active staff member with support ticket permission' using errcode='22023';
 end if;
 select status,priority,assigned_to into v_old_status,v_old_priority,v_old_assignee
 from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 update public.hv_support_tickets set
  status=coalesce(p_status,status),priority=coalesce(p_priority,priority),
  assigned_to=case when p_update_assignment then p_assigned_to else assigned_to end,
  resolved_at=case when p_status='resolved' then clock_timestamp() when p_status in ('open','in_progress','waiting_for_customer','waiting_internal') then null else resolved_at end,
  closed_at=case when p_status='closed' then clock_timestamp() when p_status is not null and p_status<>'closed' then null else closed_at end,
  updated_at=clock_timestamp()
 where id=p_ticket_id;
 if p_status is not null and p_status<>v_old_status then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'status_changed',v_old_status,p_status);
 end if;
 if p_priority is not null and p_priority<>v_old_priority then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'priority_changed',v_old_priority,p_priority);
 end if;
 if p_update_assignment and p_assigned_to is distinct from v_old_assignee then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,case when p_assigned_to is null then 'unassigned' else 'assigned' end,v_old_assignee::text,p_assigned_to::text);
 end if;
 return true;
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_get_booking_details(p_booking_id uuid, p_access_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.booking_core%rowtype;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;

  

  if not (public.hv_has_admin_permission('support_view_booking_details') OR public.hv_has_admin_permission('bookings_view') OR public.hv_has_admin_permission('manage_bookings')) then
    raise exception 'Missing permission: support_view_booking_details' using errcode='42501';
  end if;

  if p_booking_id is null or p_access_reason is null
     or char_length(btrim(p_access_reason)) < 8
     or char_length(btrim(p_access_reason)) > 500 then
    raise exception 'A support reason between 8 and 500 characters is required' using errcode='22023';
  end if;

  select * into v_booking
  from public.booking_core b
  where b.id = p_booking_id
  for share;

  if not found then
    raise exception 'Booking not found' using errcode='P0002';
  end if;

  insert into public.hv_booking_support_access_audit(booking_id, actor_user_id, access_reason)
  values (p_booking_id, v_actor, btrim(p_access_reason));

  select jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'guest', case when v_booking.guest_user_id is null then null else (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.guest_user_id
    ) end,
    'host', (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.host_user_id
    ),
    'listing', (
      select jsonb_build_object('id',l.id,'title',l.title,'listing_currency',l.listing_currency,'publication_status',l.publication_status)
      from public.marketplace_listings l where l.id=v_booking.listing_id
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',bp.id,'provider',bp.provider,'amount',bp.amount,
        'currency_code',bp.currency_code,'status',bp.status,
        'succeeded_at',bp.succeeded_at,'created_at',bp.created_at
      ) order by bp.created_at desc)
      from public.booking_payments bp where bp.booking_id=v_booking.id
    ), '[]'::jsonb),
    'accessed_at', clock_timestamp()
  ) into v_result;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_support_list_access_audit(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null then
    raise exception 'Active Platform Admin access required' using errcode='42501';
  end if;
  if not (public.hv_has_admin_permission('support_view_booking_details') OR public.hv_has_admin_permission('audit_logs_view')) then
    raise exception 'Missing permission: support_view_booking_details' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'accessed_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',a.id,'booking_id',a.booking_id,'actor_user_id',a.actor_user_id,
      'actor_name',p.full_name,'access_reason',a.access_reason,'accessed_at',a.accessed_at
    ) x
    from public.hv_booking_support_access_audit a
    left join public.profiles p on p.id=a.actor_user_id
    order by a.accessed_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_support_list_bookings(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null then
    raise exception 'Active Platform Admin access required' using errcode='42501';
  end if;
  if not (public.hv_has_admin_permission('manage_bookings') or public.hv_has_admin_permission('bookings_view') or public.hv_has_admin_permission('support_view_booking_details')) then
    raise exception 'Missing booking support permission' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'created_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',b.id,'source',b.source,'listing_id',b.listing_id,
      'listing_title',l.title,'guest_user_id',b.guest_user_id,
      'host_user_id',b.host_user_id,'check_in',b.check_in,'check_out',b.check_out,
      'booking_status',b.booking_status,'payment_status',b.payment_status,
      'total_amount',b.total_amount,'booking_currency',b.booking_currency,
      'created_at',b.created_at
    ) x
    from public.booking_core b
    left join public.marketplace_listings l on l.id=b.listing_id
    order by b.created_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_suspend_company_host(p_company_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to suspend company Hosts' using errcode = '42501';
  end if;

  update public.marketplace_company_host_accounts
  set status = 'suspended',
      suspended_at = now(),
      suspension_reason = nullif(btrim(coalesce(p_reason, '')), ''),
      updated_at = now()
  where company_id = p_company_id;

  if not found then
    raise exception 'Company Host account not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object('success', true, 'company_id', p_company_id, 'status', 'suspended');
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_admin_list_marketplace_hosts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_hosts jsonb;
begin
  if v_actor is null or not ((public.hv_has_admin_permission('hosts_view') OR public.hv_has_admin_permission('manage_listings_review')) AND (public.hv_has_admin_permission('manage_listings_review') OR public.hv_has_admin_permission('hosts_edit'))) then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
  into v_hosts
  from (
    select h.user_id as id,'individual'::text as host_kind,h.host_type,h.status,
      coalesce(nullif(pr.full_name,''),u.email,'Individual Host') as display_name,
      u.email,pr.phone,h.created_at,null::uuid as company_id,
      (select count(*) from public.marketplace_listings l where l.host_user_id=h.user_id) as listing_count
    from public.marketplace_host_accounts h
    left join public.profiles pr on pr.id=h.user_id
    left join auth.users u on u.id=h.user_id
    union all
    select h.company_id as id,'company'::text as host_kind,'company'::text as host_type,h.status,
      c.name as display_name,c.email,c.phone,h.created_at,h.company_id,
      (select count(*) from public.marketplace_listings l where l.company_id=h.company_id) as listing_count
    from public.marketplace_company_host_accounts h
    join public.companies c on c.id=h.company_id
  ) x;

  return v_hosts;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_admin_set_individual_host_status(p_user_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_old public.marketplace_host_accounts%rowtype;
  v_new public.marketplace_host_accounts%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
begin
  if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;
  if p_user_id is null or p_status not in ('active','suspended') then
    raise exception 'Invalid Host or status.' using errcode='22023';
  end if;
  if p_status='suspended' and length(coalesce(v_reason,''))<3 then
    raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023';
  end if;

  select * into v_old from public.marketplace_host_accounts
  where user_id=p_user_id for update;
  if not found then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;

  update public.marketplace_host_accounts
  set status=p_status,
      approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,
      approved_by=case when p_status='active' then v_actor else approved_by end,
      suspended_at=case when p_status='suspended' then now() else null end,
      suspension_reason=case when p_status='suspended' then v_reason else null end,
      updated_at=now()
  where user_id=p_user_id
  returning * into v_new;

  insert into public.marketplace_host_admin_audit_logs
    (host_user_id,action,reason,old_values,new_values,performed_by)
  values (
    p_user_id,
    case when p_status='suspended' then 'host_suspended' else 'host_activated' end,
    v_reason,
    jsonb_build_object('status',v_old.status,'suspended_at',v_old.suspended_at,'suspension_reason',v_old.suspension_reason),
    jsonb_build_object('status',v_new.status,'approved_at',v_new.approved_at,'suspended_at',v_new.suspended_at,'suspension_reason',v_new.suspension_reason),
    v_actor
  );

  return jsonb_build_object('success',true,'user_id',p_user_id,'status',v_new.status);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_list_marketplace_audit(p_entity_type text, p_entity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_rows jsonb;
begin
  if v_actor is null or not (public.hv_has_admin_permission('manage_listings_review') OR public.hv_has_admin_permission('marketplace_moderate') OR public.hv_has_admin_permission('audit_logs_view')) then
    raise exception 'Not authorized to view Marketplace audit history.' using errcode='42501';
  end if;
  if p_entity_type not in ('guest','individual_host','company_host') or p_entity_id is null then
    raise exception 'Invalid audit target.' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into v_rows from (
    select a.id,a.action,a.reason,a.old_values,a.new_values,a.created_at,
      coalesce(nullif(p.full_name,''),u.email,'Platform Admin') as performed_by_name
    from public.platform_marketplace_admin_audit_logs a
    left join public.profiles p on p.id=a.performed_by
    left join auth.users u on u.id=a.performed_by
    where a.entity_type=p_entity_type and a.entity_id=p_entity_id
    order by a.created_at desc limit 100
  ) x;
  return v_rows;
end; $function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_set_host_status(p_host_kind text, p_entity_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb;
begin
 if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501'; end if;
 if p_entity_id is null or p_host_kind not in ('individual','company') or p_status not in ('active','suspended') then raise exception 'Invalid Host or status.' using errcode='22023'; end if;
 if p_status='suspended' and length(btrim(coalesce(p_reason,'')))<3 then raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023'; end if;
 if p_host_kind='individual' then
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_host_accounts where user_id=p_entity_id for update;
  if not found then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where user_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_host_accounts where user_id=p_entity_id;
  insert into public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by) values(p_entity_id,case when p_status='suspended' then 'host_suspended' else 'host_activated' end,nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('individual_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 else
  if p_status='active' and exists(select 1 from public.company_account_conversions c where c.company_id=p_entity_id and c.status='completed') then
    raise exception 'Company Host access cannot be reactivated after a company conversion.' using errcode='42501';
  end if;
  if p_status='active' and not exists(select 1 from public.companies c where c.id=p_entity_id and c.is_active=true) then
    raise exception 'Active company not found.' using errcode='P0002';
  end if;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_company_host_accounts where company_id=p_entity_id for update;
  if not found then raise exception 'Company Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_company_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where company_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_company_host_accounts where company_id=p_entity_id;
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('company_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 end if;
 return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id,'status',p_status);
end; $function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_update_guest(p_user_id uuid, p_full_name text, p_phone text, p_is_active boolean, p_registration_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb; v_request_id uuid; v_status text;
begin
 if v_actor is null or not (public.hv_has_admin_permission('guests_view') AND (public.hv_has_admin_permission('manage_listings_review') OR public.hv_has_admin_permission('guests_edit'))) then raise exception 'Not authorized to manage Marketplace Guests.' using errcode='42501'; end if;
 if p_user_id is null or p_is_active is null or p_registration_status not in ('registered','pending','pending_review','rejected') or length(btrim(coalesce(p_full_name,'')))<2 then raise exception 'Invalid guest details or registration status.' using errcode='22023'; end if;
 v_status:=case when p_registration_status='pending' then 'pending_review' else p_registration_status end;
 select jsonb_build_object('full_name',full_name,'phone',phone,'is_active',is_active) into v_old from public.profiles where id=p_user_id for update;
 if not found then raise exception 'Guest profile not found.' using errcode='P0002'; end if;
 update public.profiles set full_name=btrim(p_full_name),phone=nullif(btrim(coalesce(p_phone,'')),''),is_active=p_is_active where id=p_user_id;
 select id into v_request_id from public.account_signup_requests where user_id=p_user_id and account_type='guest' order by requested_at desc,id desc limit 1 for update;
 if v_request_id is null then raise exception 'Guest registration record not found.' using errcode='P0002'; end if;
 update public.account_signup_requests set status=v_status,reviewed_at=now(),reviewed_by=v_actor,admin_notes=case when nullif(btrim(coalesce(p_reason,'')),'') is not null then btrim(p_reason) else admin_notes end where id=v_request_id;
 select jsonb_build_object('full_name',full_name,'phone',phone,'is_active',is_active) into v_new from public.profiles where id=p_user_id;
 insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('guest',p_user_id,'guest_updated',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new||jsonb_build_object('registration_status',v_status),v_actor);
 return jsonb_build_object('success',true,'user_id',p_user_id,'is_active',p_is_active,'registration_status',v_status);
end; $function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_update_host(p_host_kind text, p_entity_id uuid, p_display_name text, p_email text, p_phone text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_old jsonb; v_new jsonb; v_user_id uuid;
begin
  if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;
  if p_entity_id is null or p_host_kind not in ('individual','company') or length(btrim(coalesce(p_display_name,'')))<2 then
    raise exception 'Invalid Host details.' using errcode='22023';
  end if;
  if p_host_kind='individual' then
    if not exists(select 1 from public.marketplace_host_accounts h where h.user_id=p_entity_id) then
      raise exception 'Individual Host account not found.' using errcode='P0002';
    end if;
    select jsonb_build_object('full_name',full_name,'phone',phone) into v_old
      from public.profiles where id=p_entity_id for update;
    update public.profiles set full_name=btrim(p_display_name),phone=nullif(btrim(coalesce(p_phone,'')),'')
      where id=p_entity_id;
    select jsonb_build_object('full_name',full_name,'phone',phone) into v_new
      from public.profiles where id=p_entity_id;
    insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by)
      values('individual_host',p_entity_id,'host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
  else
    if not exists(select 1 from public.marketplace_company_host_accounts h where h.company_id=p_entity_id) then
      raise exception 'Company Host account not found.' using errcode='P0002';
    end if;
    select jsonb_build_object('name',name,'email',email,'phone',phone) into v_old
      from public.companies where id=p_entity_id for update;
    update public.companies set name=btrim(p_display_name),
      email=nullif(btrim(coalesce(p_email,'')),''),phone=nullif(btrim(coalesce(p_phone,'')),''),
      updated_at=now() where id=p_entity_id;
    select jsonb_build_object('name',name,'email',email,'phone',phone) into v_new
      from public.companies where id=p_entity_id;
    insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by)
      values('company_host',p_entity_id,'company_host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
  end if;
  return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id);
end; $function$;

CREATE OR REPLACE FUNCTION public.platform_admin_update_company(p_company_id uuid, p_name text, p_email text, p_phone text, p_address text, p_is_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_old public.companies%rowtype;
  v_new public.companies%rowtype;
  v_action text;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '28000';
  end if;

  if p_company_id is null then
    raise exception 'Company ID is required.' using errcode = '22023';
  end if;
  if nullif(btrim(p_name), '') is null then
    raise exception 'Company name is required.' using errcode = '22023';
  end if;
  if length(btrim(p_name)) > 160 or length(coalesce(p_email,'')) > 254
     or length(coalesce(p_phone,'')) > 40 or length(coalesce(p_address,'')) > 500 then
    raise exception 'One or more company fields exceed the allowed length.' using errcode = '22023';
  end if;
  if p_email is not null and btrim(p_email) <> ''
     and p_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid company email address is required.' using errcode = '22023';
  end if;

  select * into v_old
  from public.companies
  where id = p_company_id
  for update;

  if not found then
    raise exception 'Company not found.' using errcode = 'P0002';
  end if;

  if p_is_active is distinct from v_old.is_active
     and not public.hv_has_platform_permission('companies_suspend') then
    raise exception 'Missing permission: companies_suspend' using errcode='42501';
  end if;
  if (v_old.name is distinct from btrim(p_name)
      or v_old.email is distinct from nullif(btrim(coalesce(p_email,'')), '')
      or v_old.phone is distinct from nullif(btrim(coalesce(p_phone,'')), '')
      or v_old.address is distinct from nullif(btrim(coalesce(p_address,'')), ''))
     and not public.hv_has_platform_permission('companies_edit') then
    raise exception 'Missing permission: companies_edit' using errcode='42501';
  end if;

  update public.companies
  set name = btrim(p_name),
      email = nullif(btrim(coalesce(p_email,'')), ''),
      phone = nullif(btrim(coalesce(p_phone,'')), ''),
      address = nullif(btrim(coalesce(p_address,'')), ''),
      is_active = coalesce(p_is_active, v_old.is_active),
      updated_at = now()
  where id = p_company_id
  returning * into v_new;

  v_action := case
    when v_old.is_active is distinct from v_new.is_active then
      case when v_new.is_active then 'company_reactivated' else 'company_deactivated' end
    else 'company_profile_updated'
  end;

  insert into public.platform_company_audit_logs
    (company_id, action, old_values, new_values, performed_by)
  values (
    p_company_id,
    v_action,
    jsonb_build_object('name',v_old.name,'email',v_old.email,'phone',v_old.phone,'address',v_old.address,'is_active',v_old.is_active),
    jsonb_build_object('name',v_new.name,'email',v_new.email,'phone',v_new.phone,'address',v_new.address,'is_active',v_new.is_active),
    v_actor
  );

  return jsonb_build_object(
    'company_id', v_new.id,
    'name', v_new.name,
    'email', v_new.email,
    'phone', v_new.phone,
    'address', v_new.address,
    'is_active', v_new.is_active,
    'updated_at', v_new.updated_at
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_can_read_published_listing_media(p_bucket_id text, p_object_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_bucket_id = 'marketplace-listing-media' THEN EXISTS (
      SELECT 1
      FROM public.marketplace_listings l
      WHERE l.publication_status = 'published'
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            coalesce(l.listing_data -> 'photos', '[]'::jsonb)
          ) photo(value)
          WHERE photo.value ->> 'path' = p_object_name
        )
    )
    WHEN p_bucket_id = 'property-media' THEN EXISTS (
      SELECT 1
      FROM public.marketplace_listings l
      WHERE (
          l.publication_status = 'published'
          OR (
            l.publication_status = 'pending_review'
            AND public.hv_has_platform_permission('manage_listings_review')
          )
        )
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            coalesce(l.listing_data -> 'photos', '[]'::jsonb)
          ) photo(value)
          WHERE photo.value ->> 'path' = p_object_name
        )
    )
    ELSE false
  END;
$function$
;


DROP POLICY IF EXISTS platform_rbac_reservations_select ON public.reservations;
CREATE POLICY platform_rbac_reservations_select ON public.reservations FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('manage_bookings'));
DROP POLICY IF EXISTS platform_rbac_company_conversions_select ON public.company_account_conversions;
CREATE POLICY platform_rbac_company_conversions_select ON public.company_account_conversions FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('companies_convert'));
DROP POLICY IF EXISTS platform_rbac_company_conversion_events_select ON public.company_account_conversion_events;
CREATE POLICY platform_rbac_company_conversion_events_select ON public.company_account_conversion_events FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('companies_convert'));

DROP POLICY IF EXISTS platform_rbac_employee_departments_select ON public.employee_departments;
CREATE POLICY platform_rbac_employee_departments_select ON public.employee_departments FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view') OR company_id=(SELECT current_user_company_id()));
DROP POLICY IF EXISTS platform_rbac_maintenance_requests_select ON public.maintenance_requests;
CREATE POLICY platform_rbac_maintenance_requests_select ON public.maintenance_requests FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_maintenance_requests_update ON public.maintenance_requests;
CREATE POLICY platform_rbac_maintenance_requests_update ON public.maintenance_requests FOR UPDATE TO authenticated
USING (public.hv_has_platform_permission('operations_manage')) WITH CHECK (public.hv_has_platform_permission('operations_manage'));
DROP POLICY IF EXISTS platform_rbac_maintenance_activity_select ON public.maintenance_request_activity;
CREATE POLICY platform_rbac_maintenance_activity_select ON public.maintenance_request_activity FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_maintenance_photos_select ON public.maintenance_request_photos;
CREATE POLICY platform_rbac_maintenance_photos_select ON public.maintenance_request_photos FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('operations_view')
  OR (
    company_id=(SELECT current_user_company_id())
    AND EXISTS (
      SELECT 1 FROM public.maintenance_requests mr
      WHERE mr.id=maintenance_request_photos.maintenance_request_id
        AND mr.company_id=maintenance_request_photos.company_id
        AND (public.is_super_admin() OR public.can_manage_company_users() OR mr.assigned_to=(SELECT auth.uid()))
    )
  )
);

DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_select ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_select ON public.housekeeping_tasks FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_insert ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_insert ON public.housekeeping_tasks FOR INSERT TO authenticated
WITH CHECK (public.hv_has_platform_permission('operations_manage') AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id=housekeeping_tasks.task_id));
DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_update ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_update ON public.housekeeping_tasks FOR UPDATE TO authenticated
USING (public.hv_has_platform_permission('operations_manage')) WITH CHECK (public.hv_has_platform_permission('operations_manage') AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id=housekeeping_tasks.task_id));
DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_delete ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_delete ON public.housekeeping_tasks FOR DELETE TO authenticated
USING (public.hv_has_platform_permission('operations_manage'));

DROP POLICY IF EXISTS platform_rbac_housekeeping_photos_select ON public.housekeeping_task_photos;
CREATE POLICY platform_rbac_housekeeping_photos_select ON public.housekeeping_task_photos FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('operations_view')
  OR (
    company_id=(SELECT current_user_company_id())
    AND EXISTS (
      SELECT 1 FROM public.housekeeping_tasks ht
      JOIN public.tasks t ON t.id=ht.task_id
      WHERE ht.task_id=housekeeping_task_photos.task_id
        AND t.company_id=housekeeping_task_photos.company_id
        AND (public.is_super_admin() OR public.can_manage_company_users() OR t.assigned_to=(SELECT auth.uid()))
    )
  )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_photos_insert ON public.housekeeping_task_photos;
CREATE POLICY platform_rbac_housekeeping_photos_insert ON public.housekeeping_task_photos FOR INSERT TO authenticated
WITH CHECK (
  uploaded_by=(SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.housekeeping_tasks ht
    JOIN public.tasks t ON t.id=ht.task_id
    WHERE ht.task_id=housekeeping_task_photos.task_id
      AND t.company_id=housekeeping_task_photos.company_id
      AND (
        public.hv_has_platform_permission('operations_manage')
        OR (
          housekeeping_task_photos.company_id=(SELECT current_user_company_id())
          AND (public.is_super_admin() OR public.can_manage_company_users() OR t.assigned_to=(SELECT auth.uid()))
        )
      )
  )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_photos_delete ON public.housekeeping_task_photos;
CREATE POLICY platform_rbac_housekeeping_photos_delete ON public.housekeeping_task_photos FOR DELETE TO authenticated
USING (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (public.is_super_admin() OR public.can_manage_company_users())
  )
);

DROP POLICY IF EXISTS platform_rbac_tasks_select ON public.tasks;
CREATE POLICY platform_rbac_tasks_select ON public.tasks FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_tasks_insert ON public.tasks;
CREATE POLICY platform_rbac_tasks_insert ON public.tasks FOR INSERT TO authenticated
WITH CHECK (public.hv_has_platform_permission('operations_manage') AND created_by=(SELECT auth.uid()));
DROP POLICY IF EXISTS platform_rbac_tasks_update ON public.tasks;
CREATE POLICY platform_rbac_tasks_update ON public.tasks FOR UPDATE TO authenticated
USING (public.hv_has_platform_permission('operations_manage')) WITH CHECK (public.hv_has_platform_permission('operations_manage'));
DROP POLICY IF EXISTS platform_rbac_tasks_delete ON public.tasks;
CREATE POLICY platform_rbac_tasks_delete ON public.tasks FOR DELETE TO authenticated
USING (public.hv_has_platform_permission('operations_manage'));

DROP POLICY IF EXISTS platform_rbac_task_comments_select ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_select ON public.task_comments FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('operations_view')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (
      public.is_super_admin() OR public.can_manage_company_users()
      OR EXISTS (
        SELECT 1 FROM public.tasks t
        WHERE t.id=task_comments.task_id AND t.company_id=task_comments.company_id
          AND t.assigned_to=(SELECT auth.uid())
      )
    )
  )
);
DROP POLICY IF EXISTS platform_rbac_task_comments_insert ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_insert ON public.task_comments FOR INSERT TO authenticated
WITH CHECK (
  author_id=(SELECT auth.uid())
  AND (
    public.hv_has_platform_permission('operations_manage')
    OR (
      company_id=(SELECT current_user_company_id())
      AND (
        public.is_super_admin() OR public.can_manage_company_users()
        OR EXISTS (
          SELECT 1 FROM public.tasks t
          WHERE t.id=task_comments.task_id AND t.company_id=task_comments.company_id
            AND t.assigned_to=(SELECT auth.uid())
        )
      )
    )
  )
);
DROP POLICY IF EXISTS platform_rbac_task_comments_delete ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_delete ON public.task_comments FOR DELETE TO authenticated
USING (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (
      public.is_super_admin() OR public.can_manage_company_users() OR author_id=(SELECT auth.uid())
    )
  )
);

CREATE OR REPLACE FUNCTION public.platform_admin_finalize_company_conversion(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_conversion public.company_account_conversions%rowtype;
  v_recipient public.profiles%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_listing_count integer:=0;
  v_review_count integer:=0;
  v_booking_count integer:=0;
  v_booking_reassigned_count integer:=0;
  v_host_earnings_count integer:=0;
  v_host_payouts_count integer:=0;
  v_profile_count integer:=0;
  v_old_host jsonb:='{}'::jsonb;
  v_old_company_host jsonb:='{}'::jsonb;
  v_source_account_status text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,0));
  PERFORM 1 FROM public.companies WHERE id=p_company_id FOR UPDATE;

  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('companies_convert') THEN RAISE EXCEPTION 'Company conversion permission required.' USING ERRCODE='42501'; END IF;

  SELECT * INTO v_conversion FROM public.company_account_conversions WHERE company_id=p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No company conversion request was found.'; END IF;
  IF v_conversion.status='completed' THEN
    RETURN jsonb_build_object('success',true,'already_completed',true,'conversion_id',v_conversion.id,
      'conversion_type',v_conversion.conversion_type,'status',v_conversion.status);
  END IF;
  IF v_conversion.status NOT IN ('awaiting_subscription','ready_to_finalize') THEN
    RAISE EXCEPTION 'This conversion is not ready to finalize.';
  END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=v_conversion.recipient_user_id AND is_active=true FOR UPDATE;
  IF NOT FOUND OR v_recipient.company_id IS DISTINCT FROM p_company_id THEN
    RAISE EXCEPTION 'The selected recipient is no longer an active member of this company.';
  END IF;

  IF v_conversion.conversion_type='individual_saas' THEN
    IF v_conversion.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=v_conversion.target_billing_account_id
        AND a.owner_user_id=v_conversion.recipient_user_id
        AND a.account_type='personal' AND a.status='active'
    ) THEN RAISE EXCEPTION 'The recipient Individual SaaS billing account is not active.'; END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.marketplace_host_accounts h
      WHERE h.user_id=v_conversion.recipient_user_id AND h.status='active'
    ) THEN RAISE EXCEPTION 'An approved individual Marketplace Host account is required.'; END IF;

    SELECT s.* INTO v_subscription
    FROM public.subscriptions s
    JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
    WHERE s.billing_account_id=v_conversion.target_billing_account_id
      AND s.status IN ('active','grace_period','complimentary')
      AND s.unit_count BETWEEN 1 AND 20
      AND (s.status='complimentary' OR (s.current_period_end IS NOT NULL AND s.current_period_end + interval '7 days'>now()))
    ORDER BY s.current_period_end DESC LIMIT 1 FOR UPDATE OF s;
    IF NOT FOUND THEN RAISE EXCEPTION 'The recipient must complete an active Individual SaaS subscription before final conversion.'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_conversion.target_billing_account_id
        AND m.user_id<>v_conversion.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalizing the conversion.';
    END IF;

    SELECT count(*)::integer INTO v_active_company_properties
    FROM public.properties p WHERE p.company_id=p_company_id AND lower(pg_catalog.btrim(p.status))='active';
    SELECT count(*)::integer INTO v_active_personal_properties
    FROM public.properties p WHERE p.billing_account_id=v_conversion.target_billing_account_id
      AND p.company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(p.status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 OR v_subscription.unit_count<v_required_units THEN
      RAISE EXCEPTION 'The Individual SaaS subscription capacity is below the total active property count (% active properties). Upgrade the plan or deactivate properties before finalizing.',v_required_units;
    END IF;

    PERFORM set_config('hostavation.company_conversion_transfer',v_conversion.id::text,true);
    UPDATE public.properties SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_amenities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_beds SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_details SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_inventory SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_locations SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_media SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_utilities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    PERFORM set_config('hostavation.company_conversion_transfer','',true);
  END IF;

  SELECT to_jsonb(h) INTO v_old_host FROM public.marketplace_host_accounts h
  WHERE h.user_id=v_conversion.recipient_user_id;
  SELECT to_jsonb(ch) INTO v_old_company_host FROM public.marketplace_company_host_accounts ch
  WHERE ch.company_id=p_company_id;

  UPDATE public.marketplace_host_accounts
  SET host_type=CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      status='active',approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,v_actor),
      suspended_at=NULL,suspension_reason=NULL,updated_at=now()
  WHERE user_id=v_conversion.recipient_user_id;

  INSERT INTO public.marketplace_host_admin_audit_logs(
    host_user_id,action,reason,old_values,new_values,performed_by
  ) VALUES (
    v_conversion.recipient_user_id,'company_conversion_finalized',
    'Company account converted to '||v_conversion.conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      'status','active','source_company_id',p_company_id,'conversion_id',v_conversion.id),
    v_actor
  );

  UPDATE public.marketplace_company_host_accounts
  SET status='suspended',suspended_at=now(),
      suspension_reason='Company converted to an individual host account',updated_at=now()
  WHERE company_id=p_company_id AND status<>'suspended';

  UPDATE public.marketplace_listings
  SET host_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE company_id=p_company_id AND host_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_listing_count=ROW_COUNT;

  UPDATE public.marketplace_reviews r
  SET reviewee_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE r.reviewer_role='guest'
    AND r.listing_id IN (SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id)
    AND r.reviewee_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_review_count=ROW_COUNT;

  SELECT count(*)::integer INTO v_booking_count
  FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
  WHERE l.company_id=p_company_id;
  SELECT count(*)::integer INTO v_host_earnings_count
  FROM public.host_earnings e
  WHERE e.booking_id IN (
    SELECT b.id FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );
  SELECT count(*)::integer INTO v_host_payouts_count
  FROM public.host_payouts p
  WHERE p.host_user_id IN (
    SELECT DISTINCT b.host_user_id
    FROM public.booking_core b
    JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );

  -- Reassign unsettled marketplace bookings to the new host. Earnings-backed bookings
  -- retain their original host attribution so completed financial history is unchanged.
  UPDATE public.booking_core b
  SET host_user_id=v_conversion.recipient_user_id
  WHERE b.listing_id IN (
    SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id
  )
    AND b.host_user_id IS DISTINCT FROM v_conversion.recipient_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.host_earnings e WHERE e.booking_id=b.id
    );
  GET DIAGNOSTICS v_booking_reassigned_count=ROW_COUNT;

  IF v_conversion.conversion_type='individual_saas' THEN
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND id<>v_conversion.recipient_user_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.profiles
    SET role='owner',company_saas_access=false,is_super_admin=false
    WHERE id=v_conversion.recipient_user_id AND company_id=p_company_id;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id AND user_id<>v_conversion.recipient_user_id;
  ELSE
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id;
  END IF;

  SELECT count(*)::integer INTO v_profile_count
  FROM public.profiles
  WHERE company_id=p_company_id AND company_saas_access=true
    AND coalesce(is_platform_admin,false)=false;

  IF v_conversion.source_billing_account_id IS NOT NULL THEN
    SELECT status INTO v_source_account_status FROM public.billing_accounts
    WHERE id=v_conversion.source_billing_account_id FOR UPDATE;
    DELETE FROM public.billing_account_members WHERE billing_account_id=v_conversion.source_billing_account_id;
    UPDATE public.billing_accounts SET status='closed',updated_at=now()
    WHERE id=v_conversion.source_billing_account_id AND status<>'closed';
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,old_values,new_values
    ) VALUES (
      v_conversion.source_billing_account_id,v_actor,'platform_admin',
      'company_account_closed_by_conversion','billing_account',v_conversion.source_billing_account_id,
      'Company SaaS billing access closed after conversion.',
      jsonb_build_object('status',v_source_account_status),
      jsonb_build_object('status','closed','conversion_id',v_conversion.id)
    );
  END IF;

  UPDATE public.company_account_conversions
  SET status='completed',finalized_by=v_actor,completed_at=now(),updated_at=now(),
      snapshot=coalesce(snapshot,'{}'::jsonb)||jsonb_build_object(
        'active_company_properties',v_active_company_properties,
        'active_personal_properties',v_active_personal_properties,
        'required_unit_count',v_required_units,
        'marketplace_listings_transferred',v_listing_count,
        'guest_reviews_reassigned',v_review_count,
        'marketplace_bookings_visible_to_recipient',v_booking_count,
        'marketplace_bookings_transferred',v_booking_reassigned_count,
        'host_earnings_preserved',v_host_earnings_count,
        'host_payouts_preserved',v_host_payouts_count,
        'profiles_remaining_in_company',v_profile_count,
        'unsettled_bookings_transferred',v_booking_reassigned_count,
        'settled_booking_host_user_id_preserved',true,
        'company_host_account_suspended',true
      )
  WHERE id=v_conversion.id;

  INSERT INTO public.company_account_conversion_events(
    conversion_id,company_id,event_type,details,performed_by
  ) VALUES (
    v_conversion.id,p_company_id,'conversion_completed',
    jsonb_build_object('conversion_type',v_conversion.conversion_type,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count,
      'settled_booking_host_user_id_preserved',true,
      'host_earnings_and_payouts_not_reassigned',true),
    v_actor
  );

  INSERT INTO public.platform_company_audit_logs(company_id,action,old_values,new_values,performed_by)
  VALUES (
    p_company_id,'company_converted_to_individual_host',
    jsonb_build_object('conversion_status',v_conversion.status,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'company_host',coalesce(v_old_company_host,'{}'::jsonb)),
    jsonb_build_object('conversion_id',v_conversion.id,'conversion_type',v_conversion.conversion_type,
      'conversion_status','completed','recipient_user_id',v_conversion.recipient_user_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count),
    v_actor
  );

  IF v_conversion.target_billing_account_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values
    ) VALUES (
      v_conversion.target_billing_account_id,v_actor,'platform_admin',
      'personal_account_received_company_properties','company_conversion',v_conversion.id,
      'Individual SaaS conversion completed.',
      jsonb_build_object('company_id',p_company_id,'property_count',v_active_company_properties)
    );
  END IF;

  RETURN jsonb_build_object('success',true,'conversion_id',v_conversion.id,
    'conversion_type',v_conversion.conversion_type,'status','completed',
    'marketplace_listings_transferred',v_listing_count,'guest_reviews_reassigned',v_review_count,
    'marketplace_bookings_visible_to_recipient',v_booking_count,
    'host_earnings_preserved',v_host_earnings_count,'host_payouts_preserved',v_host_payouts_count);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_prepare_company_conversion(p_company_id uuid, p_recipient_user_id uuid, p_conversion_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_company public.companies%rowtype;
  v_recipient public.profiles%rowtype;
  v_existing public.company_account_conversions%rowtype;
  v_source_id uuid;
  v_source_count integer:=0;
  v_source_subscriptions integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_open_purchase_requests integer:=0;
  v_open_maintenance_requests integer:=0;
  v_wallet_balance numeric(14,2):=0;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_personal_account public.billing_accounts%rowtype;
  v_personal_count integer:=0;
  v_personal_created boolean:=false;
  v_active_sub_count integer:=0;
  v_subscription public.subscriptions%rowtype;
  v_conversion_id uuid;
  v_status text;
  v_host public.marketplace_host_accounts%rowtype;
  v_old_host jsonb:='{}'::jsonb;
  v_host_type text;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('companies_convert') THEN RAISE EXCEPTION 'Company conversion permission required.' USING ERRCODE='42501'; END IF;
  IF p_conversion_type NOT IN ('individual_saas','marketplace_host') THEN RAISE EXCEPTION 'Unsupported conversion type.'; END IF;

  SELECT * INTO v_company FROM public.companies WHERE id=p_company_id FOR UPDATE;
  IF NOT FOUND OR v_company.is_active IS DISTINCT FROM true THEN RAISE EXCEPTION 'An active company is required for conversion.'; END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=p_recipient_user_id AND company_id=p_company_id AND is_active=true
  FOR UPDATE;
  IF NOT FOUND OR coalesce(v_recipient.is_platform_admin,false) THEN
    RAISE EXCEPTION 'Select an active regular company member as the new individual host.';
  END IF;

  SELECT * INTO v_existing FROM public.company_account_conversions
  WHERE company_id=p_company_id AND status<>'cancelled' FOR UPDATE;
  IF FOUND THEN
    IF v_existing.recipient_user_id=p_recipient_user_id
       AND v_existing.conversion_type=p_conversion_type
       AND v_existing.status IN ('awaiting_subscription','ready_to_finalize') THEN
      RETURN jsonb_build_object('success',true,'already_prepared',true,
        'conversion_id',v_existing.id,'conversion_type',v_existing.conversion_type,
        'status',v_existing.status,'target_billing_account_id',v_existing.target_billing_account_id,
        'required_unit_count',coalesce((v_existing.snapshot->>'required_unit_count')::integer,1));
    END IF;
    RAISE EXCEPTION 'This company already has a pending or completed conversion.';
  END IF;

  SELECT count(*)::integer INTO v_source_count FROM public.billing_accounts
  WHERE company_id=p_company_id AND account_type='company' AND status<>'closed';
  IF v_source_count>1 THEN RAISE EXCEPTION 'More than one open company billing account exists. Resolve billing account duplication before conversion.'; END IF;

  IF v_source_count=1 THEN
    SELECT id INTO v_source_id FROM public.billing_accounts
    WHERE company_id=p_company_id AND account_type='company' AND status<>'closed'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    SELECT count(*)::integer INTO v_source_subscriptions FROM public.subscriptions
    WHERE billing_account_id=v_source_id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_source_subscriptions>0 THEN RAISE EXCEPTION 'Resolve or cancel the company subscription before conversion. Existing subscription history will be preserved.'; END IF;

    SELECT count(*)::integer INTO v_open_invoices FROM public.invoices
    WHERE billing_account_id=v_source_id AND status IN ('draft','issued','overdue');
    SELECT count(*)::integer INTO v_pending_payments FROM public.payments
    WHERE billing_account_id=v_source_id AND status IN ('pending','processing');
    SELECT count(*)::integer INTO v_pending_transfers FROM public.bank_transfer_submissions
    WHERE billing_account_id=v_source_id AND status='submitted';
    SELECT coalesce(sum(balance),0) INTO v_wallet_balance FROM public.wallets
    WHERE billing_account_id=v_source_id;
    IF v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
      RAISE EXCEPTION 'Resolve outstanding company billing items before conversion (invoices %, payments %, bank transfers %, wallet balance %).',
        v_open_invoices,v_pending_payments,v_pending_transfers,v_wallet_balance;
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_open_purchase_requests FROM public.maintenance_purchase_requests
  WHERE company_id=p_company_id AND status IN ('draft','pending_approval','approved','partially_received');
  SELECT count(*)::integer INTO v_open_maintenance_requests FROM public.maintenance_requests
  WHERE company_id=p_company_id
    AND lower(pg_catalog.btrim(status)) NOT IN ('closed','cancelled','completed');
  IF v_open_purchase_requests>0 OR v_open_maintenance_requests>0 THEN
    RAISE EXCEPTION 'Complete or cancel all open maintenance requests and maintenance purchase requests before conversion (maintenance %, purchasing %).',
      v_open_maintenance_requests,v_open_purchase_requests;
  END IF;

  IF p_conversion_type='individual_saas' THEN
    SELECT count(*)::integer INTO v_active_company_properties FROM public.properties
    WHERE company_id=p_company_id AND lower(pg_catalog.btrim(status))='active';

    SELECT count(*)::integer INTO v_personal_count FROM public.billing_accounts
    WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed';
    IF v_personal_count>1 THEN RAISE EXCEPTION 'The selected user has multiple personal billing accounts. Resolve them before conversion.'; END IF;

    IF v_personal_count=1 THEN
      SELECT * INTO v_personal_account FROM public.billing_accounts
      WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
      IF v_personal_account.status<>'active' THEN RAISE EXCEPTION 'The selected user already has a non-active personal billing account. Resolve it before conversion.'; END IF;
      IF EXISTS (SELECT 1 FROM public.company_account_conversions c
        WHERE c.target_billing_account_id=v_personal_account.id AND c.status<>'cancelled') THEN
        RAISE EXCEPTION 'The selected personal billing account is already linked to another company conversion.';
      END IF;
    ELSE
      INSERT INTO public.billing_accounts(account_name,account_type,owner_user_id,company_id,status)
      VALUES(left(coalesce(nullif(btrim(v_recipient.full_name),''),'Individual Host')||' · Individual SaaS',200),
        'personal',p_recipient_user_id,NULL,'active')
      RETURNING * INTO v_personal_account;
      v_personal_created:=true;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_personal_account.id
        AND m.user_id<>p_recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The selected personal billing account has other members. Remove them before converting the company.';
    END IF;

    INSERT INTO public.billing_account_members(billing_account_id,user_id,member_role,added_by)
    VALUES(v_personal_account.id,p_recipient_user_id,'owner',v_actor)
    ON CONFLICT (billing_account_id,user_id) DO UPDATE SET member_role='owner';

    INSERT INTO public.wallets(billing_account_id,currency,balance)
    VALUES(v_personal_account.id,'EGP',0) ON CONFLICT DO NOTHING;

    SELECT count(*)::integer INTO v_active_personal_properties FROM public.properties
    WHERE billing_account_id=v_personal_account.id AND company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 THEN
      RAISE EXCEPTION 'Individual SaaS plans support up to 20 active properties. This company has % active properties and the selected user already has % active personal properties. Reduce the active count before conversion.',
        v_active_company_properties,v_active_personal_properties;
    END IF;

    SELECT count(*)::integer INTO v_active_sub_count FROM public.subscriptions
    WHERE billing_account_id=v_personal_account.id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_active_sub_count>1 THEN RAISE EXCEPTION 'The selected personal account has multiple current or pending subscriptions. Resolve them before conversion.'; END IF;
    IF v_active_sub_count=1 THEN
      SELECT s.* INTO v_subscription FROM public.subscriptions s
      WHERE s.billing_account_id=v_personal_account.id
        AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
      IF v_subscription.status IN ('active','grace_period')
         AND v_subscription.current_period_end + interval '7 days'>now()
         AND v_subscription.unit_count>=v_required_units THEN
        v_status:='ready_to_finalize';
      ELSIF v_subscription.status IN ('active','grace_period') THEN
        RAISE EXCEPTION 'The selected user already has an Individual SaaS subscription, but its capacity is below the combined active property count. Upgrade or resolve that subscription first.';
      ELSE
        RAISE EXCEPTION 'The selected personal account has a pending, suspended, or past-due subscription. Resolve it before conversion.';
      END IF;
    ELSE
      v_status:='awaiting_subscription';
    END IF;
    v_host_type:='saas_linked';
  ELSE
    v_status:='ready_to_finalize';
    v_host_type:='standalone';
  END IF;

  SELECT * INTO v_host FROM public.marketplace_host_accounts WHERE user_id=p_recipient_user_id FOR UPDATE;
  v_old_host:=CASE WHEN FOUND THEN to_jsonb(v_host) ELSE '{}'::jsonb END;
  IF FOUND THEN
    UPDATE public.marketplace_host_accounts
    SET host_type=v_host_type,status='active',approved_at=coalesce(approved_at,now()),
      approved_by=coalesce(approved_by,v_actor),suspended_at=NULL,suspension_reason=NULL,updated_at=now()
    WHERE user_id=p_recipient_user_id;
  ELSE
    INSERT INTO public.marketplace_host_accounts(user_id,host_type,status,approved_at,approved_by)
    VALUES(p_recipient_user_id,v_host_type,'active',now(),v_actor);
  END IF;

  INSERT INTO public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by)
  VALUES(p_recipient_user_id,'company_conversion_prepared',
    'Platform Admin prepared company conversion to '||p_conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',v_host_type,'status','active','company_id',p_company_id),v_actor);

  INSERT INTO public.company_account_conversions(
    company_id,recipient_user_id,conversion_type,status,source_billing_account_id,target_billing_account_id,
    target_billing_account_created,requested_by,snapshot
  ) VALUES(
    p_company_id,p_recipient_user_id,p_conversion_type,v_status,v_source_id,
    CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
    v_personal_created,v_actor,
    jsonb_build_object('active_company_properties',v_active_company_properties,
      'active_personal_properties',v_active_personal_properties,'required_unit_count',v_required_units,
      'company_open_purchase_requests',v_open_purchase_requests,'source_open_invoices',v_open_invoices,
      'source_pending_payments',v_pending_payments,'source_pending_bank_transfers',v_pending_transfers,
      'source_wallet_balance',v_wallet_balance)
  ) RETURNING id INTO v_conversion_id;

  INSERT INTO public.company_account_conversion_events(conversion_id,company_id,event_type,details,performed_by)
  VALUES(v_conversion_id,p_company_id,'conversion_prepared',
    jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id,
      'status',v_status,'source_billing_account_id',v_source_id,
      'target_billing_account_id',CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
      'target_billing_account_created',v_personal_created,'required_unit_count',v_required_units),v_actor);

  IF v_source_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values)
    VALUES(v_source_id,v_actor,'platform_admin','company_conversion_prepared','company_conversion',v_conversion_id,
      'Company conversion prepared; source billing account remains active until finalization.',
      jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id));
  END IF;

  IF v_status='ready_to_finalize' THEN
    v_result:=public.platform_admin_finalize_company_conversion(p_company_id);
    RETURN v_result||jsonb_build_object('prepared',true,'required_unit_count',v_required_units);
  END IF;

  RETURN jsonb_build_object('success',true,'prepared',true,'conversion_id',v_conversion_id,
    'conversion_type',p_conversion_type,'status',v_status,'recipient_user_id',p_recipient_user_id,
    'target_billing_account_id',v_personal_account.id,'target_billing_account_created',v_personal_created,
    'required_unit_count',v_required_units,
    'next_step','The recipient must complete the Individual SaaS subscription checkout. Platform Admin can finalize after XPay confirms payment.');
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_update_employee_role(p_target_user_id uuid, p_new_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor_id uuid;
    v_target_company_id uuid;
    v_old_role text;
BEGIN
    v_actor_id := auth.uid();

    -- Require an authenticated user
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT public.hv_has_platform_permission('users_edit') THEN RAISE EXCEPTION 'Platform user edit permission required' USING ERRCODE='42501'; END IF;

    -- Only allow these two roles
    IF p_new_role NOT IN ('admin', 'employee') THEN
        RAISE EXCEPTION 'Invalid role. Only admin and employee are allowed';
    END IF;

    -- Prevent self-modification
    IF p_target_user_id = v_actor_id THEN
        RAISE EXCEPTION 'You cannot change your own role';
    END IF;

    -- Lock and validate the target profile
    SELECT
        p.company_id,
        p.role
    INTO
        v_target_company_id,
        v_old_role
    FROM public.profiles p
    WHERE p.id = p_target_user_id
      AND p.company_id IS NOT NULL
      AND p.role IN ('admin', 'employee')
      AND p.is_super_admin = false
      AND p.is_platform_admin = false
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target user not found or not eligible for role modification';
    END IF;

    -- Do not create unnecessary audit entries
    IF v_old_role = p_new_role THEN
        RETURN jsonb_build_object(
            'success', true,
            'changed', false,
            'message', 'User already has this role'
        );
    END IF;

    -- Update only the role field
    UPDATE public.profiles
    SET role = p_new_role
    WHERE id = p_target_user_id;

    -- Record the change
    INSERT INTO public.platform_role_audit_logs (
        company_id,
        target_user_id,
        changed_by,
        old_role,
        new_role
    )
    VALUES (
        v_target_company_id,
        p_target_user_id,
        v_actor_id,
        v_old_role,
        p_new_role
    );

    RETURN jsonb_build_object(
        'success', true,
        'changed', true,
        'company_id', v_target_company_id,
        'user_id', p_target_user_id,
        'old_role', v_old_role,
        'new_role', p_new_role
    );
END;
$function$
;


DROP POLICY IF EXISTS platform_rbac_maintenance_photos_insert ON public.maintenance_request_photos;
CREATE POLICY platform_rbac_maintenance_photos_insert ON public.maintenance_request_photos FOR INSERT TO authenticated
WITH CHECK (public.hv_has_platform_permission('operations_manage') AND uploaded_by=(SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.maintenance_requests mr WHERE mr.id=maintenance_request_photos.maintenance_request_id AND mr.company_id=maintenance_request_photos.company_id));
DROP POLICY IF EXISTS platform_rbac_maintenance_photos_delete ON public.maintenance_request_photos;
CREATE POLICY platform_rbac_maintenance_photos_delete ON public.maintenance_request_photos FOR DELETE TO authenticated
USING (public.hv_has_platform_permission('operations_manage'));

DROP POLICY IF EXISTS platform_rbac_task_comments_update ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_update ON public.task_comments FOR UPDATE TO authenticated
USING (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (public.is_super_admin() OR public.can_manage_company_users() OR author_id=(SELECT auth.uid()))
  )
)
WITH CHECK (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (public.is_super_admin() OR public.can_manage_company_users() OR author_id=(SELECT auth.uid()))
  )
);

DROP POLICY IF EXISTS platform_rbac_housekeeping_storage_select ON storage.objects;
CREATE POLICY platform_rbac_housekeeping_storage_select ON storage.objects FOR SELECT TO authenticated
USING (
 bucket_id='housekeeping-photos'
 AND array_length(storage.foldername(name),1)=3
 AND (storage.foldername(name))[3]=ANY(ARRAY['Before','During','After'])
 AND EXISTS (
   SELECT 1 FROM public.housekeeping_tasks ht JOIN public.tasks t ON t.id=ht.task_id
   WHERE t.id::text=(storage.foldername(objects.name))[2]
     AND t.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_view')
 )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_storage_insert ON storage.objects;
CREATE POLICY platform_rbac_housekeeping_storage_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
 bucket_id='housekeeping-photos'
 AND array_length(storage.foldername(name),1)=3
 AND (storage.foldername(name))[3]=ANY(ARRAY['Before','During','After'])
 AND EXISTS (
   SELECT 1 FROM public.housekeeping_tasks ht JOIN public.tasks t ON t.id=ht.task_id
   WHERE t.id::text=(storage.foldername(objects.name))[2]
     AND t.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_storage_delete ON storage.objects;
CREATE POLICY platform_rbac_housekeeping_storage_delete ON storage.objects FOR DELETE TO authenticated
USING (
 bucket_id='housekeeping-photos'
 AND array_length(storage.foldername(name),1)=3
 AND (storage.foldername(name))[3]=ANY(ARRAY['Before','During','After'])
 AND EXISTS (
   SELECT 1 FROM public.housekeeping_tasks ht JOIN public.tasks t ON t.id=ht.task_id
   WHERE t.id::text=(storage.foldername(objects.name))[2]
     AND t.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);

DROP POLICY IF EXISTS platform_rbac_maintenance_storage_select ON storage.objects;
CREATE POLICY platform_rbac_maintenance_storage_select ON storage.objects FOR SELECT TO authenticated
USING (
 bucket_id='maintenance-photos'
 AND array_length(storage.foldername(name),1)=3
 AND lower((storage.foldername(name))[3])=ANY(ARRAY['before','during','after'])
 AND EXISTS (
   SELECT 1 FROM public.maintenance_requests mr
   WHERE mr.id::text=(storage.foldername(objects.name))[2]
     AND mr.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_view')
 )
);
DROP POLICY IF EXISTS platform_rbac_maintenance_storage_insert ON storage.objects;
CREATE POLICY platform_rbac_maintenance_storage_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
 bucket_id='maintenance-photos'
 AND array_length(storage.foldername(name),1)=3
 AND lower((storage.foldername(name))[3])=ANY(ARRAY['before','during','after'])
 AND EXISTS (
   SELECT 1 FROM public.maintenance_requests mr
   WHERE mr.id::text=(storage.foldername(objects.name))[2]
     AND mr.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);
DROP POLICY IF EXISTS platform_rbac_maintenance_storage_delete ON storage.objects;
CREATE POLICY platform_rbac_maintenance_storage_delete ON storage.objects FOR DELETE TO authenticated
USING (
 bucket_id='maintenance-photos'
 AND array_length(storage.foldername(name),1)=3
 AND lower((storage.foldername(name))[3])=ANY(ARRAY['before','during','after'])
 AND EXISTS (
   SELECT 1 FROM public.maintenance_requests mr
   WHERE mr.id::text=(storage.foldername(objects.name))[2]
     AND mr.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);


-- Review moderation writes are RPC-only so moderators cannot alter review
-- content, authorship, ratings or report identity through direct table updates.
DROP POLICY IF EXISTS platform_rbac_review_reports_update ON public.marketplace_review_reports;
DROP POLICY IF EXISTS platform_rbac_reviews_update ON public.marketplace_reviews;

CREATE OR REPLACE FUNCTION public.hv_platform_moderate_review(p_review_id uuid,p_moderation_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_old_status text;
BEGIN
  IF NOT public.hv_has_platform_permission('marketplace_moderate') THEN
    RAISE EXCEPTION 'Marketplace moderation permission required.' USING ERRCODE='42501';
  END IF;
  IF p_review_id IS NULL OR p_moderation_status IS NULL OR p_moderation_status NOT IN ('visible','hidden','removed') THEN
    RAISE EXCEPTION 'Invalid review moderation request.' USING ERRCODE='22023';
  END IF;
  SELECT moderation_status INTO v_old_status
  FROM public.marketplace_reviews WHERE id=p_review_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review not found.' USING ERRCODE='P0002'; END IF;
  IF v_old_status IS DISTINCT FROM p_moderation_status THEN
    UPDATE public.marketplace_reviews
    SET moderation_status=p_moderation_status,updated_at=now()
    WHERE id=p_review_id;
    INSERT INTO public.marketplace_review_moderation_audit(
      review_id,action,old_value,new_value,performed_by
    ) VALUES(p_review_id,'review_status_changed',v_old_status,p_moderation_status,(SELECT auth.uid()));
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_moderate_review(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_moderate_review(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_resolve_review_report(p_report_id uuid,p_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_old_status text;
BEGIN
  IF NOT public.hv_has_platform_permission('marketplace_moderate') THEN
    RAISE EXCEPTION 'Marketplace moderation permission required.' USING ERRCODE='42501';
  END IF;
  IF p_report_id IS NULL OR p_status IS NULL OR p_status NOT IN ('reviewing','resolved','dismissed') THEN
    RAISE EXCEPTION 'Invalid review report status.' USING ERRCODE='22023';
  END IF;
  SELECT status INTO v_old_status
  FROM public.marketplace_review_reports WHERE id=p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review report not found.' USING ERRCODE='P0002'; END IF;
  IF v_old_status IN ('resolved','dismissed') THEN
    RAISE EXCEPTION 'Closed review reports cannot be reopened.' USING ERRCODE='42501';
  END IF;
  IF p_status='reviewing' AND v_old_status<>'open' THEN
    RAISE EXCEPTION 'Only open reports can be marked reviewing.' USING ERRCODE='22023';
  END IF;
  IF v_old_status IS DISTINCT FROM p_status THEN
    UPDATE public.marketplace_review_reports
    SET status=p_status,
        resolved_at=CASE WHEN p_status IN ('resolved','dismissed') THEN now() ELSE NULL END,
        resolved_by=CASE WHEN p_status IN ('resolved','dismissed') THEN (SELECT auth.uid()) ELSE NULL END
    WHERE id=p_report_id;
    INSERT INTO public.marketplace_review_moderation_audit(
      report_id,action,old_value,new_value,performed_by
    ) VALUES(p_report_id,'report_status_changed',v_old_status,p_status,(SELECT auth.uid()));
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_resolve_review_report(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_resolve_review_report(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION private.hv_reject_marketplace_review_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Marketplace review moderation audit records are immutable.' USING ERRCODE='42501';
END;
$function$;
DROP TRIGGER IF EXISTS marketplace_review_moderation_audit_immutable ON public.marketplace_review_moderation_audit;
CREATE TRIGGER marketplace_review_moderation_audit_immutable
BEFORE UPDATE OR DELETE ON public.marketplace_review_moderation_audit
FOR EACH ROW EXECUTE FUNCTION private.hv_reject_marketplace_review_audit_mutation();
REVOKE ALL ON FUNCTION private.hv_reject_marketplace_review_audit_mutation() FROM PUBLIC,anon,authenticated,service_role;


-- Remove permissive legacy policies. PostgreSQL ORs permissive policies, so
-- leaving these in place would let legacy is_platform_admin flags bypass RBAC.
DROP POLICY IF EXISTS "Platform admins read signup requests" ON public.account_signup_requests;
DROP POLICY IF EXISTS account_signup_requests_platform_admin_select ON public.account_signup_requests;
DROP POLICY IF EXISTS booking_core_platform_admin_dashboard_read ON public.booking_core;
DROP POLICY IF EXISTS "Super admin inserts companies" ON public.companies;
DROP POLICY IF EXISTS "Super admin reads all companies" ON public.companies;
DROP POLICY IF EXISTS "Super admin updates companies" ON public.companies;
DROP POLICY IF EXISTS company_account_conversion_events_platform_read ON public.company_account_conversion_events;
DROP POLICY IF EXISTS company_account_conversions_platform_read ON public.company_account_conversions;
DROP POLICY IF EXISTS employee_departments_select_company_scope ON public.employee_departments;
DROP POLICY IF EXISTS housekeeping_photos_delete ON public.housekeeping_task_photos;
DROP POLICY IF EXISTS housekeeping_photos_insert ON public.housekeeping_task_photos;
DROP POLICY IF EXISTS housekeeping_photos_select ON public.housekeeping_task_photos;
DROP POLICY IF EXISTS housekeeping_tasks_insert ON public.housekeeping_tasks;
DROP POLICY IF EXISTS housekeeping_tasks_select ON public.housekeeping_tasks;
DROP POLICY IF EXISTS maintenance_activity_select_company ON public.maintenance_request_activity;
DROP POLICY IF EXISTS maintenance_photos_select_company ON public.maintenance_request_photos;
DROP POLICY IF EXISTS maintenance_requests_select_company ON public.maintenance_requests;
DROP POLICY IF EXISTS marketplace_host_admin_audit_read ON public.marketplace_host_admin_audit_logs;
DROP POLICY IF EXISTS hv_cohosts_read ON public.marketplace_listing_cohosts;
DROP POLICY IF EXISTS marketplace_review_moderation_audit_admin_read ON public.marketplace_review_moderation_audit;
DROP POLICY IF EXISTS marketplace_review_reports_platform_admin_select ON public.marketplace_review_reports;
DROP POLICY IF EXISTS marketplace_review_reports_platform_admin_update ON public.marketplace_review_reports;
DROP POLICY IF EXISTS marketplace_reviews_platform_admin_select ON public.marketplace_reviews;
DROP POLICY IF EXISTS marketplace_reviews_platform_admin_update ON public.marketplace_reviews;
DROP POLICY IF EXISTS payments_platform_admin_dashboard_read ON public.payments;
DROP POLICY IF EXISTS platform_company_audit_logs_admin_read ON public.platform_company_audit_logs;
DROP POLICY IF EXISTS "Super admin reads all profiles" ON public.profiles;
DROP POLICY IF EXISTS properties_platform_admin_dashboard_read ON public.properties;
DROP POLICY IF EXISTS reservation_service_fee_transactions_platform_admin_dashboard_read ON public.reservation_service_fee_transactions;
DROP POLICY IF EXISTS reservations_platform_admin_dashboard_read ON public.reservations;
DROP POLICY IF EXISTS subscriptions_platform_admin_dashboard_read ON public.subscriptions;
DROP POLICY IF EXISTS task_comments_delete ON public.task_comments;
DROP POLICY IF EXISTS task_comments_insert ON public.task_comments;
DROP POLICY IF EXISTS task_comments_select ON public.task_comments;
DROP POLICY IF EXISTS tasks_delete ON public.tasks;
DROP POLICY IF EXISTS tasks_insert ON public.tasks;
DROP POLICY IF EXISTS tasks_select ON public.tasks;
DROP POLICY IF EXISTS tasks_update ON public.tasks;

-- Co-host visibility remains scoped to the co-host, listing host, or Marketplace viewers.
DROP POLICY IF EXISTS platform_rbac_cohosts_select ON public.marketplace_listing_cohosts;
CREATE POLICY platform_rbac_cohosts_select ON public.marketplace_listing_cohosts
FOR SELECT TO authenticated
USING (
  cohost_user_id=(SELECT auth.uid())
  OR public.hv_is_listing_host(listing_id)
  OR public.hv_has_platform_permission('marketplace_view')
);


-- Support roles are authorized by their explicit permissions, not the legacy platform-admin flag.
CREATE OR REPLACE FUNCTION public.hv_support_admin_get_ticket(p_ticket_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_ticket jsonb; v_messages jsonb;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 select jsonb_build_object('id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
 'requester_name',p.full_name,'requester_phone',p.phone,'service_area',t.service_area,'category',t.category,
 'subject',t.subject,'description',t.description,'priority',t.priority,'status',t.status,
 'company_id',t.company_id,'company_name',c.name,'billing_account_id',t.billing_account_id,
 'billing_account_name',ba.account_name,'subscription_id',t.subscription_id,'booking_id',t.booking_id,
 'assigned_to',t.assigned_to,'assignee_name',ap.full_name,'created_at',t.created_at,'updated_at',t.updated_at)
 into v_ticket from public.hv_support_tickets t
 left join public.profiles p on p.id=t.requester_user_id
 left join public.companies c on c.id=t.company_id
 left join public.billing_accounts ba on ba.id=t.billing_account_id
 left join public.profiles ap on ap.id=t.assigned_to where t.id=p_ticket_id;
 if v_ticket is null then raise exception 'Ticket not found' using errcode='P0002'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_user_id',m.sender_user_id,
 'sender_name',p.full_name,'sender_role',m.sender_role,'message',m.message,
 'is_internal_note',m.is_internal_note,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
 into v_messages from public.hv_support_ticket_messages m
 left join public.profiles p on p.id=m.sender_user_id where m.ticket_id=p_ticket_id;
 return jsonb_build_object('ticket',v_ticket,'messages',v_messages);
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_admin_list_tickets(p_status text DEFAULT NULL::text, p_service_area text DEFAULT NULL::text, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_rows jsonb;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(x order by (x->>'updated_at') desc),'[]'::jsonb) into v_rows
 from (
  select jsonb_build_object(
   'id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
   'requester_name',p.full_name,'requester_phone',p.phone,'requester_role',p.role,
   'service_area',t.service_area,'category',t.category,'subject',t.subject,
   'description',t.description,'priority',t.priority,'status',t.status,
   'company_id',t.company_id,'company_name',c.name,
   'billing_account_id',t.billing_account_id,'billing_account_name',ba.account_name,
   'subscription_id',t.subscription_id,'booking_id',t.booking_id,
   'assigned_to',t.assigned_to,'assignee_name',ap.full_name,
   'created_at',t.created_at,'updated_at',t.updated_at,'last_message_at',t.last_message_at
  ) x from public.hv_support_tickets t
  left join public.profiles p on p.id=t.requester_user_id
  left join public.companies c on c.id=t.company_id
  left join public.billing_accounts ba on ba.id=t.billing_account_id
  left join public.profiles ap on ap.id=t.assigned_to
  where (p_status is null or t.status=p_status)
    and (p_service_area is null or t.service_area=p_service_area)
  order by t.updated_at desc limit greatest(1,least(coalesce(p_limit,100),250))
 ) q;
 return v_rows;
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_admin_reply(p_ticket_id uuid, p_message text, p_is_internal_note boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_message_id uuid; v_status text;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 if p_message is null or char_length(btrim(p_message))<1 or char_length(p_message)>10000 then
  raise exception 'Message must contain 1 to 10000 characters' using errcode='22023';
 end if;
 select status into v_status from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 insert into public.hv_support_ticket_messages(ticket_id,sender_user_id,sender_role,message,is_internal_note)
 values(p_ticket_id,v_actor,'support',btrim(p_message),coalesce(p_is_internal_note,false))
 returning id into v_message_id;
 update public.hv_support_tickets set last_message_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_ticket_id;
 insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,event_note)
 values(p_ticket_id,v_actor,case when coalesce(p_is_internal_note,false) then 'internal_note_added' else 'message_added' end,'Support response recorded');
 return v_message_id;
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_admin_update_ticket(p_ticket_id uuid, p_status text DEFAULT NULL::text, p_priority text DEFAULT NULL::text, p_assigned_to uuid DEFAULT NULL::uuid, p_update_assignment boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_old_status text; v_old_priority text; v_old_assignee uuid;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 if p_status is not null and p_status not in ('open','in_progress','waiting_for_customer','waiting_internal','resolved','closed') then
  raise exception 'Invalid ticket status' using errcode='22023';
 end if;
 if p_priority is not null and p_priority not in ('low','normal','high','urgent') then
  raise exception 'Invalid ticket priority' using errcode='22023';
 end if;
 if p_update_assignment and p_assigned_to is not null and not private.hv_user_has_platform_permission(p_assigned_to,'support_manage_tickets') then
  raise exception 'Assignee must be an active Support Agent or staff member with support ticket access' using errcode='22023';
 end if;
 select status,priority,assigned_to into v_old_status,v_old_priority,v_old_assignee
 from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 update public.hv_support_tickets set
  status=coalesce(p_status,status),priority=coalesce(p_priority,priority),
  assigned_to=case when p_update_assignment then p_assigned_to else assigned_to end,
  resolved_at=case when p_status='resolved' then clock_timestamp() when p_status in ('open','in_progress','waiting_for_customer','waiting_internal') then null else resolved_at end,
  closed_at=case when p_status='closed' then clock_timestamp() when p_status is not null and p_status<>'closed' then null else closed_at end,
  updated_at=clock_timestamp()
 where id=p_ticket_id;
 if p_status is not null and p_status<>v_old_status then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'status_changed',v_old_status,p_status);
 end if;
 if p_priority is not null and p_priority<>v_old_priority then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'priority_changed',v_old_priority,p_priority);
 end if;
 if p_update_assignment and p_assigned_to is distinct from v_old_assignee then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,case when p_assigned_to is null then 'unassigned' else 'assigned' end,v_old_assignee::text,p_assigned_to::text);
 end if;
 return true;
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_get_booking_details(p_booking_id uuid, p_access_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.booking_core%rowtype;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;

  if not public.hv_has_platform_permission('support_view_booking_details') then
    raise exception 'Support booking-details permission required' using errcode='42501';
  end if;

  if p_booking_id is null or p_access_reason is null
     or char_length(btrim(p_access_reason)) < 8
     or char_length(btrim(p_access_reason)) > 500 then
    raise exception 'A support reason between 8 and 500 characters is required' using errcode='22023';
  end if;

  select * into v_booking
  from public.booking_core b
  where b.id = p_booking_id
  for share;

  if not found then
    raise exception 'Booking not found' using errcode='P0002';
  end if;

  insert into public.hv_booking_support_access_audit(booking_id, actor_user_id, access_reason)
  values (p_booking_id, v_actor, btrim(p_access_reason));

  select jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'guest', case when v_booking.guest_user_id is null then null else (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.guest_user_id
    ) end,
    'host', (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.host_user_id
    ),
    'listing', (
      select jsonb_build_object('id',l.id,'title',l.title,'listing_currency',l.listing_currency,'publication_status',l.publication_status)
      from public.marketplace_listings l where l.id=v_booking.listing_id
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',bp.id,'provider',bp.provider,'amount',bp.amount,
        'currency_code',bp.currency_code,'status',bp.status,
        'succeeded_at',bp.succeeded_at,'created_at',bp.created_at
      ) order by bp.created_at desc)
      from public.booking_payments bp where bp.booking_id=v_booking.id
    ), '[]'::jsonb),
    'accessed_at', clock_timestamp()
  ) into v_result;

  return v_result;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_support_list_access_audit(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null or not (public.hv_has_platform_permission('support_view_booking_details') OR public.hv_has_platform_permission('bookings_view') OR public.hv_has_platform_permission('manage_bookings')) then
    raise exception 'Support booking-details permission required' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'accessed_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',a.id,'booking_id',a.booking_id,'actor_user_id',a.actor_user_id,
      'actor_name',p.full_name,'access_reason',a.access_reason,'accessed_at',a.accessed_at
    ) x
    from public.hv_booking_support_access_audit a
    left join public.profiles p on p.id=a.actor_user_id
    order by a.accessed_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_support_list_bookings(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null or not (public.hv_has_platform_permission('manage_bookings') OR public.hv_has_platform_permission('support_view_booking_details')) then
    raise exception 'Missing booking support permission' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'created_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',b.id,'source',b.source,'listing_id',b.listing_id,
      'listing_title',l.title,'guest_user_id',b.guest_user_id,
      'host_user_id',b.host_user_id,'check_in',b.check_in,'check_out',b.check_out,
      'booking_status',b.booking_status,'payment_status',b.payment_status,
      'total_amount',b.total_amount,'booking_currency',b.booking_currency,
      'created_at',b.created_at
    ) x
    from public.booking_core b
    left join public.marketplace_listings l on l.id=b.listing_id
    order by b.created_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$
;


-- Convert legacy platform-admin checks to explicit permissions for company and SaaS administration.
CREATE OR REPLACE FUNCTION public.platform_admin_finalize_company_conversion(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_conversion public.company_account_conversions%rowtype;
  v_recipient public.profiles%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_listing_count integer:=0;
  v_review_count integer:=0;
  v_booking_count integer:=0;
  v_booking_reassigned_count integer:=0;
  v_host_earnings_count integer:=0;
  v_host_payouts_count integer:=0;
  v_profile_count integer:=0;
  v_old_host jsonb:='{}'::jsonb;
  v_old_company_host jsonb:='{}'::jsonb;
  v_source_account_status text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,0));
  PERFORM 1 FROM public.companies WHERE id=p_company_id FOR UPDATE;

  IF v_actor IS NULL OR NOT (public.hv_has_platform_permission('company_conversions_manage') AND public.hv_has_platform_permission('users_edit')) THEN RAISE EXCEPTION 'Company conversion management permission required.' USING ERRCODE='42501'; END IF;

  SELECT * INTO v_conversion FROM public.company_account_conversions WHERE company_id=p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No company conversion request was found.'; END IF;
  IF v_conversion.status='completed' THEN
    RETURN jsonb_build_object('success',true,'already_completed',true,'conversion_id',v_conversion.id,
      'conversion_type',v_conversion.conversion_type,'status',v_conversion.status);
  END IF;
  IF v_conversion.status NOT IN ('awaiting_subscription','ready_to_finalize') THEN
    RAISE EXCEPTION 'This conversion is not ready to finalize.';
  END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=v_conversion.recipient_user_id AND is_active=true FOR UPDATE;
  IF NOT FOUND OR v_recipient.company_id IS DISTINCT FROM p_company_id THEN
    RAISE EXCEPTION 'The selected recipient is no longer an active member of this company.';
  END IF;

  IF v_conversion.conversion_type='individual_saas' THEN
    IF v_conversion.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=v_conversion.target_billing_account_id
        AND a.owner_user_id=v_conversion.recipient_user_id
        AND a.account_type='personal' AND a.status='active'
    ) THEN RAISE EXCEPTION 'The recipient Individual SaaS billing account is not active.'; END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.marketplace_host_accounts h
      WHERE h.user_id=v_conversion.recipient_user_id AND h.status='active'
    ) THEN RAISE EXCEPTION 'An approved individual Marketplace Host account is required.'; END IF;

    SELECT s.* INTO v_subscription
    FROM public.subscriptions s
    JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
    WHERE s.billing_account_id=v_conversion.target_billing_account_id
      AND s.status IN ('active','grace_period','complimentary')
      AND s.unit_count BETWEEN 1 AND 20
      AND (s.status='complimentary' OR (s.current_period_end IS NOT NULL AND s.current_period_end + interval '7 days'>now()))
    ORDER BY s.current_period_end DESC LIMIT 1 FOR UPDATE OF s;
    IF NOT FOUND THEN RAISE EXCEPTION 'The recipient must complete an active Individual SaaS subscription before final conversion.'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_conversion.target_billing_account_id
        AND m.user_id<>v_conversion.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalizing the conversion.';
    END IF;

    SELECT count(*)::integer INTO v_active_company_properties
    FROM public.properties p WHERE p.company_id=p_company_id AND lower(pg_catalog.btrim(p.status))='active';
    SELECT count(*)::integer INTO v_active_personal_properties
    FROM public.properties p WHERE p.billing_account_id=v_conversion.target_billing_account_id
      AND p.company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(p.status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 OR v_subscription.unit_count<v_required_units THEN
      RAISE EXCEPTION 'The Individual SaaS subscription capacity is below the total active property count (% active properties). Upgrade the plan or deactivate properties before finalizing.',v_required_units;
    END IF;

    PERFORM set_config('hostavation.company_conversion_transfer',v_conversion.id::text,true);
    UPDATE public.properties SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_amenities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_beds SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_details SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_inventory SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_locations SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_media SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_utilities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    PERFORM set_config('hostavation.company_conversion_transfer','',true);
  END IF;

  SELECT to_jsonb(h) INTO v_old_host FROM public.marketplace_host_accounts h
  WHERE h.user_id=v_conversion.recipient_user_id;
  SELECT to_jsonb(ch) INTO v_old_company_host FROM public.marketplace_company_host_accounts ch
  WHERE ch.company_id=p_company_id;

  UPDATE public.marketplace_host_accounts
  SET host_type=CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      status='active',approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,v_actor),
      suspended_at=NULL,suspension_reason=NULL,updated_at=now()
  WHERE user_id=v_conversion.recipient_user_id;

  INSERT INTO public.marketplace_host_admin_audit_logs(
    host_user_id,action,reason,old_values,new_values,performed_by
  ) VALUES (
    v_conversion.recipient_user_id,'company_conversion_finalized',
    'Company account converted to '||v_conversion.conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      'status','active','source_company_id',p_company_id,'conversion_id',v_conversion.id),
    v_actor
  );

  UPDATE public.marketplace_company_host_accounts
  SET status='suspended',suspended_at=now(),
      suspension_reason='Company converted to an individual host account',updated_at=now()
  WHERE company_id=p_company_id AND status<>'suspended';

  UPDATE public.marketplace_listings
  SET host_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE company_id=p_company_id AND host_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_listing_count=ROW_COUNT;

  UPDATE public.marketplace_reviews r
  SET reviewee_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE r.reviewer_role='guest'
    AND r.listing_id IN (SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id)
    AND r.reviewee_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_review_count=ROW_COUNT;

  SELECT count(*)::integer INTO v_booking_count
  FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
  WHERE l.company_id=p_company_id;
  SELECT count(*)::integer INTO v_host_earnings_count
  FROM public.host_earnings e
  WHERE e.booking_id IN (
    SELECT b.id FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );
  SELECT count(*)::integer INTO v_host_payouts_count
  FROM public.host_payouts p
  WHERE p.host_user_id IN (
    SELECT DISTINCT b.host_user_id
    FROM public.booking_core b
    JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );

  -- Reassign unsettled marketplace bookings to the new host. Earnings-backed bookings
  -- retain their original host attribution so completed financial history is unchanged.
  UPDATE public.booking_core b
  SET host_user_id=v_conversion.recipient_user_id
  WHERE b.listing_id IN (
    SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id
  )
    AND b.host_user_id IS DISTINCT FROM v_conversion.recipient_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.host_earnings e WHERE e.booking_id=b.id
    );
  GET DIAGNOSTICS v_booking_reassigned_count=ROW_COUNT;

  IF v_conversion.conversion_type='individual_saas' THEN
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND id<>v_conversion.recipient_user_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.profiles
    SET role='owner',company_saas_access=false,is_super_admin=false
    WHERE id=v_conversion.recipient_user_id AND company_id=p_company_id;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id AND user_id<>v_conversion.recipient_user_id;
  ELSE
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id;
  END IF;

  SELECT count(*)::integer INTO v_profile_count
  FROM public.profiles
  WHERE company_id=p_company_id AND company_saas_access=true
    AND coalesce(is_platform_admin,false)=false;

  IF v_conversion.source_billing_account_id IS NOT NULL THEN
    SELECT status INTO v_source_account_status FROM public.billing_accounts
    WHERE id=v_conversion.source_billing_account_id FOR UPDATE;
    DELETE FROM public.billing_account_members WHERE billing_account_id=v_conversion.source_billing_account_id;
    UPDATE public.billing_accounts SET status='closed',updated_at=now()
    WHERE id=v_conversion.source_billing_account_id AND status<>'closed';
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,old_values,new_values
    ) VALUES (
      v_conversion.source_billing_account_id,v_actor,'platform_admin',
      'company_account_closed_by_conversion','billing_account',v_conversion.source_billing_account_id,
      'Company SaaS billing access closed after conversion.',
      jsonb_build_object('status',v_source_account_status),
      jsonb_build_object('status','closed','conversion_id',v_conversion.id)
    );
  END IF;

  UPDATE public.company_account_conversions
  SET status='completed',finalized_by=v_actor,completed_at=now(),updated_at=now(),
      snapshot=coalesce(snapshot,'{}'::jsonb)||jsonb_build_object(
        'active_company_properties',v_active_company_properties,
        'active_personal_properties',v_active_personal_properties,
        'required_unit_count',v_required_units,
        'marketplace_listings_transferred',v_listing_count,
        'guest_reviews_reassigned',v_review_count,
        'marketplace_bookings_visible_to_recipient',v_booking_count,
        'marketplace_bookings_transferred',v_booking_reassigned_count,
        'host_earnings_preserved',v_host_earnings_count,
        'host_payouts_preserved',v_host_payouts_count,
        'profiles_remaining_in_company',v_profile_count,
        'unsettled_bookings_transferred',v_booking_reassigned_count,
        'settled_booking_host_user_id_preserved',true,
        'company_host_account_suspended',true
      )
  WHERE id=v_conversion.id;

  INSERT INTO public.company_account_conversion_events(
    conversion_id,company_id,event_type,details,performed_by
  ) VALUES (
    v_conversion.id,p_company_id,'conversion_completed',
    jsonb_build_object('conversion_type',v_conversion.conversion_type,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count,
      'settled_booking_host_user_id_preserved',true,
      'host_earnings_and_payouts_not_reassigned',true),
    v_actor
  );

  INSERT INTO public.platform_company_audit_logs(company_id,action,old_values,new_values,performed_by)
  VALUES (
    p_company_id,'company_converted_to_individual_host',
    jsonb_build_object('conversion_status',v_conversion.status,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'company_host',coalesce(v_old_company_host,'{}'::jsonb)),
    jsonb_build_object('conversion_id',v_conversion.id,'conversion_type',v_conversion.conversion_type,
      'conversion_status','completed','recipient_user_id',v_conversion.recipient_user_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count),
    v_actor
  );

  IF v_conversion.target_billing_account_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values
    ) VALUES (
      v_conversion.target_billing_account_id,v_actor,'platform_admin',
      'personal_account_received_company_properties','company_conversion',v_conversion.id,
      'Individual SaaS conversion completed.',
      jsonb_build_object('company_id',p_company_id,'property_count',v_active_company_properties)
    );
  END IF;

  RETURN jsonb_build_object('success',true,'conversion_id',v_conversion.id,
    'conversion_type',v_conversion.conversion_type,'status','completed',
    'marketplace_listings_transferred',v_listing_count,'guest_reviews_reassigned',v_review_count,
    'marketplace_bookings_visible_to_recipient',v_booking_count,
    'host_earnings_preserved',v_host_earnings_count,'host_payouts_preserved',v_host_payouts_count);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_prepare_company_conversion(p_company_id uuid, p_recipient_user_id uuid, p_conversion_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_company public.companies%rowtype;
  v_recipient public.profiles%rowtype;
  v_existing public.company_account_conversions%rowtype;
  v_source_id uuid;
  v_source_count integer:=0;
  v_source_subscriptions integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_open_purchase_requests integer:=0;
  v_open_maintenance_requests integer:=0;
  v_wallet_balance numeric(14,2):=0;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_personal_account public.billing_accounts%rowtype;
  v_personal_count integer:=0;
  v_personal_created boolean:=false;
  v_active_sub_count integer:=0;
  v_subscription public.subscriptions%rowtype;
  v_conversion_id uuid;
  v_status text;
  v_host public.marketplace_host_accounts%rowtype;
  v_old_host jsonb:='{}'::jsonb;
  v_host_type text;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR NOT (public.hv_has_platform_permission('company_conversions_manage') AND public.hv_has_platform_permission('users_edit')) THEN RAISE EXCEPTION 'Company conversion management permission required.' USING ERRCODE='42501'; END IF;
  IF p_conversion_type NOT IN ('individual_saas','marketplace_host') THEN RAISE EXCEPTION 'Unsupported conversion type.'; END IF;

  SELECT * INTO v_company FROM public.companies WHERE id=p_company_id FOR UPDATE;
  IF NOT FOUND OR v_company.is_active IS DISTINCT FROM true THEN RAISE EXCEPTION 'An active company is required for conversion.'; END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=p_recipient_user_id AND company_id=p_company_id AND is_active=true
  FOR UPDATE;
  IF NOT FOUND OR coalesce(v_recipient.is_platform_admin,false) THEN
    RAISE EXCEPTION 'Select an active regular company member as the new individual host.';
  END IF;

  SELECT * INTO v_existing FROM public.company_account_conversions
  WHERE company_id=p_company_id AND status<>'cancelled' FOR UPDATE;
  IF FOUND THEN
    IF v_existing.recipient_user_id=p_recipient_user_id
       AND v_existing.conversion_type=p_conversion_type
       AND v_existing.status IN ('awaiting_subscription','ready_to_finalize') THEN
      RETURN jsonb_build_object('success',true,'already_prepared',true,
        'conversion_id',v_existing.id,'conversion_type',v_existing.conversion_type,
        'status',v_existing.status,'target_billing_account_id',v_existing.target_billing_account_id,
        'required_unit_count',coalesce((v_existing.snapshot->>'required_unit_count')::integer,1));
    END IF;
    RAISE EXCEPTION 'This company already has a pending or completed conversion.';
  END IF;

  SELECT count(*)::integer INTO v_source_count FROM public.billing_accounts
  WHERE company_id=p_company_id AND account_type='company' AND status<>'closed';
  IF v_source_count>1 THEN RAISE EXCEPTION 'More than one open company billing account exists. Resolve billing account duplication before conversion.'; END IF;

  IF v_source_count=1 THEN
    SELECT id INTO v_source_id FROM public.billing_accounts
    WHERE company_id=p_company_id AND account_type='company' AND status<>'closed'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    SELECT count(*)::integer INTO v_source_subscriptions FROM public.subscriptions
    WHERE billing_account_id=v_source_id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_source_subscriptions>0 THEN RAISE EXCEPTION 'Resolve or cancel the company subscription before conversion. Existing subscription history will be preserved.'; END IF;

    SELECT count(*)::integer INTO v_open_invoices FROM public.invoices
    WHERE billing_account_id=v_source_id AND status IN ('draft','issued','overdue');
    SELECT count(*)::integer INTO v_pending_payments FROM public.payments
    WHERE billing_account_id=v_source_id AND status IN ('pending','processing');
    SELECT count(*)::integer INTO v_pending_transfers FROM public.bank_transfer_submissions
    WHERE billing_account_id=v_source_id AND status='submitted';
    SELECT coalesce(sum(balance),0) INTO v_wallet_balance FROM public.wallets
    WHERE billing_account_id=v_source_id;
    IF v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
      RAISE EXCEPTION 'Resolve outstanding company billing items before conversion (invoices %, payments %, bank transfers %, wallet balance %).',
        v_open_invoices,v_pending_payments,v_pending_transfers,v_wallet_balance;
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_open_purchase_requests FROM public.maintenance_purchase_requests
  WHERE company_id=p_company_id AND status IN ('draft','pending_approval','approved','partially_received');
  SELECT count(*)::integer INTO v_open_maintenance_requests FROM public.maintenance_requests
  WHERE company_id=p_company_id
    AND lower(pg_catalog.btrim(status)) NOT IN ('closed','cancelled','completed');
  IF v_open_purchase_requests>0 OR v_open_maintenance_requests>0 THEN
    RAISE EXCEPTION 'Complete or cancel all open maintenance requests and maintenance purchase requests before conversion (maintenance %, purchasing %).',
      v_open_maintenance_requests,v_open_purchase_requests;
  END IF;

  IF p_conversion_type='individual_saas' THEN
    SELECT count(*)::integer INTO v_active_company_properties FROM public.properties
    WHERE company_id=p_company_id AND lower(pg_catalog.btrim(status))='active';

    SELECT count(*)::integer INTO v_personal_count FROM public.billing_accounts
    WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed';
    IF v_personal_count>1 THEN RAISE EXCEPTION 'The selected user has multiple personal billing accounts. Resolve them before conversion.'; END IF;

    IF v_personal_count=1 THEN
      SELECT * INTO v_personal_account FROM public.billing_accounts
      WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
      IF v_personal_account.status<>'active' THEN RAISE EXCEPTION 'The selected user already has a non-active personal billing account. Resolve it before conversion.'; END IF;
      IF EXISTS (SELECT 1 FROM public.company_account_conversions c
        WHERE c.target_billing_account_id=v_personal_account.id AND c.status<>'cancelled') THEN
        RAISE EXCEPTION 'The selected personal billing account is already linked to another company conversion.';
      END IF;
    ELSE
      INSERT INTO public.billing_accounts(account_name,account_type,owner_user_id,company_id,status)
      VALUES(left(coalesce(nullif(btrim(v_recipient.full_name),''),'Individual Host')||' · Individual SaaS',200),
        'personal',p_recipient_user_id,NULL,'active')
      RETURNING * INTO v_personal_account;
      v_personal_created:=true;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_personal_account.id
        AND m.user_id<>p_recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The selected personal billing account has other members. Remove them before converting the company.';
    END IF;

    INSERT INTO public.billing_account_members(billing_account_id,user_id,member_role,added_by)
    VALUES(v_personal_account.id,p_recipient_user_id,'owner',v_actor)
    ON CONFLICT (billing_account_id,user_id) DO UPDATE SET member_role='owner';

    INSERT INTO public.wallets(billing_account_id,currency,balance)
    VALUES(v_personal_account.id,'EGP',0) ON CONFLICT DO NOTHING;

    SELECT count(*)::integer INTO v_active_personal_properties FROM public.properties
    WHERE billing_account_id=v_personal_account.id AND company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 THEN
      RAISE EXCEPTION 'Individual SaaS plans support up to 20 active properties. This company has % active properties and the selected user already has % active personal properties. Reduce the active count before conversion.',
        v_active_company_properties,v_active_personal_properties;
    END IF;

    SELECT count(*)::integer INTO v_active_sub_count FROM public.subscriptions
    WHERE billing_account_id=v_personal_account.id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_active_sub_count>1 THEN RAISE EXCEPTION 'The selected personal account has multiple current or pending subscriptions. Resolve them before conversion.'; END IF;
    IF v_active_sub_count=1 THEN
      SELECT s.* INTO v_subscription FROM public.subscriptions s
      WHERE s.billing_account_id=v_personal_account.id
        AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
      IF v_subscription.status IN ('active','grace_period')
         AND v_subscription.current_period_end + interval '7 days'>now()
         AND v_subscription.unit_count>=v_required_units THEN
        v_status:='ready_to_finalize';
      ELSIF v_subscription.status IN ('active','grace_period') THEN
        RAISE EXCEPTION 'The selected user already has an Individual SaaS subscription, but its capacity is below the combined active property count. Upgrade or resolve that subscription first.';
      ELSE
        RAISE EXCEPTION 'The selected personal account has a pending, suspended, or past-due subscription. Resolve it before conversion.';
      END IF;
    ELSE
      v_status:='awaiting_subscription';
    END IF;
    v_host_type:='saas_linked';
  ELSE
    v_status:='ready_to_finalize';
    v_host_type:='standalone';
  END IF;

  SELECT * INTO v_host FROM public.marketplace_host_accounts WHERE user_id=p_recipient_user_id FOR UPDATE;
  v_old_host:=CASE WHEN FOUND THEN to_jsonb(v_host) ELSE '{}'::jsonb END;
  IF FOUND THEN
    UPDATE public.marketplace_host_accounts
    SET host_type=v_host_type,status='active',approved_at=coalesce(approved_at,now()),
      approved_by=coalesce(approved_by,v_actor),suspended_at=NULL,suspension_reason=NULL,updated_at=now()
    WHERE user_id=p_recipient_user_id;
  ELSE
    INSERT INTO public.marketplace_host_accounts(user_id,host_type,status,approved_at,approved_by)
    VALUES(p_recipient_user_id,v_host_type,'active',now(),v_actor);
  END IF;

  INSERT INTO public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by)
  VALUES(p_recipient_user_id,'company_conversion_prepared',
    'Platform Admin prepared company conversion to '||p_conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',v_host_type,'status','active','company_id',p_company_id),v_actor);

  INSERT INTO public.company_account_conversions(
    company_id,recipient_user_id,conversion_type,status,source_billing_account_id,target_billing_account_id,
    target_billing_account_created,requested_by,snapshot
  ) VALUES(
    p_company_id,p_recipient_user_id,p_conversion_type,v_status,v_source_id,
    CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
    v_personal_created,v_actor,
    jsonb_build_object('active_company_properties',v_active_company_properties,
      'active_personal_properties',v_active_personal_properties,'required_unit_count',v_required_units,
      'company_open_purchase_requests',v_open_purchase_requests,'source_open_invoices',v_open_invoices,
      'source_pending_payments',v_pending_payments,'source_pending_bank_transfers',v_pending_transfers,
      'source_wallet_balance',v_wallet_balance)
  ) RETURNING id INTO v_conversion_id;

  INSERT INTO public.company_account_conversion_events(conversion_id,company_id,event_type,details,performed_by)
  VALUES(v_conversion_id,p_company_id,'conversion_prepared',
    jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id,
      'status',v_status,'source_billing_account_id',v_source_id,
      'target_billing_account_id',CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
      'target_billing_account_created',v_personal_created,'required_unit_count',v_required_units),v_actor);

  IF v_source_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values)
    VALUES(v_source_id,v_actor,'platform_admin','company_conversion_prepared','company_conversion',v_conversion_id,
      'Company conversion prepared; source billing account remains active until finalization.',
      jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id));
  END IF;

  IF v_status='ready_to_finalize' THEN
    v_result:=public.platform_admin_finalize_company_conversion(p_company_id);
    RETURN v_result||jsonb_build_object('prepared',true,'required_unit_count',v_required_units);
  END IF;

  RETURN jsonb_build_object('success',true,'prepared',true,'conversion_id',v_conversion_id,
    'conversion_type',p_conversion_type,'status',v_status,'recipient_user_id',p_recipient_user_id,
    'target_billing_account_id',v_personal_account.id,'target_billing_account_created',v_personal_created,
    'required_unit_count',v_required_units,
    'next_step','The recipient must complete the Individual SaaS subscription checkout. Platform Admin can finalize after XPay confirms payment.');
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_update_company(p_company_id uuid, p_name text, p_email text, p_phone text, p_address text, p_is_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_old public.companies%rowtype;
  v_new public.companies%rowtype;
  v_action text;
  v_profile_changed boolean;
  v_status_changed boolean;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '28000';
  end if;
  if p_company_id is null then
    raise exception 'Company ID is required.' using errcode = '22023';
  end if;

  select * into v_old
  from public.companies
  where id = p_company_id
  for update;

  if not found then
    raise exception 'Company not found.' using errcode = 'P0002';
  end if;

  if nullif(btrim(coalesce(p_name,'')), '') is null then
    raise exception 'Company name is required.' using errcode = '22023';
  end if;
  if length(btrim(p_name)) > 160 or length(coalesce(p_email,'')) > 254
     or length(coalesce(p_phone,'')) > 40 or length(coalesce(p_address,'')) > 500 then
    raise exception 'One or more company fields exceed the allowed length.' using errcode = '22023';
  end if;
  if p_email is not null and btrim(p_email) <> ''
     and p_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid company email address is required.' using errcode = '22023';
  end if;

  v_profile_changed :=
    btrim(p_name) IS DISTINCT FROM v_old.name
    OR nullif(btrim(coalesce(p_email,'')), '') IS DISTINCT FROM v_old.email
    OR nullif(btrim(coalesce(p_phone,'')), '') IS DISTINCT FROM v_old.phone
    OR nullif(btrim(coalesce(p_address,'')), '') IS DISTINCT FROM v_old.address;
  v_status_changed := p_is_active IS NOT NULL AND p_is_active IS DISTINCT FROM v_old.is_active;

  if v_profile_changed and not public.hv_has_platform_permission('companies_edit') then
    raise exception 'Company edit permission required.' using errcode='42501';
  end if;
  if v_status_changed and not public.hv_has_platform_permission('companies_suspend') then
    raise exception 'Company suspension permission required.' using errcode='42501';
  end if;
  if not v_profile_changed and not v_status_changed then
    return jsonb_build_object('success',true,'company_id',p_company_id,'changed',false);
  end if;

  update public.companies
  set name = btrim(p_name),
      email = nullif(btrim(coalesce(p_email,'')), ''),
      phone = nullif(btrim(coalesce(p_phone,'')), ''),
      address = nullif(btrim(coalesce(p_address,'')), ''),
      is_active = coalesce(p_is_active, v_old.is_active),
      updated_at = now()
  where id = p_company_id
  returning * into v_new;

  v_action := case
    when v_old.is_active is distinct from v_new.is_active then
      case when v_new.is_active then 'company_reactivated' else 'company_deactivated' end
    else 'company_profile_updated'
  end;

  insert into public.platform_company_audit_logs
    (company_id, action, old_values, new_values, performed_by)
  values (
    p_company_id,
    v_action,
    jsonb_build_object('name',v_old.name,'email',v_old.email,'phone',v_old.phone,'address',v_old.address,'is_active',v_old.is_active),
    jsonb_build_object('name',v_new.name,'email',v_new.email,'phone',v_new.phone,'address',v_new.address,'is_active',v_new.is_active),
    v_actor
  );

  return jsonb_build_object('success',true,'company_id',p_company_id,'action',v_action);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_update_employee_role(p_target_user_id uuid, p_new_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor_id uuid;
    v_target_company_id uuid;
    v_old_role text;
BEGIN
    v_actor_id := auth.uid();

    -- Require an authenticated user
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Only active Platform Admins may execute this function
    IF NOT public.hv_has_platform_permission('company_users_manage') THEN
        RAISE EXCEPTION 'Company user role management permission required' USING ERRCODE='42501';
    END IF;

    -- Only allow these two roles
    IF p_new_role NOT IN ('admin', 'employee') THEN
        RAISE EXCEPTION 'Invalid role. Only admin and employee are allowed';
    END IF;

    -- Prevent self-modification
    IF p_target_user_id = v_actor_id THEN
        RAISE EXCEPTION 'You cannot change your own role';
    END IF;

    -- Lock and validate the target profile
    SELECT
        p.company_id,
        p.role
    INTO
        v_target_company_id,
        v_old_role
    FROM public.profiles p
    WHERE p.id = p_target_user_id
      AND p.company_id IS NOT NULL
      AND p.role IN ('admin', 'employee')
      AND p.is_super_admin = false
      AND p.is_platform_admin = false
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target user not found or not eligible for role modification';
    END IF;

    -- Do not create unnecessary audit entries
    IF v_old_role = p_new_role THEN
        RETURN jsonb_build_object(
            'success', true,
            'changed', false,
            'message', 'User already has this role'
        );
    END IF;

    -- Update only the role field
    UPDATE public.profiles
    SET role = p_new_role
    WHERE id = p_target_user_id;

    -- Record the change
    INSERT INTO public.platform_role_audit_logs (
        company_id,
        target_user_id,
        changed_by,
        old_role,
        new_role
    )
    VALUES (
        v_target_company_id,
        p_target_user_id,
        v_actor_id,
        v_old_role,
        p_new_role
    );

    RETURN jsonb_build_object(
        'success', true,
        'changed', true,
        'company_id', v_target_company_id,
        'user_id', p_target_user_id,
        'old_role', v_old_role,
        'new_role', p_new_role
    );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.sf_billing_admin_grant_complimentary(p_billing_account_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();v_plan public.subscription_plans%rowtype;v_units integer;v_sub uuid;
BEGIN
IF v_actor IS NULL OR NOT public.hv_has_platform_permission('saas_manage_subscriptions') THEN RAISE EXCEPTION 'SaaS subscription management permission required' USING ERRCODE='42501';END IF;
IF p_reason IS NULL OR length(btrim(p_reason))<3 THEN RAISE EXCEPTION 'A reason is required';END IF;
PERFORM 1 FROM public.billing_accounts WHERE id=p_billing_account_id AND account_type='personal' AND status='active' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Active personal billing account not found';END IF;
SELECT count(*)::int INTO v_units FROM public.properties WHERE billing_account_id=p_billing_account_id AND lower(btrim(status))='active';v_units:=greatest(1,v_units);
IF v_units>20 THEN RAISE EXCEPTION 'Capacity exceeds 20';END IF;
SELECT * INTO v_plan FROM public.subscription_plans WHERE account_type='personal' AND is_active AND plan_code=CASE WHEN v_units=1 THEN 'personal_1' WHEN v_units<=3 THEN 'personal_2_3' WHEN v_units<=5 THEN 'personal_4_5' WHEN v_units<=10 THEN 'personal_6_10' ELSE 'personal_11_20' END;
IF NOT FOUND THEN RAISE EXCEPTION 'Matching active plan not found';END IF;
IF EXISTS(SELECT 1 FROM public.subscriptions WHERE billing_account_id=p_billing_account_id AND status IN('trialing','active','past_due','grace_period','scheduled','suspended')) THEN RAISE EXCEPTION 'Resolve current subscription first';END IF;
INSERT INTO public.subscriptions(billing_account_id,plan_id,status,unit_count,billing_cycle,custom_cycle_days,starts_at,current_period_start,current_period_end,auto_renew,currency,unit_price_snapshot,fixed_price_snapshot,discount_percent_snapshot,subtotal_snapshot,vat_rate_snapshot,total_snapshot,created_by)
VALUES(p_billing_account_id,v_plan.id,'complimentary',v_units,'custom',3650,now(),now(),NULL,false,'EGP',NULL,0,0,0,0,0,v_actor) RETURNING id INTO v_sub;
INSERT INTO public.billing_complimentary_controls(billing_account_id,granted_by,grant_reason) VALUES(p_billing_account_id,v_actor,btrim(p_reason)) ON CONFLICT(billing_account_id) DO UPDATE SET granted_at=now(),granted_by=v_actor,grant_reason=btrim(p_reason),released_at=NULL,released_by=NULL,release_reason=NULL,updated_at=now();
INSERT INTO public.subscription_audit_logs(billing_account_id,subscription_id,action,reason,new_values,performed_by) VALUES(p_billing_account_id,v_sub,'complimentary_granted',btrim(p_reason),jsonb_build_object('status','complimentary','unit_count',v_units,'expires_at',NULL,'plan_code',v_plan.plan_code),v_actor);
INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values) VALUES(p_billing_account_id,v_actor,'platform_admin','complimentary_granted','subscription',v_sub,btrim(p_reason),jsonb_build_object('unit_count',v_units,'plan_code',v_plan.plan_code,'expires_at',NULL));
RETURN jsonb_build_object('success',true,'subscription_id',v_sub,'status','complimentary','unit_count',v_units,'expires_at',NULL);
END;$function$
;

CREATE OR REPLACE FUNCTION public.sf_billing_admin_release_paid_checkout(p_billing_account_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();
BEGIN
IF v_actor IS NULL OR NOT public.hv_has_platform_permission('saas_manage_subscriptions') THEN RAISE EXCEPTION 'SaaS subscription management permission required' USING ERRCODE='42501';END IF;
IF p_reason IS NULL OR length(btrim(p_reason))<3 THEN RAISE EXCEPTION 'A reason is required';END IF;
UPDATE public.billing_complimentary_controls SET released_at=now(),released_by=v_actor,release_reason=btrim(p_reason),updated_at=now() WHERE billing_account_id=p_billing_account_id;
IF NOT FOUND THEN RAISE EXCEPTION 'Complimentary entitlement not found';END IF;
INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,reason,new_values) VALUES(p_billing_account_id,v_actor,'platform_admin','complimentary_paid_checkout_released','billing_account',btrim(p_reason),jsonb_build_object('released_at',now()));
RETURN jsonb_build_object('success',true,'released_at',now());
END;$function$
;

CREATE OR REPLACE FUNCTION public.sf_get_employee_permissions(p_employee_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid:=auth.uid();
  v_actor_company uuid;
  v_actor_role text;
  v_is_super_admin boolean;
  v_employee_company uuid;
  v_employee_role text;
  v_employee_super boolean;
  v_employee_platform boolean;
  v_result jsonb;
BEGIN
  IF NOT public.hv_has_platform_permission('company_users_manage') AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=p_employee_id AND p.company_id=public.current_user_company_id() AND p.company_saas_access=true) THEN RAISE EXCEPTION 'Employee is outside the active company SaaS scope.' USING ERRCODE='42501'; END IF;
  if v_uid is null then raise exception 'Authentication required'; end if;

  select company_id, role, coalesce(is_super_admin,false)
    into v_actor_company, v_actor_role, v_is_super_admin
  from public.profiles
  where id=v_uid and is_active=true;

  if not found or not (v_is_super_admin or v_actor_role in ('owner','admin')) then
    raise exception 'Not authorized to view employee permissions';
  end if;

  select company_id, role, coalesce(is_super_admin,false), coalesce(is_platform_admin,false)
    into v_employee_company, v_employee_role, v_employee_super, v_employee_platform
  from public.profiles
  where id=p_employee_id and is_active=true;

  if not found or v_employee_role<>'employee' or v_employee_super or v_employee_platform then
    raise exception 'Target must be an active standard employee';
  end if;

  if not v_is_super_admin and v_employee_company is distinct from v_actor_company then
    raise exception 'Employee is outside your company';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'module_key',pc.module_key,
      'action_key',pc.action_key,
      'display_name',pc.display_name,
      'description',pc.description,
      'is_allowed',coalesce(cup.is_allowed,false)
    ) order by pc.sort_order,pc.module_key,pc.action_key
  )
  into v_result
  from public.permission_catalog pc
  left join public.company_user_permissions cup
    on cup.permission_id=pc.id
   and cup.company_id=v_employee_company
   and cup.user_id=p_employee_id
  where pc.is_active=true;

  return coalesce(v_result,'[]'::jsonb);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sf_revert_reservation_checkin(p_reservation_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_uid uuid := auth.uid();
 v_reservation public.reservations%ROWTYPE;
 v_reason text := NULLIF(BTRIM(p_reason), '');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.id=p_reservation_id AND public.sf_company_saas_access_enabled(r.company_id,auth.uid())) THEN RAISE EXCEPTION 'Company SaaS access is disabled for this reservation.' USING ERRCODE='42501'; END IF;
 IF v_uid IS NULL THEN
  RAISE EXCEPTION 'Authentication required.';
 END IF;

 IF v_reason IS NULL OR char_length(v_reason) < 8 OR char_length(v_reason) > 1000 THEN
  RAISE EXCEPTION 'Provide a reversal reason between 8 and 1000 characters.';
 END IF;

 IF NOT EXISTS (
  SELECT 1
  FROM public.profiles p
  WHERE p.id = v_uid
    AND p.is_active = true
    AND (
      p.company_id = (SELECT r.company_id FROM public.reservations r WHERE r.id = p_reservation_id)
      AND (p.role IN ('owner','admin','super_admin') OR p.is_super_admin = true)
    )
 ) THEN
  RAISE EXCEPTION 'Active company owner, admin, or super admin required for this reservation.';
 END IF;

 SELECT *
 INTO v_reservation
 FROM public.reservations r
 WHERE r.id = p_reservation_id
 FOR UPDATE;

 IF NOT FOUND THEN
  RAISE EXCEPTION 'Reservation not found.';
 END IF;

 IF v_reservation.reservation_status IS DISTINCT FROM 'Checked In' THEN
  RAISE EXCEPTION 'Only a Checked In reservation can be reverted. Current status: %',
   v_reservation.reservation_status;
 END IF;

 PERFORM pg_catalog.set_config('hostavation.reservation_mutation','checkin_reversal',true);
 PERFORM pg_catalog.set_config('hostavation.checkin_reversal_reason',v_reason,true);

 UPDATE public.reservations
 SET reservation_status = 'Confirmed'
 WHERE id = p_reservation_id
   AND reservation_status = 'Checked In';

 IF NOT FOUND THEN
  RAISE EXCEPTION 'Reservation status was not updated.';
 END IF;

 RETURN jsonb_build_object(
  'success', true,
  'reservation_id', p_reservation_id,
  'old_status', 'Checked In',
  'new_status', 'Confirmed',
  'actor_user_id', v_uid,
  'reason', v_reason
 );
END;
$function$
;


-- Remove legacy platform-admin bypasses from company conversion, check-in reversal and occupancy operations.
CREATE OR REPLACE FUNCTION public.sf_guard_company_account_conversion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_active_tasks integer:=0;
  v_open_maintenance_requests integer:=0;
  v_open_purchase_requests integer:=0;
  v_active_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_unit_count integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_wallet_balance numeric(14,2):=0;
BEGIN
  IF TG_OP='INSERT' AND NEW.conversion_type='individual_saas' THEN
    IF NEW.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=NEW.target_billing_account_id
        AND a.owner_user_id=NEW.recipient_user_id
        AND a.account_type='personal'
        AND a.company_id IS NULL
        AND a.status='active'
    ) THEN
      RAISE EXCEPTION 'The recipient must have an active personal billing account before Individual SaaS conversion.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=NEW.target_billing_account_id
        AND m.user_id<>NEW.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before conversion.';
    END IF;
  END IF;

  IF TG_OP='INSERT' THEN
    SELECT count(*)::integer INTO v_active_tasks
    FROM public.tasks t
    WHERE t.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(t.status)) NOT IN ('completed','cancelled');
    SELECT count(*)::integer INTO v_open_maintenance_requests
    FROM public.maintenance_requests m
    WHERE m.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(m.status)) NOT IN ('closed','cancelled','completed');
    SELECT count(*)::integer INTO v_open_purchase_requests
    FROM public.maintenance_purchase_requests r
    WHERE r.company_id=NEW.company_id
      AND r.status IN ('draft','pending_approval','approved','partially_received');
    IF v_active_tasks>0 OR v_open_maintenance_requests>0 OR v_open_purchase_requests>0 THEN
      RAISE EXCEPTION 'Resolve all open company tasks, maintenance requests, and maintenance purchase requests before conversion (tasks %, maintenance %, purchasing %).',
        v_active_tasks,v_open_maintenance_requests,v_open_purchase_requests;
    END IF;
  END IF;

  IF TG_OP='UPDATE' AND NEW.status='completed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF auth.uid() IS NULL OR NOT public.hv_has_platform_permission('company_conversions_manage') THEN
      RAISE EXCEPTION 'Company conversion management permission is required to finalize a company conversion.'
        USING ERRCODE='42501';
    END IF;

    IF NEW.source_billing_account_id IS NOT NULL THEN
      SELECT count(*)::integer INTO v_open_invoices
      FROM public.invoices
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status IN ('draft','issued','overdue');

      SELECT count(*)::integer INTO v_pending_payments
      FROM public.payments
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status IN ('pending','processing');

      SELECT count(*)::integer INTO v_pending_transfers
      FROM public.bank_transfer_submissions
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status='submitted';

      SELECT coalesce(sum(w.balance),0) INTO v_wallet_balance
      FROM public.wallets w
      WHERE w.billing_account_id=NEW.source_billing_account_id;

      IF EXISTS (
        SELECT 1 FROM public.subscriptions s
        WHERE s.billing_account_id=NEW.source_billing_account_id
          AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ) OR v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
        RAISE EXCEPTION 'Company billing changed after preparation. Resolve subscriptions, open invoices, pending payments, bank transfers, and wallet balance before finalization.';
      END IF;
    END IF;

    SELECT count(*)::integer INTO v_active_tasks
    FROM public.tasks t
    WHERE t.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(t.status)) NOT IN ('completed','cancelled');
    SELECT count(*)::integer INTO v_open_maintenance_requests
    FROM public.maintenance_requests m
    WHERE m.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(m.status)) NOT IN ('closed','cancelled','completed');
    SELECT count(*)::integer INTO v_open_purchase_requests
    FROM public.maintenance_purchase_requests r
    WHERE r.company_id=NEW.company_id
      AND r.status IN ('draft','pending_approval','approved','partially_received');
    IF v_active_tasks>0 OR v_open_maintenance_requests>0 OR v_open_purchase_requests>0 THEN
      RAISE EXCEPTION 'Company operations changed after preparation. Resolve all open tasks, maintenance requests, and maintenance purchase requests before finalization (tasks %, maintenance %, purchasing %).',
        v_active_tasks,v_open_maintenance_requests,v_open_purchase_requests;
    END IF;

    IF NEW.conversion_type='individual_saas' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.billing_accounts a
        WHERE a.id=NEW.target_billing_account_id
          AND a.owner_user_id=NEW.recipient_user_id
          AND a.account_type='personal'
          AND a.company_id IS NULL
          AND a.status='active'
      ) THEN
        RAISE EXCEPTION 'The recipient personal billing account is no longer active or correctly owned.';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.billing_account_members m
        WHERE m.billing_account_id=NEW.target_billing_account_id
          AND m.user_id<>NEW.recipient_user_id
      ) THEN
        RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalization.';
      END IF;
      SELECT count(*)::integer INTO v_active_properties
      FROM public.properties p
      WHERE p.company_id=NEW.company_id
        AND lower(pg_catalog.btrim(p.status))='active';

      SELECT count(*)::integer INTO v_active_personal_properties
      FROM public.properties p
      WHERE p.billing_account_id=NEW.target_billing_account_id
        AND p.company_id IS DISTINCT FROM NEW.company_id
        AND lower(pg_catalog.btrim(p.status))='active';

      SELECT s.unit_count INTO v_unit_count
      FROM public.subscriptions s
      JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
      WHERE s.billing_account_id=NEW.target_billing_account_id
        AND s.status IN ('active','grace_period','complimentary')
        AND (s.status='complimentary' OR (s.current_period_end IS NOT NULL AND s.current_period_end + interval '7 days'>now()))
      ORDER BY s.current_period_end DESC
      LIMIT 1;

      IF v_unit_count IS NULL OR v_unit_count<greatest(1,v_active_properties+v_active_personal_properties) THEN
        RAISE EXCEPTION 'The paid Individual SaaS capacity no longer covers the combined active property count.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.sf_validate_property_media()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_property_id uuid;
  v_company_id uuid;
  v_billing_account_id uuid;
  v_media_count integer;
  v_conversion_id uuid;
BEGIN
  v_conversion_id := NULLIF(current_setting('hostavation.company_conversion_transfer',true),'')::uuid;

  IF TG_OP='UPDATE' THEN
    IF NEW.property_id IS DISTINCT FROM OLD.property_id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
      RAISE EXCEPTION 'Property media ownership and storage path are immutable';
    END IF;

    IF NEW.billing_account_id IS DISTINCT FROM OLD.billing_account_id
       AND NOT (
         v_conversion_id IS NOT NULL
         AND public.hv_has_platform_permission('company_conversions_manage')
         AND EXISTS (
           SELECT 1 FROM public.company_account_conversions c
           WHERE c.id=v_conversion_id
             AND c.company_id=OLD.company_id
             AND c.target_billing_account_id=NEW.billing_account_id
             AND c.conversion_type='individual_saas'
             AND c.status IN ('awaiting_subscription','ready_to_finalize')
         )
       ) THEN
      RAISE EXCEPTION 'Property media ownership and storage path are immutable';
    END IF;
  END IF;

  IF NEW.file_size > 5242880 OR NEW.file_size <= 0 THEN
    RAISE EXCEPTION 'Each property image must be between 1 byte and 5 MB';
  END IF;

  IF NEW.mime_type NOT IN ('image/jpeg','image/png','image/webp') THEN
    RAISE EXCEPTION 'Unsupported property image format';
  END IF;

  SELECT p.id,p.company_id,p.billing_account_id
    INTO v_property_id,v_company_id,v_billing_account_id
  FROM public.properties p
  WHERE p.id=NEW.property_id
    AND (
      (
        p.company_id IS NOT NULL
        AND p.company_id=NEW.company_id
        AND (
          NEW.billing_account_id IS NULL
          OR (
            NEW.billing_account_id=p.billing_account_id
            AND EXISTS (
              SELECT 1 FROM public.company_account_conversions c
              WHERE c.company_id=p.company_id
                AND c.recipient_user_id=auth.uid()
                AND c.target_billing_account_id=p.billing_account_id
                AND c.conversion_type='individual_saas'
                AND c.status='completed'
                AND public.sf_pm_current_billing_account_id()=p.billing_account_id
            )
          )
          OR (
            v_conversion_id IS NOT NULL
            AND public.hv_has_platform_permission('company_conversions_manage')
            AND EXISTS (
              SELECT 1 FROM public.company_account_conversions c
              WHERE c.id=v_conversion_id
                AND c.company_id=p.company_id
                AND c.target_billing_account_id=NEW.billing_account_id
                AND c.conversion_type='individual_saas'
                AND c.status IN ('awaiting_subscription','ready_to_finalize')
            )
          )
        )
      )
      OR
      (
        p.company_id IS NULL
        AND NEW.company_id IS NULL
        AND p.billing_account_id=NEW.billing_account_id
        AND NEW.billing_account_id=public.sf_pm_current_billing_account_id()
      )
    )
  FOR UPDATE;

  IF v_property_id IS NULL THEN
    RAISE EXCEPTION 'Property does not exist in the specified tenant';
  END IF;

  SELECT count(*)::integer
    INTO v_media_count
  FROM public.property_media m
  WHERE m.property_id=NEW.property_id
    AND m.company_id IS NOT DISTINCT FROM NEW.company_id
    AND m.billing_account_id IS NOT DISTINCT FROM NEW.billing_account_id
    AND m.id IS DISTINCT FROM NEW.id;

  IF v_media_count >= 30 THEN
    RAISE EXCEPTION 'A property cannot have more than 30 images';
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.stayflow_refresh_property_occupancy()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
  v_is_platform_staff boolean;
  v_company_saas_access boolean;
  v_property_id uuid;
  v_count integer:=0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;

  SELECT p.company_id,coalesce(p.company_saas_access,false)
  INTO v_company_id,v_company_saas_access
  FROM public.profiles p
  WHERE p.id=auth.uid() AND p.is_active=true;
  v_is_platform_staff := coalesce(cardinality(public.hv_current_platform_roles()),0)>0;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active user profile not found' USING ERRCODE='42501';
  END IF;

  IF v_is_platform_staff THEN
    IF NOT public.hv_has_platform_permission('operations_manage') THEN
      RAISE EXCEPTION 'Platform operations management permission required.' USING ERRCODE='42501';
    END IF;
    FOR v_property_id IN SELECT p.id FROM public.properties p
    LOOP
      PERFORM private.sf_recalculate_property_occupancy_audited(v_property_id,'system',auth.uid());
      v_count:=v_count+1;
    END LOOP;
  ELSE
    IF v_company_id IS NULL OR NOT v_company_saas_access
       OR public.current_user_company_id() IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'Company SaaS access is disabled for this account.' USING ERRCODE='42501';
    END IF;

    FOR v_property_id IN
      SELECT p.id FROM public.properties p WHERE p.company_id=v_company_id
    LOOP
      PERFORM private.sf_recalculate_property_occupancy_audited(v_property_id,'system',auth.uid());
      v_count:=v_count+1;
    END LOOP;
  END IF;

  RETURN v_count;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.stayflow_validate_reservation_property()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_property_company uuid;
 v_property_status text;
 v_uid uuid := auth.uid();
 v_marker text := current_setting('hostavation.reservation_mutation', true);
BEGIN
 -- Existing reservation correction only: no dates, unit, company or guest changes.
 IF TG_OP = 'UPDATE'
    AND v_marker = 'checkin_reversal'
    AND OLD.reservation_status = 'Checked In'
    AND NEW.reservation_status = 'Confirmed'
    AND (to_jsonb(OLD) - 'reservation_status') IS NOT DISTINCT FROM
        (to_jsonb(NEW) - 'reservation_status')
 THEN
  IF v_uid IS NULL OR NOT EXISTS (
   SELECT 1
   FROM public.profiles p
   JOIN public.reservations r ON r.id = NEW.id
   WHERE p.id = v_uid
     AND p.is_active = true AND (p.company_saas_access = true OR (r.company_id IS NULL AND r.billing_account_id=public.sf_pm_current_billing_account_id() AND p.role='owner'))
     AND (
       p.company_id IS NOT DISTINCT FROM r.company_id
       AND (p.role IN ('owner','admin','super_admin') OR p.is_super_admin = true)
     )
  ) THEN
   RAISE EXCEPTION 'Active authorized company administrator required for check-in reversal.';
  END IF;
  RETURN NEW;
 END IF;

 IF TG_OP = 'UPDATE'
    AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id
    AND NEW.property_id IS NOT DISTINCT FROM OLD.property_id
    AND NEW.check_in IS NOT DISTINCT FROM OLD.check_in
    AND NEW.check_out IS NOT DISTINCT FROM OLD.check_out
    AND NEW.reservation_status IS NOT DISTINCT FROM OLD.reservation_status
 THEN
  RETURN NEW;
 END IF;

 SELECT company_id, status
 INTO v_property_company, v_property_status
 FROM public.properties
 WHERE id = NEW.property_id
 FOR UPDATE;

 IF NOT FOUND THEN
  RAISE EXCEPTION 'Property not found';
 END IF;

 IF v_property_company IS DISTINCT FROM NEW.company_id THEN
  RAISE EXCEPTION 'Property does not belong to this company';
 END IF;

 IF NEW.reservation_status IN ('Cancelled','No Show','Checked Out') THEN
  RETURN NEW;
 END IF;

 IF v_property_status <> 'Active' THEN
  RAISE EXCEPTION 'This property cannot accept reservations because its status is %', v_property_status;
 END IF;

 IF EXISTS (
  SELECT 1 FROM public.long_term_contracts c
  WHERE c.property_id = NEW.property_id
    AND c.company_id = NEW.company_id
    AND c.contract_status = 'Active'
    AND NEW.check_in < COALESCE(c.contract_end_date, 'infinity'::date)
    AND NEW.check_out > c.contract_start_date
 ) THEN
  RAISE EXCEPTION 'This property has an active long-term rental contract during the selected dates';
 END IF;

 IF EXISTS (
  SELECT 1 FROM public.reservations r
  WHERE r.property_id = NEW.property_id
    AND r.id IS DISTINCT FROM NEW.id
    AND r.reservation_status NOT IN ('Cancelled','No Show','Checked Out')
    AND r.check_in < NEW.check_out
    AND r.check_out > NEW.check_in
 ) THEN
  RAISE EXCEPTION 'This property already has a reservation during the selected dates';
 END IF;

 RETURN NEW;
END;
$function$
;


-- Cross-company notification creation requires explicit platform operations permission.
CREATE OR REPLACE FUNCTION public.stayflow_create_notification(p_company_id uuid, p_source_module text, p_event_type text, p_title text, p_message text, p_severity text DEFAULT 'Info'::text, p_entity_type text DEFAULT NULL::text, p_entity_id uuid DEFAULT NULL::uuid, p_action_url text DEFAULT NULL::text, p_dedupe_key text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_metadata jsonb DEFAULT '{}'::jsonb, p_recipient_user_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE
    v_notification_id UUID;
    v_created_by UUID;
    v_recipient_count INTEGER;

BEGIN
  IF p_recipient_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles recipient
    WHERE recipient.id=p_recipient_user_id
      AND recipient.company_id=p_company_id
      AND recipient.is_active=true
      AND recipient.company_saas_access=false
      AND coalesce(recipient.is_platform_admin,false)=false
  ) THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NOT NULL AND NOT public.sf_company_saas_access_enabled(p_company_id,auth.uid()) AND NOT public.hv_has_platform_permission('operations_manage') THEN RAISE EXCEPTION 'Company SaaS access is disabled for this company.' USING ERRCODE='42501'; END IF;

    -- Validate required inputs
    IF p_company_id IS NULL
       OR NULLIF(BTRIM(p_source_module), '') IS NULL
       OR NULLIF(BTRIM(p_event_type), '') IS NULL
       OR NULLIF(BTRIM(p_title), '') IS NULL
       OR NULLIF(BTRIM(p_message), '') IS NULL
    THEN
        RAISE EXCEPTION 'Required notification fields are missing';
    END IF;

    IF p_severity NOT IN ('Info', 'Warning', 'Urgent') THEN
        RAISE EXCEPTION 'Invalid notification severity';
    END IF;

    -- Ensure company exists and is active
    IF NOT EXISTS (
        SELECT 1
        FROM public.companies c
        WHERE c.id = p_company_id
          AND c.is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Company does not exist or is inactive';
    END IF;

    -- Validate personal recipient if supplied
    IF p_recipient_user_id IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = p_recipient_user_id
              AND p.company_id = p_company_id
              AND p.is_active = TRUE AND p.company_saas_access = TRUE
       )
    THEN
        RAISE EXCEPTION 'Invalid or inactive notification recipient';
    END IF;

    v_created_by := auth.uid();

    -- Create notification, avoiding duplicate events
    INSERT INTO public.notifications (
        company_id,
        source_module,
        event_type,
        title,
        message,
        severity,
        entity_type,
        entity_id,
        action_url,
        created_by,
        expires_at,
        dedupe_key,
        metadata
    )
    VALUES (
        p_company_id,
        BTRIM(p_source_module),
        BTRIM(p_event_type),
        BTRIM(p_title),
        BTRIM(p_message),
        p_severity,
        p_entity_type,
        p_entity_id,
        p_action_url,
        v_created_by,
        p_expires_at,
        p_dedupe_key,
        COALESCE(p_metadata, '{}'::JSONB)
    )
    ON CONFLICT (company_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL
    DO NOTHING
    RETURNING id INTO v_notification_id;

    -- If duplicate, reuse existing notification
    IF v_notification_id IS NULL AND p_dedupe_key IS NOT NULL THEN

        SELECT n.id
        INTO v_notification_id
        FROM public.notifications n
        WHERE n.company_id = p_company_id
          AND n.dedupe_key = p_dedupe_key
        LIMIT 1;

    END IF;

    IF v_notification_id IS NULL THEN
        RAISE EXCEPTION 'Unable to create or retrieve notification';
    END IF;

    -- Distribute to active company members
    INSERT INTO public.notification_recipients (
        notification_id,
        company_id,
        user_id
    )
    SELECT
        v_notification_id,
        p_company_id,
        p.id
    FROM public.profiles p

    LEFT JOIN public.notification_preferences cp
        ON cp.company_id = p_company_id
       AND cp.user_id IS NULL
       AND cp.source_module = p_source_module
       AND cp.event_type = p_event_type

    LEFT JOIN public.notification_preferences up
        ON up.company_id = p_company_id
       AND up.user_id = p.id
       AND up.source_module = p_source_module
       AND up.event_type = p_event_type

    WHERE p.company_id = p_company_id
      AND p.is_active = TRUE AND p.company_saas_access = TRUE

      -- Personal or shared notification
      AND (
          p_recipient_user_id IS NULL
          OR p.id = p_recipient_user_id
      )

      -- Company-level setting
      AND COALESCE(cp.is_enabled, TRUE) = TRUE

      -- Individual user setting
      AND COALESCE(up.is_enabled, TRUE) = TRUE

    ON CONFLICT (notification_id, user_id)
    DO NOTHING;

    GET DIAGNOSTICS v_recipient_count = ROW_COUNT;

    RETURN v_notification_id;

END;
$function$
;if v_actor is null or not (public.hv_has_platform_permission('support_view_booking_details') OR public.hv_has_platform_permission('audit_logs_view')) thenATE OR REPLACE FUNCTION private.hv_user_has_platform_permission(p_user_id uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id=p_user_id AND profile.is_active=true
  ) AND EXISTS (
    SELECT 1 FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
    JOIN private.platform_role_permissions rp ON rp.role_id=r.id
    JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
    WHERE a.user_id=p_user_id AND a.revoked_at IS NULL
      AND p.permission_code=p_permission
      AND (NOT p.is_protected OR r.role_key='platform_owner')
  );
$function$;
CREATE OR REPLACE FUNCTION public.hv_has_platform_permission(p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT private.hv_user_has_platform_permission((SELECT auth.uid()),p_permission);
$function$;
REVOKE ALL ON FUNCTION private.hv_user_has_platform_permission(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hv_has_platform_permission(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_has_platform_permission(text) TO authenticated;

-- Keep legacy RPC callers on the new role-based authorization source.
-- The legacy permission table is retained only as a rollback snapshot.
CREATE OR REPLACE FUNCTION public.hv_has_admin_permission(p_permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.hv_has_platform_permission(p_permission);
$function$;
REVOKE ALL ON FUNCTION public.hv_has_admin_permission(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_has_admin_permission(text) TO authenticated;

DROP POLICY IF EXISTS platform_rbac_companies_select ON public.companies;
CREATE POLICY platform_rbac_companies_select ON public.companies FOR SELECT TO authenticated USING (public.hv_has_platform_permission('companies_view') OR (public.hv_has_platform_permission('manage_listings_review') AND EXISTS (SELECT 1 FROM public.marketplace_company_host_accounts h WHERE h.company_id=companies.id)));
DROP POLICY IF EXISTS platform_rbac_companies_insert ON public.companies;
CREATE POLICY platform_rbac_companies_insert ON public.companies FOR INSERT TO authenticated WITH CHECK (public.hv_has_platform_permission('companies_create'));
DROP POLICY IF EXISTS platform_rbac_companies_update ON public.companies;
CREATE POLICY platform_rbac_companies_update ON public.companies FOR UPDATE TO authenticated USING (public.hv_has_platform_permission('companies_edit')) WITH CHECK (public.hv_has_platform_permission('companies_edit'));
DROP POLICY IF EXISTS platform_rbac_profiles_select ON public.profiles;
CREATE POLICY platform_rbac_profiles_select ON public.profiles FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('users_view') OR public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('guests_view'));
DROP POLICY IF EXISTS platform_rbac_properties_select ON public.properties;
CREATE POLICY platform_rbac_properties_select ON public.properties FOR SELECT TO authenticated USING (public.hv_has_platform_permission('dashboard_view'));
DROP POLICY IF EXISTS platform_rbac_signup_requests_select ON public.account_signup_requests;
CREATE POLICY platform_rbac_signup_requests_select ON public.account_signup_requests FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('users_view') OR public.hv_has_platform_permission('guests_view'));
DROP POLICY IF EXISTS platform_rbac_booking_core_select ON public.booking_core;
CREATE POLICY platform_rbac_booking_core_select ON public.booking_core FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('bookings_view') OR public.hv_has_platform_permission('manage_bookings'));
DROP POLICY IF EXISTS platform_rbac_payments_select ON public.payments;
CREATE POLICY platform_rbac_payments_select ON public.payments FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('finance_reports_view') OR public.hv_has_platform_permission('view_financial_reports'));
DROP POLICY IF EXISTS platform_rbac_fee_transactions_select ON public.reservation_service_fee_transactions;
CREATE POLICY platform_rbac_fee_transactions_select ON public.reservation_service_fee_transactions FOR SELECT TO authenticated USING (
 public.hv_has_platform_permission('finance_reports_view') OR public.hv_has_platform_permission('view_financial_reports'));
DROP POLICY IF EXISTS platform_rbac_subscriptions_select ON public.subscriptions;
CREATE POLICY platform_rbac_subscriptions_select ON public.subscriptions FOR SELECT TO authenticated USING (public.hv_has_platform_permission('saas_view'));
DROP POLICY IF EXISTS platform_rbac_company_audit_select ON public.platform_company_audit_logs;
CREATE POLICY platform_rbac_company_audit_select ON public.platform_company_audit_logs FOR SELECT TO authenticated USING (public.hv_has_platform_permission('audit_logs_view'));
DROP POLICY IF EXISTS platform_rbac_company_host_accounts_select ON public.marketplace_company_host_accounts;
CREATE POLICY platform_rbac_company_host_accounts_select ON public.marketplace_company_host_accounts FOR SELECT TO authenticated USING (public.hv_has_platform_permission('manage_listings_review'));
DROP POLICY IF EXISTS platform_rbac_host_admin_audit_select ON public.marketplace_host_admin_audit_logs;
CREATE POLICY platform_rbac_host_admin_audit_select ON public.marketplace_host_admin_audit_logs FOR SELECT TO authenticated USING (public.hv_has_platform_permission('manage_listings_review'));
DROP POLICY IF EXISTS platform_rbac_review_moderation_audit_select ON public.marketplace_review_moderation_audit;
CREATE POLICY platform_rbac_review_moderation_audit_select ON public.marketplace_review_moderation_audit FOR SELECT TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate'));
DROP POLICY IF EXISTS platform_rbac_review_reports_select ON public.marketplace_review_reports;
CREATE POLICY platform_rbac_review_reports_select ON public.marketplace_review_reports FOR SELECT TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate'));
DROP POLICY IF EXISTS platform_rbac_reviews_select ON public.marketplace_reviews;
CREATE POLICY platform_rbac_reviews_select ON public.marketplace_reviews FOR SELECT TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate'));

CREATE OR REPLACE FUNCTION public.hv_approve_company_host(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_company_name text;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if exists (select 1 from public.company_account_conversions c where c.company_id=p_company_id and c.status='completed') then
    raise exception 'Company Host access cannot be reactivated after a company conversion.' using errcode = '42501';
  end if;

  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to approve company Hosts' using errcode = '42501';
  end if;

  select c.name into v_company_name
  from public.companies c
  where c.id = p_company_id and c.is_active = true;

  if v_company_name is null then
    raise exception 'Active company not found' using errcode = 'P0002';
  end if;

  insert into public.marketplace_company_host_accounts
    (company_id, status, approved_at, approved_by, suspended_at, suspension_reason, updated_at)
  values
    (p_company_id, 'active', now(), v_actor, null, null, now())
  on conflict (company_id) do update
    set status = 'active',
        approved_at = now(),
        approved_by = v_actor,
        suspended_at = null,
        suspension_reason = null,
        updated_at = now();

  return jsonb_build_object(
    'success', true,
    'company_id', p_company_id,
    'company_name', v_company_name,
    'status', 'active'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_approve_marketplace_listing(p_listing_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_listing public.marketplace_listings%rowtype;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to review marketplace listings';
  end if;

  select * into v_listing
  from public.marketplace_listings
  where id = p_listing_id
  for update;

  if not found then raise exception 'Listing not found'; end if;
  if v_listing.publication_status <> 'pending_review' then
    raise exception 'Only pending listings can be approved';
  end if;

  update public.marketplace_listings
  set publication_status = 'published', updated_at = now()
  where id = p_listing_id;

  insert into public.hv_listing_moderation_events(listing_id, actor_user_id, action)
  values (p_listing_id, v_actor, 'approved');

  return jsonb_build_object('success', true, 'listing_id', p_listing_id, 'status', 'published');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_reject_marketplace_listing(p_listing_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_listing public.marketplace_listings%rowtype;
  v_reason text := btrim(coalesce(p_reason,''));
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to review marketplace listings';
  end if;
  if length(v_reason) < 3 then raise exception 'A rejection reason of at least 3 characters is required'; end if;

  select * into v_listing
  from public.marketplace_listings
  where id = p_listing_id
  for update;

  if not found then raise exception 'Listing not found'; end if;
  if v_listing.publication_status <> 'pending_review' then
    raise exception 'Only pending listings can be rejected';
  end if;

  update public.marketplace_listings
  set publication_status = 'rejected', updated_at = now()
  where id = p_listing_id;

  insert into public.hv_listing_moderation_events(listing_id, actor_user_id, action, reason)
  values (p_listing_id, v_actor, 'rejected', v_reason);

  return jsonb_build_object('success', true, 'listing_id', p_listing_id, 'status', 'rejected');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_get_ticket(p_ticket_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_ticket jsonb; v_messages jsonb;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 select jsonb_build_object('id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
 'requester_name',p.full_name,'requester_phone',p.phone,'service_area',t.service_area,'category',t.category,
 'subject',t.subject,'description',t.description,'priority',t.priority,'status',t.status,
 'company_id',t.company_id,'company_name',c.name,'billing_account_id',t.billing_account_id,
 'billing_account_name',ba.account_name,'subscription_id',t.subscription_id,'booking_id',t.booking_id,
 'assigned_to',t.assigned_to,'assignee_name',ap.full_name,'created_at',t.created_at,'updated_at',t.updated_at)
 into v_ticket from public.hv_support_tickets t
 left join public.profiles p on p.id=t.requester_user_id
 left join public.companies c on c.id=t.company_id
 left join public.billing_accounts ba on ba.id=t.billing_account_id
 left join public.profiles ap on ap.id=t.assigned_to where t.id=p_ticket_id;
 if v_ticket is null then raise exception 'Ticket not found' using errcode='P0002'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_user_id',m.sender_user_id,
 'sender_name',p.full_name,'sender_role',m.sender_role,'message',m.message,
 'is_internal_note',m.is_internal_note,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
 into v_messages from public.hv_support_ticket_messages m
 left join public.profiles p on p.id=m.sender_user_id where m.ticket_id=p_ticket_id;
 return jsonb_build_object('ticket',v_ticket,'messages',v_messages);
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_list_tickets(p_status text DEFAULT NULL::text, p_service_area text DEFAULT NULL::text, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_rows jsonb;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(x order by (x->>'updated_at') desc),'[]'::jsonb) into v_rows
 from (
  select jsonb_build_object(
   'id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
   'requester_name',p.full_name,'requester_phone',p.phone,'requester_role',p.role,
   'service_area',t.service_area,'category',t.category,'subject',t.subject,
   'description',t.description,'priority',t.priority,'status',t.status,
   'company_id',t.company_id,'company_name',c.name,
   'billing_account_id',t.billing_account_id,'billing_account_name',ba.account_name,
   'subscription_id',t.subscription_id,'booking_id',t.booking_id,
   'assigned_to',t.assigned_to,'assignee_name',ap.full_name,
   'created_at',t.created_at,'updated_at',t.updated_at,'last_message_at',t.last_message_at
  ) x from public.hv_support_tickets t
  left join public.profiles p on p.id=t.requester_user_id
  left join public.companies c on c.id=t.company_id
  left join public.billing_accounts ba on ba.id=t.billing_account_id
  left join public.profiles ap on ap.id=t.assigned_to
  where (p_status is null or t.status=p_status)
    and (p_service_area is null or t.service_area=p_service_area)
  order by t.updated_at desc limit greatest(1,least(coalesce(p_limit,100),250))
 ) q;
 return v_rows;
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_reply(p_ticket_id uuid, p_message text, p_is_internal_note boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_message_id uuid; v_status text;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 if p_message is null or char_length(btrim(p_message))<1 or char_length(p_message)>10000 then
  raise exception 'Message must contain 1 to 10000 characters' using errcode='22023';
 end if;
 select status into v_status from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 insert into public.hv_support_ticket_messages(ticket_id,sender_user_id,sender_role,message,is_internal_note)
 values(p_ticket_id,v_actor,'support',btrim(p_message),coalesce(p_is_internal_note,false))
 returning id into v_message_id;
 update public.hv_support_tickets set last_message_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_ticket_id;
 insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,event_note)
 values(p_ticket_id,v_actor,case when coalesce(p_is_internal_note,false) then 'internal_note_added' else 'message_added' end,'Support response recorded');
 return v_message_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_admin_update_ticket(p_ticket_id uuid, p_status text DEFAULT NULL::text, p_priority text DEFAULT NULL::text, p_assigned_to uuid DEFAULT NULL::uuid, p_update_assignment boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_old_status text; v_old_priority text; v_old_assignee uuid;
begin
 if v_actor is null then
  raise exception 'Active Platform Admin access required' using errcode='42501';
 end if;
 if not public.hv_has_admin_permission('support_manage_tickets') then
  raise exception 'Missing permission: support_manage_tickets' using errcode='42501';
 end if;
 if p_status is not null and p_status not in ('open','in_progress','waiting_for_customer','waiting_internal','resolved','closed') then
  raise exception 'Invalid ticket status' using errcode='22023';
 end if;
 if p_priority is not null and p_priority not in ('low','normal','high','urgent') then
  raise exception 'Invalid ticket priority' using errcode='22023';
 end if;
 if p_update_assignment and p_assigned_to is not null and not private.hv_user_has_platform_permission(p_assigned_to,'support_manage_tickets') then
  raise exception 'Assignee must be an active staff member with support ticket permission' using errcode='22023';
 end if;
 select status,priority,assigned_to into v_old_status,v_old_priority,v_old_assignee
 from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 update public.hv_support_tickets set
  status=coalesce(p_status,status),priority=coalesce(p_priority,priority),
  assigned_to=case when p_update_assignment then p_assigned_to else assigned_to end,
  resolved_at=case when p_status='resolved' then clock_timestamp() when p_status in ('open','in_progress','waiting_for_customer','waiting_internal') then null else resolved_at end,
  closed_at=case when p_status='closed' then clock_timestamp() when p_status is not null and p_status<>'closed' then null else closed_at end,
  updated_at=clock_timestamp()
 where id=p_ticket_id;
 if p_status is not null and p_status<>v_old_status then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'status_changed',v_old_status,p_status);
 end if;
 if p_priority is not null and p_priority<>v_old_priority then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'priority_changed',v_old_priority,p_priority);
 end if;
 if p_update_assignment and p_assigned_to is distinct from v_old_assignee then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,case when p_assigned_to is null then 'unassigned' else 'assigned' end,v_old_assignee::text,p_assigned_to::text);
 end if;
 return true;
end; $function$;

CREATE OR REPLACE FUNCTION public.hv_support_get_booking_details(p_booking_id uuid, p_access_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.booking_core%rowtype;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;

  

  if not (public.hv_has_admin_permission('support_view_booking_details') OR public.hv_has_admin_permission('bookings_view') OR public.hv_has_admin_permission('manage_bookings')) then
    raise exception 'Missing permission: support_view_booking_details' using errcode='42501';
  end if;

  if p_booking_id is null or p_access_reason is null
     or char_length(btrim(p_access_reason)) < 8
     or char_length(btrim(p_access_reason)) > 500 then
    raise exception 'A support reason between 8 and 500 characters is required' using errcode='22023';
  end if;

  select * into v_booking
  from public.booking_core b
  where b.id = p_booking_id
  for share;

  if not found then
    raise exception 'Booking not found' using errcode='P0002';
  end if;

  insert into public.hv_booking_support_access_audit(booking_id, actor_user_id, access_reason)
  values (p_booking_id, v_actor, btrim(p_access_reason));

  select jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'guest', case when v_booking.guest_user_id is null then null else (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.guest_user_id
    ) end,
    'host', (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.host_user_id
    ),
    'listing', (
      select jsonb_build_object('id',l.id,'title',l.title,'listing_currency',l.listing_currency,'publication_status',l.publication_status)
      from public.marketplace_listings l where l.id=v_booking.listing_id
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',bp.id,'provider',bp.provider,'amount',bp.amount,
        'currency_code',bp.currency_code,'status',bp.status,
        'succeeded_at',bp.succeeded_at,'created_at',bp.created_at
      ) order by bp.created_at desc)
      from public.booking_payments bp where bp.booking_id=v_booking.id
    ), '[]'::jsonb),
    'accessed_at', clock_timestamp()
  ) into v_result;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_support_list_access_audit(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null then
    raise exception 'Active Platform Admin access required' using errcode='42501';
  end if;
  if not (public.hv_has_admin_permission('support_view_booking_details') OR public.hv_has_admin_permission('audit_logs_view')) then
    raise exception 'Missing permission: support_view_booking_details' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'accessed_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',a.id,'booking_id',a.booking_id,'actor_user_id',a.actor_user_id,
      'actor_name',p.full_name,'access_reason',a.access_reason,'accessed_at',a.accessed_at
    ) x
    from public.hv_booking_support_access_audit a
    left join public.profiles p on p.id=a.actor_user_id
    order by a.accessed_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_support_list_bookings(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null then
    raise exception 'Active Platform Admin access required' using errcode='42501';
  end if;
  if not (public.hv_has_admin_permission('manage_bookings') or public.hv_has_admin_permission('bookings_view') or public.hv_has_admin_permission('support_view_booking_details')) then
    raise exception 'Missing booking support permission' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'created_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',b.id,'source',b.source,'listing_id',b.listing_id,
      'listing_title',l.title,'guest_user_id',b.guest_user_id,
      'host_user_id',b.host_user_id,'check_in',b.check_in,'check_out',b.check_out,
      'booking_status',b.booking_status,'payment_status',b.payment_status,
      'total_amount',b.total_amount,'booking_currency',b.booking_currency,
      'created_at',b.created_at
    ) x
    from public.booking_core b
    left join public.marketplace_listings l on l.id=b.listing_id
    order by b.created_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hv_suspend_company_host(p_company_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to suspend company Hosts' using errcode = '42501';
  end if;

  update public.marketplace_company_host_accounts
  set status = 'suspended',
      suspended_at = now(),
      suspension_reason = nullif(btrim(coalesce(p_reason, '')), ''),
      updated_at = now()
  where company_id = p_company_id;

  if not found then
    raise exception 'Company Host account not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object('success', true, 'company_id', p_company_id, 'status', 'suspended');
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_admin_list_marketplace_hosts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_hosts jsonb;
begin
  if v_actor is null or not ((public.hv_has_admin_permission('hosts_view') OR public.hv_has_admin_permission('manage_listings_review')) AND (public.hv_has_admin_permission('manage_listings_review') OR public.hv_has_admin_permission('hosts_edit'))) then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
  into v_hosts
  from (
    select h.user_id as id,'individual'::text as host_kind,h.host_type,h.status,
      coalesce(nullif(pr.full_name,''),u.email,'Individual Host') as display_name,
      u.email,pr.phone,h.created_at,null::uuid as company_id,
      (select count(*) from public.marketplace_listings l where l.host_user_id=h.user_id) as listing_count
    from public.marketplace_host_accounts h
    left join public.profiles pr on pr.id=h.user_id
    left join auth.users u on u.id=h.user_id
    union all
    select h.company_id as id,'company'::text as host_kind,'company'::text as host_type,h.status,
      c.name as display_name,c.email,c.phone,h.created_at,h.company_id,
      (select count(*) from public.marketplace_listings l where l.company_id=h.company_id) as listing_count
    from public.marketplace_company_host_accounts h
    join public.companies c on c.id=h.company_id
  ) x;

  return v_hosts;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_admin_set_individual_host_status(p_user_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_old public.marketplace_host_accounts%rowtype;
  v_new public.marketplace_host_accounts%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
begin
  if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;
  if p_user_id is null or p_status not in ('active','suspended') then
    raise exception 'Invalid Host or status.' using errcode='22023';
  end if;
  if p_status='suspended' and length(coalesce(v_reason,''))<3 then
    raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023';
  end if;

  select * into v_old from public.marketplace_host_accounts
  where user_id=p_user_id for update;
  if not found then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;

  update public.marketplace_host_accounts
  set status=p_status,
      approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,
      approved_by=case when p_status='active' then v_actor else approved_by end,
      suspended_at=case when p_status='suspended' then now() else null end,
      suspension_reason=case when p_status='suspended' then v_reason else null end,
      updated_at=now()
  where user_id=p_user_id
  returning * into v_new;

  insert into public.marketplace_host_admin_audit_logs
    (host_user_id,action,reason,old_values,new_values,performed_by)
  values (
    p_user_id,
    case when p_status='suspended' then 'host_suspended' else 'host_activated' end,
    v_reason,
    jsonb_build_object('status',v_old.status,'suspended_at',v_old.suspended_at,'suspension_reason',v_old.suspension_reason),
    jsonb_build_object('status',v_new.status,'approved_at',v_new.approved_at,'suspended_at',v_new.suspended_at,'suspension_reason',v_new.suspension_reason),
    v_actor
  );

  return jsonb_build_object('success',true,'user_id',p_user_id,'status',v_new.status);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_list_marketplace_audit(p_entity_type text, p_entity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_rows jsonb;
begin
  if v_actor is null or not (public.hv_has_admin_permission('manage_listings_review') OR public.hv_has_admin_permission('marketplace_moderate') OR public.hv_has_admin_permission('audit_logs_view')) then
    raise exception 'Not authorized to view Marketplace audit history.' using errcode='42501';
  end if;
  if p_entity_type not in ('guest','individual_host','company_host') or p_entity_id is null then
    raise exception 'Invalid audit target.' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into v_rows from (
    select a.id,a.action,a.reason,a.old_values,a.new_values,a.created_at,
      coalesce(nullif(p.full_name,''),u.email,'Platform Admin') as performed_by_name
    from public.platform_marketplace_admin_audit_logs a
    left join public.profiles p on p.id=a.performed_by
    left join auth.users u on u.id=a.performed_by
    where a.entity_type=p_entity_type and a.entity_id=p_entity_id
    order by a.created_at desc limit 100
  ) x;
  return v_rows;
end; $function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_set_host_status(p_host_kind text, p_entity_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb;
begin
 if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501'; end if;
 if p_entity_id is null or p_host_kind not in ('individual','company') or p_status not in ('active','suspended') then raise exception 'Invalid Host or status.' using errcode='22023'; end if;
 if p_status='suspended' and length(btrim(coalesce(p_reason,'')))<3 then raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023'; end if;
 if p_host_kind='individual' then
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_host_accounts where user_id=p_entity_id for update;
  if not found then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where user_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_host_accounts where user_id=p_entity_id;
  insert into public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by) values(p_entity_id,case when p_status='suspended' then 'host_suspended' else 'host_activated' end,nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('individual_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 else
  if p_status='active' and exists(select 1 from public.company_account_conversions c where c.company_id=p_entity_id and c.status='completed') then
    raise exception 'Company Host access cannot be reactivated after a company conversion.' using errcode='42501';
  end if;
  if p_status='active' and not exists(select 1 from public.companies c where c.id=p_entity_id and c.is_active=true) then
    raise exception 'Active company not found.' using errcode='P0002';
  end if;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_company_host_accounts where company_id=p_entity_id for update;
  if not found then raise exception 'Company Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_company_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where company_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_company_host_accounts where company_id=p_entity_id;
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('company_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 end if;
 return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id,'status',p_status);
end; $function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_update_guest(p_user_id uuid, p_full_name text, p_phone text, p_is_active boolean, p_registration_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb; v_request_id uuid; v_status text;
begin
 if v_actor is null or not (public.hv_has_admin_permission('guests_view') AND (public.hv_has_admin_permission('manage_listings_review') OR public.hv_has_admin_permission('guests_edit'))) then raise exception 'Not authorized to manage Marketplace Guests.' using errcode='42501'; end if;
 if p_user_id is null or p_is_active is null or p_registration_status not in ('registered','pending','pending_review','rejected') or length(btrim(coalesce(p_full_name,'')))<2 then raise exception 'Invalid guest details or registration status.' using errcode='22023'; end if;
 v_status:=case when p_registration_status='pending' then 'pending_review' else p_registration_status end;
 select jsonb_build_object('full_name',full_name,'phone',phone,'is_active',is_active) into v_old from public.profiles where id=p_user_id for update;
 if not found then raise exception 'Guest profile not found.' using errcode='P0002'; end if;
 update public.profiles set full_name=btrim(p_full_name),phone=nullif(btrim(coalesce(p_phone,'')),''),is_active=p_is_active where id=p_user_id;
 select id into v_request_id from public.account_signup_requests where user_id=p_user_id and account_type='guest' order by requested_at desc,id desc limit 1 for update;
 if v_request_id is null then raise exception 'Guest registration record not found.' using errcode='P0002'; end if;
 update public.account_signup_requests set status=v_status,reviewed_at=now(),reviewed_by=v_actor,admin_notes=case when nullif(btrim(coalesce(p_reason,'')),'') is not null then btrim(p_reason) else admin_notes end where id=v_request_id;
 select jsonb_build_object('full_name',full_name,'phone',phone,'is_active',is_active) into v_new from public.profiles where id=p_user_id;
 insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('guest',p_user_id,'guest_updated',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new||jsonb_build_object('registration_status',v_status),v_actor);
 return jsonb_build_object('success',true,'user_id',p_user_id,'is_active',p_is_active,'registration_status',v_status);
end; $function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_update_host(p_host_kind text, p_entity_id uuid, p_display_name text, p_email text, p_phone text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_old jsonb; v_new jsonb; v_user_id uuid;
begin
  if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;
  if p_entity_id is null or p_host_kind not in ('individual','company') or length(btrim(coalesce(p_display_name,'')))<2 then
    raise exception 'Invalid Host details.' using errcode='22023';
  end if;
  if p_host_kind='individual' then
    if not exists(select 1 from public.marketplace_host_accounts h where h.user_id=p_entity_id) then
      raise exception 'Individual Host account not found.' using errcode='P0002';
    end if;
    select jsonb_build_object('full_name',full_name,'phone',phone) into v_old
      from public.profiles where id=p_entity_id for update;
    update public.profiles set full_name=btrim(p_display_name),phone=nullif(btrim(coalesce(p_phone,'')),'')
      where id=p_entity_id;
    select jsonb_build_object('full_name',full_name,'phone',phone) into v_new
      from public.profiles where id=p_entity_id;
    insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by)
      values('individual_host',p_entity_id,'host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
  else
    if not exists(select 1 from public.marketplace_company_host_accounts h where h.company_id=p_entity_id) then
      raise exception 'Company Host account not found.' using errcode='P0002';
    end if;
    select jsonb_build_object('name',name,'email',email,'phone',phone) into v_old
      from public.companies where id=p_entity_id for update;
    update public.companies set name=btrim(p_display_name),
      email=nullif(btrim(coalesce(p_email,'')),''),phone=nullif(btrim(coalesce(p_phone,'')),''),
      updated_at=now() where id=p_entity_id;
    select jsonb_build_object('name',name,'email',email,'phone',phone) into v_new
      from public.companies where id=p_entity_id;
    insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by)
      values('company_host',p_entity_id,'company_host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
  end if;
  return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id);
end; $function$;

CREATE OR REPLACE FUNCTION public.platform_admin_update_company(p_company_id uuid, p_name text, p_email text, p_phone text, p_address text, p_is_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_old public.companies%rowtype;
  v_new public.companies%rowtype;
  v_action text;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '28000';
  end if;

  if p_company_id is null then
    raise exception 'Company ID is required.' using errcode = '22023';
  end if;
  if nullif(btrim(p_name), '') is null then
    raise exception 'Company name is required.' using errcode = '22023';
  end if;
  if length(btrim(p_name)) > 160 or length(coalesce(p_email,'')) > 254
     or length(coalesce(p_phone,'')) > 40 or length(coalesce(p_address,'')) > 500 then
    raise exception 'One or more company fields exceed the allowed length.' using errcode = '22023';
  end if;
  if p_email is not null and btrim(p_email) <> ''
     and p_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid company email address is required.' using errcode = '22023';
  end if;

  select * into v_old
  from public.companies
  where id = p_company_id
  for update;

  if not found then
    raise exception 'Company not found.' using errcode = 'P0002';
  end if;

  if p_is_active is distinct from v_old.is_active
     and not public.hv_has_platform_permission('companies_suspend') then
    raise exception 'Missing permission: companies_suspend' using errcode='42501';
  end if;
  if (v_old.name is distinct from btrim(p_name)
      or v_old.email is distinct from nullif(btrim(coalesce(p_email,'')), '')
      or v_old.phone is distinct from nullif(btrim(coalesce(p_phone,'')), '')
      or v_old.address is distinct from nullif(btrim(coalesce(p_address,'')), ''))
     and not public.hv_has_platform_permission('companies_edit') then
    raise exception 'Missing permission: companies_edit' using errcode='42501';
  end if;

  update public.companies
  set name = btrim(p_name),
      email = nullif(btrim(coalesce(p_email,'')), ''),
      phone = nullif(btrim(coalesce(p_phone,'')), ''),
      address = nullif(btrim(coalesce(p_address,'')), ''),
      is_active = coalesce(p_is_active, v_old.is_active),
      updated_at = now()
  where id = p_company_id
  returning * into v_new;

  v_action := case
    when v_old.is_active is distinct from v_new.is_active then
      case when v_new.is_active then 'company_reactivated' else 'company_deactivated' end
    else 'company_profile_updated'
  end;

  insert into public.platform_company_audit_logs
    (company_id, action, old_values, new_values, performed_by)
  values (
    p_company_id,
    v_action,
    jsonb_build_object('name',v_old.name,'email',v_old.email,'phone',v_old.phone,'address',v_old.address,'is_active',v_old.is_active),
    jsonb_build_object('name',v_new.name,'email',v_new.email,'phone',v_new.phone,'address',v_new.address,'is_active',v_new.is_active),
    v_actor
  );

  return jsonb_build_object(
    'company_id', v_new.id,
    'name', v_new.name,
    'email', v_new.email,
    'phone', v_new.phone,
    'address', v_new.address,
    'is_active', v_new.is_active,
    'updated_at', v_new.updated_at
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_can_read_published_listing_media(p_bucket_id text, p_object_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_bucket_id = 'marketplace-listing-media' THEN EXISTS (
      SELECT 1
      FROM public.marketplace_listings l
      WHERE l.publication_status = 'published'
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            coalesce(l.listing_data -> 'photos', '[]'::jsonb)
          ) photo(value)
          WHERE photo.value ->> 'path' = p_object_name
        )
    )
    WHEN p_bucket_id = 'property-media' THEN EXISTS (
      SELECT 1
      FROM public.marketplace_listings l
      WHERE (
          l.publication_status = 'published'
          OR (
            l.publication_status = 'pending_review'
            AND public.hv_has_platform_permission('manage_listings_review')
          )
        )
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            coalesce(l.listing_data -> 'photos', '[]'::jsonb)
          ) photo(value)
          WHERE photo.value ->> 'path' = p_object_name
        )
    )
    ELSE false
  END;
$function$
;


DROP POLICY IF EXISTS platform_rbac_reservations_select ON public.reservations;
CREATE POLICY platform_rbac_reservations_select ON public.reservations FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('manage_bookings'));
DROP POLICY IF EXISTS platform_rbac_company_conversions_select ON public.company_account_conversions;
CREATE POLICY platform_rbac_company_conversions_select ON public.company_account_conversions FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('companies_convert'));
DROP POLICY IF EXISTS platform_rbac_company_conversion_events_select ON public.company_account_conversion_events;
CREATE POLICY platform_rbac_company_conversion_events_select ON public.company_account_conversion_events FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('companies_convert'));

DROP POLICY IF EXISTS platform_rbac_employee_departments_select ON public.employee_departments;
CREATE POLICY platform_rbac_employee_departments_select ON public.employee_departments FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view') OR company_id=(SELECT current_user_company_id()));
DROP POLICY IF EXISTS platform_rbac_maintenance_requests_select ON public.maintenance_requests;
CREATE POLICY platform_rbac_maintenance_requests_select ON public.maintenance_requests FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_maintenance_requests_update ON public.maintenance_requests;
CREATE POLICY platform_rbac_maintenance_requests_update ON public.maintenance_requests FOR UPDATE TO authenticated
USING (public.hv_has_platform_permission('operations_manage')) WITH CHECK (public.hv_has_platform_permission('operations_manage'));
DROP POLICY IF EXISTS platform_rbac_maintenance_activity_select ON public.maintenance_request_activity;
CREATE POLICY platform_rbac_maintenance_activity_select ON public.maintenance_request_activity FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_maintenance_photos_select ON public.maintenance_request_photos;
CREATE POLICY platform_rbac_maintenance_photos_select ON public.maintenance_request_photos FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('operations_view')
  OR (
    company_id=(SELECT current_user_company_id())
    AND EXISTS (
      SELECT 1 FROM public.maintenance_requests mr
      WHERE mr.id=maintenance_request_photos.maintenance_request_id
        AND mr.company_id=maintenance_request_photos.company_id
        AND (public.is_super_admin() OR public.can_manage_company_users() OR mr.assigned_to=(SELECT auth.uid()))
    )
  )
);

DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_select ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_select ON public.housekeeping_tasks FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_insert ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_insert ON public.housekeeping_tasks FOR INSERT TO authenticated
WITH CHECK (public.hv_has_platform_permission('operations_manage') AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id=housekeeping_tasks.task_id));
DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_update ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_update ON public.housekeeping_tasks FOR UPDATE TO authenticated
USING (public.hv_has_platform_permission('operations_manage')) WITH CHECK (public.hv_has_platform_permission('operations_manage') AND EXISTS (SELECT 1 FROM public.tasks t WHERE t.id=housekeeping_tasks.task_id));
DROP POLICY IF EXISTS platform_rbac_housekeeping_tasks_delete ON public.housekeeping_tasks;
CREATE POLICY platform_rbac_housekeeping_tasks_delete ON public.housekeeping_tasks FOR DELETE TO authenticated
USING (public.hv_has_platform_permission('operations_manage'));

DROP POLICY IF EXISTS platform_rbac_housekeeping_photos_select ON public.housekeeping_task_photos;
CREATE POLICY platform_rbac_housekeeping_photos_select ON public.housekeeping_task_photos FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('operations_view')
  OR (
    company_id=(SELECT current_user_company_id())
    AND EXISTS (
      SELECT 1 FROM public.housekeeping_tasks ht
      JOIN public.tasks t ON t.id=ht.task_id
      WHERE ht.task_id=housekeeping_task_photos.task_id
        AND t.company_id=housekeeping_task_photos.company_id
        AND (public.is_super_admin() OR public.can_manage_company_users() OR t.assigned_to=(SELECT auth.uid()))
    )
  )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_photos_insert ON public.housekeeping_task_photos;
CREATE POLICY platform_rbac_housekeeping_photos_insert ON public.housekeeping_task_photos FOR INSERT TO authenticated
WITH CHECK (
  uploaded_by=(SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.housekeeping_tasks ht
    JOIN public.tasks t ON t.id=ht.task_id
    WHERE ht.task_id=housekeeping_task_photos.task_id
      AND t.company_id=housekeeping_task_photos.company_id
      AND (
        public.hv_has_platform_permission('operations_manage')
        OR (
          housekeeping_task_photos.company_id=(SELECT current_user_company_id())
          AND (public.is_super_admin() OR public.can_manage_company_users() OR t.assigned_to=(SELECT auth.uid()))
        )
      )
  )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_photos_delete ON public.housekeeping_task_photos;
CREATE POLICY platform_rbac_housekeeping_photos_delete ON public.housekeeping_task_photos FOR DELETE TO authenticated
USING (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (public.is_super_admin() OR public.can_manage_company_users())
  )
);

DROP POLICY IF EXISTS platform_rbac_tasks_select ON public.tasks;
CREATE POLICY platform_rbac_tasks_select ON public.tasks FOR SELECT TO authenticated
USING (public.hv_has_platform_permission('operations_view'));
DROP POLICY IF EXISTS platform_rbac_tasks_insert ON public.tasks;
CREATE POLICY platform_rbac_tasks_insert ON public.tasks FOR INSERT TO authenticated
WITH CHECK (public.hv_has_platform_permission('operations_manage') AND created_by=(SELECT auth.uid()));
DROP POLICY IF EXISTS platform_rbac_tasks_update ON public.tasks;
CREATE POLICY platform_rbac_tasks_update ON public.tasks FOR UPDATE TO authenticated
USING (public.hv_has_platform_permission('operations_manage')) WITH CHECK (public.hv_has_platform_permission('operations_manage'));
DROP POLICY IF EXISTS platform_rbac_tasks_delete ON public.tasks;
CREATE POLICY platform_rbac_tasks_delete ON public.tasks FOR DELETE TO authenticated
USING (public.hv_has_platform_permission('operations_manage'));

DROP POLICY IF EXISTS platform_rbac_task_comments_select ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_select ON public.task_comments FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('operations_view')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (
      public.is_super_admin() OR public.can_manage_company_users()
      OR EXISTS (
        SELECT 1 FROM public.tasks t
        WHERE t.id=task_comments.task_id AND t.company_id=task_comments.company_id
          AND t.assigned_to=(SELECT auth.uid())
      )
    )
  )
);
DROP POLICY IF EXISTS platform_rbac_task_comments_insert ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_insert ON public.task_comments FOR INSERT TO authenticated
WITH CHECK (
  author_id=(SELECT auth.uid())
  AND (
    public.hv_has_platform_permission('operations_manage')
    OR (
      company_id=(SELECT current_user_company_id())
      AND (
        public.is_super_admin() OR public.can_manage_company_users()
        OR EXISTS (
          SELECT 1 FROM public.tasks t
          WHERE t.id=task_comments.task_id AND t.company_id=task_comments.company_id
            AND t.assigned_to=(SELECT auth.uid())
        )
      )
    )
  )
);
DROP POLICY IF EXISTS platform_rbac_task_comments_delete ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_delete ON public.task_comments FOR DELETE TO authenticated
USING (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (
      public.is_super_admin() OR public.can_manage_company_users() OR author_id=(SELECT auth.uid())
    )
  )
);

CREATE OR REPLACE FUNCTION public.platform_admin_finalize_company_conversion(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_conversion public.company_account_conversions%rowtype;
  v_recipient public.profiles%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_listing_count integer:=0;
  v_review_count integer:=0;
  v_booking_count integer:=0;
  v_booking_reassigned_count integer:=0;
  v_host_earnings_count integer:=0;
  v_host_payouts_count integer:=0;
  v_profile_count integer:=0;
  v_old_host jsonb:='{}'::jsonb;
  v_old_company_host jsonb:='{}'::jsonb;
  v_source_account_status text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,0));
  PERFORM 1 FROM public.companies WHERE id=p_company_id FOR UPDATE;

  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('companies_convert') THEN RAISE EXCEPTION 'Company conversion permission required.' USING ERRCODE='42501'; END IF;

  SELECT * INTO v_conversion FROM public.company_account_conversions WHERE company_id=p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No company conversion request was found.'; END IF;
  IF v_conversion.status='completed' THEN
    RETURN jsonb_build_object('success',true,'already_completed',true,'conversion_id',v_conversion.id,
      'conversion_type',v_conversion.conversion_type,'status',v_conversion.status);
  END IF;
  IF v_conversion.status NOT IN ('awaiting_subscription','ready_to_finalize') THEN
    RAISE EXCEPTION 'This conversion is not ready to finalize.';
  END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=v_conversion.recipient_user_id AND is_active=true FOR UPDATE;
  IF NOT FOUND OR v_recipient.company_id IS DISTINCT FROM p_company_id THEN
    RAISE EXCEPTION 'The selected recipient is no longer an active member of this company.';
  END IF;

  IF v_conversion.conversion_type='individual_saas' THEN
    IF v_conversion.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=v_conversion.target_billing_account_id
        AND a.owner_user_id=v_conversion.recipient_user_id
        AND a.account_type='personal' AND a.status='active'
    ) THEN RAISE EXCEPTION 'The recipient Individual SaaS billing account is not active.'; END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.marketplace_host_accounts h
      WHERE h.user_id=v_conversion.recipient_user_id AND h.status='active'
    ) THEN RAISE EXCEPTION 'An approved individual Marketplace Host account is required.'; END IF;

    SELECT s.* INTO v_subscription
    FROM public.subscriptions s
    JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
    WHERE s.billing_account_id=v_conversion.target_billing_account_id
      AND s.status IN ('active','grace_period','complimentary')
      AND s.unit_count BETWEEN 1 AND 20
      AND (s.status='complimentary' OR (s.current_period_end IS NOT NULL AND s.current_period_end + interval '7 days'>now()))
    ORDER BY s.current_period_end DESC LIMIT 1 FOR UPDATE OF s;
    IF NOT FOUND THEN RAISE EXCEPTION 'The recipient must complete an active Individual SaaS subscription before final conversion.'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_conversion.target_billing_account_id
        AND m.user_id<>v_conversion.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalizing the conversion.';
    END IF;

    SELECT count(*)::integer INTO v_active_company_properties
    FROM public.properties p WHERE p.company_id=p_company_id AND lower(pg_catalog.btrim(p.status))='active';
    SELECT count(*)::integer INTO v_active_personal_properties
    FROM public.properties p WHERE p.billing_account_id=v_conversion.target_billing_account_id
      AND p.company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(p.status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 OR v_subscription.unit_count<v_required_units THEN
      RAISE EXCEPTION 'The Individual SaaS subscription capacity is below the total active property count (% active properties). Upgrade the plan or deactivate properties before finalizing.',v_required_units;
    END IF;

    PERFORM set_config('hostavation.company_conversion_transfer',v_conversion.id::text,true);
    UPDATE public.properties SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_amenities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_beds SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_details SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_inventory SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_locations SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_media SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_utilities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    PERFORM set_config('hostavation.company_conversion_transfer','',true);
  END IF;

  SELECT to_jsonb(h) INTO v_old_host FROM public.marketplace_host_accounts h
  WHERE h.user_id=v_conversion.recipient_user_id;
  SELECT to_jsonb(ch) INTO v_old_company_host FROM public.marketplace_company_host_accounts ch
  WHERE ch.company_id=p_company_id;

  UPDATE public.marketplace_host_accounts
  SET host_type=CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      status='active',approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,v_actor),
      suspended_at=NULL,suspension_reason=NULL,updated_at=now()
  WHERE user_id=v_conversion.recipient_user_id;

  INSERT INTO public.marketplace_host_admin_audit_logs(
    host_user_id,action,reason,old_values,new_values,performed_by
  ) VALUES (
    v_conversion.recipient_user_id,'company_conversion_finalized',
    'Company account converted to '||v_conversion.conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      'status','active','source_company_id',p_company_id,'conversion_id',v_conversion.id),
    v_actor
  );

  UPDATE public.marketplace_company_host_accounts
  SET status='suspended',suspended_at=now(),
      suspension_reason='Company converted to an individual host account',updated_at=now()
  WHERE company_id=p_company_id AND status<>'suspended';

  UPDATE public.marketplace_listings
  SET host_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE company_id=p_company_id AND host_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_listing_count=ROW_COUNT;

  UPDATE public.marketplace_reviews r
  SET reviewee_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE r.reviewer_role='guest'
    AND r.listing_id IN (SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id)
    AND r.reviewee_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_review_count=ROW_COUNT;

  SELECT count(*)::integer INTO v_booking_count
  FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
  WHERE l.company_id=p_company_id;
  SELECT count(*)::integer INTO v_host_earnings_count
  FROM public.host_earnings e
  WHERE e.booking_id IN (
    SELECT b.id FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );
  SELECT count(*)::integer INTO v_host_payouts_count
  FROM public.host_payouts p
  WHERE p.host_user_id IN (
    SELECT DISTINCT b.host_user_id
    FROM public.booking_core b
    JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );

  -- Reassign unsettled marketplace bookings to the new host. Earnings-backed bookings
  -- retain their original host attribution so completed financial history is unchanged.
  UPDATE public.booking_core b
  SET host_user_id=v_conversion.recipient_user_id
  WHERE b.listing_id IN (
    SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id
  )
    AND b.host_user_id IS DISTINCT FROM v_conversion.recipient_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.host_earnings e WHERE e.booking_id=b.id
    );
  GET DIAGNOSTICS v_booking_reassigned_count=ROW_COUNT;

  IF v_conversion.conversion_type='individual_saas' THEN
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND id<>v_conversion.recipient_user_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.profiles
    SET role='owner',company_saas_access=false,is_super_admin=false
    WHERE id=v_conversion.recipient_user_id AND company_id=p_company_id;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id AND user_id<>v_conversion.recipient_user_id;
  ELSE
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id;
  END IF;

  SELECT count(*)::integer INTO v_profile_count
  FROM public.profiles
  WHERE company_id=p_company_id AND company_saas_access=true
    AND coalesce(is_platform_admin,false)=false;

  IF v_conversion.source_billing_account_id IS NOT NULL THEN
    SELECT status INTO v_source_account_status FROM public.billing_accounts
    WHERE id=v_conversion.source_billing_account_id FOR UPDATE;
    DELETE FROM public.billing_account_members WHERE billing_account_id=v_conversion.source_billing_account_id;
    UPDATE public.billing_accounts SET status='closed',updated_at=now()
    WHERE id=v_conversion.source_billing_account_id AND status<>'closed';
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,old_values,new_values
    ) VALUES (
      v_conversion.source_billing_account_id,v_actor,'platform_admin',
      'company_account_closed_by_conversion','billing_account',v_conversion.source_billing_account_id,
      'Company SaaS billing access closed after conversion.',
      jsonb_build_object('status',v_source_account_status),
      jsonb_build_object('status','closed','conversion_id',v_conversion.id)
    );
  END IF;

  UPDATE public.company_account_conversions
  SET status='completed',finalized_by=v_actor,completed_at=now(),updated_at=now(),
      snapshot=coalesce(snapshot,'{}'::jsonb)||jsonb_build_object(
        'active_company_properties',v_active_company_properties,
        'active_personal_properties',v_active_personal_properties,
        'required_unit_count',v_required_units,
        'marketplace_listings_transferred',v_listing_count,
        'guest_reviews_reassigned',v_review_count,
        'marketplace_bookings_visible_to_recipient',v_booking_count,
        'marketplace_bookings_transferred',v_booking_reassigned_count,
        'host_earnings_preserved',v_host_earnings_count,
        'host_payouts_preserved',v_host_payouts_count,
        'profiles_remaining_in_company',v_profile_count,
        'unsettled_bookings_transferred',v_booking_reassigned_count,
        'settled_booking_host_user_id_preserved',true,
        'company_host_account_suspended',true
      )
  WHERE id=v_conversion.id;

  INSERT INTO public.company_account_conversion_events(
    conversion_id,company_id,event_type,details,performed_by
  ) VALUES (
    v_conversion.id,p_company_id,'conversion_completed',
    jsonb_build_object('conversion_type',v_conversion.conversion_type,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count,
      'settled_booking_host_user_id_preserved',true,
      'host_earnings_and_payouts_not_reassigned',true),
    v_actor
  );

  INSERT INTO public.platform_company_audit_logs(company_id,action,old_values,new_values,performed_by)
  VALUES (
    p_company_id,'company_converted_to_individual_host',
    jsonb_build_object('conversion_status',v_conversion.status,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'company_host',coalesce(v_old_company_host,'{}'::jsonb)),
    jsonb_build_object('conversion_id',v_conversion.id,'conversion_type',v_conversion.conversion_type,
      'conversion_status','completed','recipient_user_id',v_conversion.recipient_user_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count),
    v_actor
  );

  IF v_conversion.target_billing_account_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values
    ) VALUES (
      v_conversion.target_billing_account_id,v_actor,'platform_admin',
      'personal_account_received_company_properties','company_conversion',v_conversion.id,
      'Individual SaaS conversion completed.',
      jsonb_build_object('company_id',p_company_id,'property_count',v_active_company_properties)
    );
  END IF;

  RETURN jsonb_build_object('success',true,'conversion_id',v_conversion.id,
    'conversion_type',v_conversion.conversion_type,'status','completed',
    'marketplace_listings_transferred',v_listing_count,'guest_reviews_reassigned',v_review_count,
    'marketplace_bookings_visible_to_recipient',v_booking_count,
    'host_earnings_preserved',v_host_earnings_count,'host_payouts_preserved',v_host_payouts_count);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_prepare_company_conversion(p_company_id uuid, p_recipient_user_id uuid, p_conversion_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_company public.companies%rowtype;
  v_recipient public.profiles%rowtype;
  v_existing public.company_account_conversions%rowtype;
  v_source_id uuid;
  v_source_count integer:=0;
  v_source_subscriptions integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_open_purchase_requests integer:=0;
  v_open_maintenance_requests integer:=0;
  v_wallet_balance numeric(14,2):=0;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_personal_account public.billing_accounts%rowtype;
  v_personal_count integer:=0;
  v_personal_created boolean:=false;
  v_active_sub_count integer:=0;
  v_subscription public.subscriptions%rowtype;
  v_conversion_id uuid;
  v_status text;
  v_host public.marketplace_host_accounts%rowtype;
  v_old_host jsonb:='{}'::jsonb;
  v_host_type text;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR NOT public.hv_has_platform_permission('companies_convert') THEN RAISE EXCEPTION 'Company conversion permission required.' USING ERRCODE='42501'; END IF;
  IF p_conversion_type NOT IN ('individual_saas','marketplace_host') THEN RAISE EXCEPTION 'Unsupported conversion type.'; END IF;

  SELECT * INTO v_company FROM public.companies WHERE id=p_company_id FOR UPDATE;
  IF NOT FOUND OR v_company.is_active IS DISTINCT FROM true THEN RAISE EXCEPTION 'An active company is required for conversion.'; END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=p_recipient_user_id AND company_id=p_company_id AND is_active=true
  FOR UPDATE;
  IF NOT FOUND OR coalesce(v_recipient.is_platform_admin,false) THEN
    RAISE EXCEPTION 'Select an active regular company member as the new individual host.';
  END IF;

  SELECT * INTO v_existing FROM public.company_account_conversions
  WHERE company_id=p_company_id AND status<>'cancelled' FOR UPDATE;
  IF FOUND THEN
    IF v_existing.recipient_user_id=p_recipient_user_id
       AND v_existing.conversion_type=p_conversion_type
       AND v_existing.status IN ('awaiting_subscription','ready_to_finalize') THEN
      RETURN jsonb_build_object('success',true,'already_prepared',true,
        'conversion_id',v_existing.id,'conversion_type',v_existing.conversion_type,
        'status',v_existing.status,'target_billing_account_id',v_existing.target_billing_account_id,
        'required_unit_count',coalesce((v_existing.snapshot->>'required_unit_count')::integer,1));
    END IF;
    RAISE EXCEPTION 'This company already has a pending or completed conversion.';
  END IF;

  SELECT count(*)::integer INTO v_source_count FROM public.billing_accounts
  WHERE company_id=p_company_id AND account_type='company' AND status<>'closed';
  IF v_source_count>1 THEN RAISE EXCEPTION 'More than one open company billing account exists. Resolve billing account duplication before conversion.'; END IF;

  IF v_source_count=1 THEN
    SELECT id INTO v_source_id FROM public.billing_accounts
    WHERE company_id=p_company_id AND account_type='company' AND status<>'closed'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    SELECT count(*)::integer INTO v_source_subscriptions FROM public.subscriptions
    WHERE billing_account_id=v_source_id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_source_subscriptions>0 THEN RAISE EXCEPTION 'Resolve or cancel the company subscription before conversion. Existing subscription history will be preserved.'; END IF;

    SELECT count(*)::integer INTO v_open_invoices FROM public.invoices
    WHERE billing_account_id=v_source_id AND status IN ('draft','issued','overdue');
    SELECT count(*)::integer INTO v_pending_payments FROM public.payments
    WHERE billing_account_id=v_source_id AND status IN ('pending','processing');
    SELECT count(*)::integer INTO v_pending_transfers FROM public.bank_transfer_submissions
    WHERE billing_account_id=v_source_id AND status='submitted';
    SELECT coalesce(sum(balance),0) INTO v_wallet_balance FROM public.wallets
    WHERE billing_account_id=v_source_id;
    IF v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
      RAISE EXCEPTION 'Resolve outstanding company billing items before conversion (invoices %, payments %, bank transfers %, wallet balance %).',
        v_open_invoices,v_pending_payments,v_pending_transfers,v_wallet_balance;
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_open_purchase_requests FROM public.maintenance_purchase_requests
  WHERE company_id=p_company_id AND status IN ('draft','pending_approval','approved','partially_received');
  SELECT count(*)::integer INTO v_open_maintenance_requests FROM public.maintenance_requests
  WHERE company_id=p_company_id
    AND lower(pg_catalog.btrim(status)) NOT IN ('closed','cancelled','completed');
  IF v_open_purchase_requests>0 OR v_open_maintenance_requests>0 THEN
    RAISE EXCEPTION 'Complete or cancel all open maintenance requests and maintenance purchase requests before conversion (maintenance %, purchasing %).',
      v_open_maintenance_requests,v_open_purchase_requests;
  END IF;

  IF p_conversion_type='individual_saas' THEN
    SELECT count(*)::integer INTO v_active_company_properties FROM public.properties
    WHERE company_id=p_company_id AND lower(pg_catalog.btrim(status))='active';

    SELECT count(*)::integer INTO v_personal_count FROM public.billing_accounts
    WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed';
    IF v_personal_count>1 THEN RAISE EXCEPTION 'The selected user has multiple personal billing accounts. Resolve them before conversion.'; END IF;

    IF v_personal_count=1 THEN
      SELECT * INTO v_personal_account FROM public.billing_accounts
      WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
      IF v_personal_account.status<>'active' THEN RAISE EXCEPTION 'The selected user already has a non-active personal billing account. Resolve it before conversion.'; END IF;
      IF EXISTS (SELECT 1 FROM public.company_account_conversions c
        WHERE c.target_billing_account_id=v_personal_account.id AND c.status<>'cancelled') THEN
        RAISE EXCEPTION 'The selected personal billing account is already linked to another company conversion.';
      END IF;
    ELSE
      INSERT INTO public.billing_accounts(account_name,account_type,owner_user_id,company_id,status)
      VALUES(left(coalesce(nullif(btrim(v_recipient.full_name),''),'Individual Host')||' · Individual SaaS',200),
        'personal',p_recipient_user_id,NULL,'active')
      RETURNING * INTO v_personal_account;
      v_personal_created:=true;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_personal_account.id
        AND m.user_id<>p_recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The selected personal billing account has other members. Remove them before converting the company.';
    END IF;

    INSERT INTO public.billing_account_members(billing_account_id,user_id,member_role,added_by)
    VALUES(v_personal_account.id,p_recipient_user_id,'owner',v_actor)
    ON CONFLICT (billing_account_id,user_id) DO UPDATE SET member_role='owner';

    INSERT INTO public.wallets(billing_account_id,currency,balance)
    VALUES(v_personal_account.id,'EGP',0) ON CONFLICT DO NOTHING;

    SELECT count(*)::integer INTO v_active_personal_properties FROM public.properties
    WHERE billing_account_id=v_personal_account.id AND company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 THEN
      RAISE EXCEPTION 'Individual SaaS plans support up to 20 active properties. This company has % active properties and the selected user already has % active personal properties. Reduce the active count before conversion.',
        v_active_company_properties,v_active_personal_properties;
    END IF;

    SELECT count(*)::integer INTO v_active_sub_count FROM public.subscriptions
    WHERE billing_account_id=v_personal_account.id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_active_sub_count>1 THEN RAISE EXCEPTION 'The selected personal account has multiple current or pending subscriptions. Resolve them before conversion.'; END IF;
    IF v_active_sub_count=1 THEN
      SELECT s.* INTO v_subscription FROM public.subscriptions s
      WHERE s.billing_account_id=v_personal_account.id
        AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
      IF v_subscription.status IN ('active','grace_period')
         AND v_subscription.current_period_end + interval '7 days'>now()
         AND v_subscription.unit_count>=v_required_units THEN
        v_status:='ready_to_finalize';
      ELSIF v_subscription.status IN ('active','grace_period') THEN
        RAISE EXCEPTION 'The selected user already has an Individual SaaS subscription, but its capacity is below the combined active property count. Upgrade or resolve that subscription first.';
      ELSE
        RAISE EXCEPTION 'The selected personal account has a pending, suspended, or past-due subscription. Resolve it before conversion.';
      END IF;
    ELSE
      v_status:='awaiting_subscription';
    END IF;
    v_host_type:='saas_linked';
  ELSE
    v_status:='ready_to_finalize';
    v_host_type:='standalone';
  END IF;

  SELECT * INTO v_host FROM public.marketplace_host_accounts WHERE user_id=p_recipient_user_id FOR UPDATE;
  v_old_host:=CASE WHEN FOUND THEN to_jsonb(v_host) ELSE '{}'::jsonb END;
  IF FOUND THEN
    UPDATE public.marketplace_host_accounts
    SET host_type=v_host_type,status='active',approved_at=coalesce(approved_at,now()),
      approved_by=coalesce(approved_by,v_actor),suspended_at=NULL,suspension_reason=NULL,updated_at=now()
    WHERE user_id=p_recipient_user_id;
  ELSE
    INSERT INTO public.marketplace_host_accounts(user_id,host_type,status,approved_at,approved_by)
    VALUES(p_recipient_user_id,v_host_type,'active',now(),v_actor);
  END IF;

  INSERT INTO public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by)
  VALUES(p_recipient_user_id,'company_conversion_prepared',
    'Platform Admin prepared company conversion to '||p_conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',v_host_type,'status','active','company_id',p_company_id),v_actor);

  INSERT INTO public.company_account_conversions(
    company_id,recipient_user_id,conversion_type,status,source_billing_account_id,target_billing_account_id,
    target_billing_account_created,requested_by,snapshot
  ) VALUES(
    p_company_id,p_recipient_user_id,p_conversion_type,v_status,v_source_id,
    CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
    v_personal_created,v_actor,
    jsonb_build_object('active_company_properties',v_active_company_properties,
      'active_personal_properties',v_active_personal_properties,'required_unit_count',v_required_units,
      'company_open_purchase_requests',v_open_purchase_requests,'source_open_invoices',v_open_invoices,
      'source_pending_payments',v_pending_payments,'source_pending_bank_transfers',v_pending_transfers,
      'source_wallet_balance',v_wallet_balance)
  ) RETURNING id INTO v_conversion_id;

  INSERT INTO public.company_account_conversion_events(conversion_id,company_id,event_type,details,performed_by)
  VALUES(v_conversion_id,p_company_id,'conversion_prepared',
    jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id,
      'status',v_status,'source_billing_account_id',v_source_id,
      'target_billing_account_id',CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
      'target_billing_account_created',v_personal_created,'required_unit_count',v_required_units),v_actor);

  IF v_source_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values)
    VALUES(v_source_id,v_actor,'platform_admin','company_conversion_prepared','company_conversion',v_conversion_id,
      'Company conversion prepared; source billing account remains active until finalization.',
      jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id));
  END IF;

  IF v_status='ready_to_finalize' THEN
    v_result:=public.platform_admin_finalize_company_conversion(p_company_id);
    RETURN v_result||jsonb_build_object('prepared',true,'required_unit_count',v_required_units);
  END IF;

  RETURN jsonb_build_object('success',true,'prepared',true,'conversion_id',v_conversion_id,
    'conversion_type',p_conversion_type,'status',v_status,'recipient_user_id',p_recipient_user_id,
    'target_billing_account_id',v_personal_account.id,'target_billing_account_created',v_personal_created,
    'required_unit_count',v_required_units,
    'next_step','The recipient must complete the Individual SaaS subscription checkout. Platform Admin can finalize after XPay confirms payment.');
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_update_employee_role(p_target_user_id uuid, p_new_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor_id uuid;
    v_target_company_id uuid;
    v_old_role text;
BEGIN
    v_actor_id := auth.uid();

    -- Require an authenticated user
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF NOT public.hv_has_platform_permission('users_edit') THEN RAISE EXCEPTION 'Platform user edit permission required' USING ERRCODE='42501'; END IF;

    -- Only allow these two roles
    IF p_new_role NOT IN ('admin', 'employee') THEN
        RAISE EXCEPTION 'Invalid role. Only admin and employee are allowed';
    END IF;

    -- Prevent self-modification
    IF p_target_user_id = v_actor_id THEN
        RAISE EXCEPTION 'You cannot change your own role';
    END IF;

    -- Lock and validate the target profile
    SELECT
        p.company_id,
        p.role
    INTO
        v_target_company_id,
        v_old_role
    FROM public.profiles p
    WHERE p.id = p_target_user_id
      AND p.company_id IS NOT NULL
      AND p.role IN ('admin', 'employee')
      AND p.is_super_admin = false
      AND p.is_platform_admin = false
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target user not found or not eligible for role modification';
    END IF;

    -- Do not create unnecessary audit entries
    IF v_old_role = p_new_role THEN
        RETURN jsonb_build_object(
            'success', true,
            'changed', false,
            'message', 'User already has this role'
        );
    END IF;

    -- Update only the role field
    UPDATE public.profiles
    SET role = p_new_role
    WHERE id = p_target_user_id;

    -- Record the change
    INSERT INTO public.platform_role_audit_logs (
        company_id,
        target_user_id,
        changed_by,
        old_role,
        new_role
    )
    VALUES (
        v_target_company_id,
        p_target_user_id,
        v_actor_id,
        v_old_role,
        p_new_role
    );

    RETURN jsonb_build_object(
        'success', true,
        'changed', true,
        'company_id', v_target_company_id,
        'user_id', p_target_user_id,
        'old_role', v_old_role,
        'new_role', p_new_role
    );
END;
$function$
;


DROP POLICY IF EXISTS platform_rbac_maintenance_photos_insert ON public.maintenance_request_photos;
CREATE POLICY platform_rbac_maintenance_photos_insert ON public.maintenance_request_photos FOR INSERT TO authenticated
WITH CHECK (public.hv_has_platform_permission('operations_manage') AND uploaded_by=(SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.maintenance_requests mr WHERE mr.id=maintenance_request_photos.maintenance_request_id AND mr.company_id=maintenance_request_photos.company_id));
DROP POLICY IF EXISTS platform_rbac_maintenance_photos_delete ON public.maintenance_request_photos;
CREATE POLICY platform_rbac_maintenance_photos_delete ON public.maintenance_request_photos FOR DELETE TO authenticated
USING (public.hv_has_platform_permission('operations_manage'));

DROP POLICY IF EXISTS platform_rbac_task_comments_update ON public.task_comments;
CREATE POLICY platform_rbac_task_comments_update ON public.task_comments FOR UPDATE TO authenticated
USING (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (public.is_super_admin() OR public.can_manage_company_users() OR author_id=(SELECT auth.uid()))
  )
)
WITH CHECK (
  public.hv_has_platform_permission('operations_manage')
  OR (
    company_id=(SELECT current_user_company_id())
    AND (public.is_super_admin() OR public.can_manage_company_users() OR author_id=(SELECT auth.uid()))
  )
);

DROP POLICY IF EXISTS platform_rbac_housekeeping_storage_select ON storage.objects;
CREATE POLICY platform_rbac_housekeeping_storage_select ON storage.objects FOR SELECT TO authenticated
USING (
 bucket_id='housekeeping-photos'
 AND array_length(storage.foldername(name),1)=3
 AND (storage.foldername(name))[3]=ANY(ARRAY['Before','During','After'])
 AND EXISTS (
   SELECT 1 FROM public.housekeeping_tasks ht JOIN public.tasks t ON t.id=ht.task_id
   WHERE t.id::text=(storage.foldername(objects.name))[2]
     AND t.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_view')
 )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_storage_insert ON storage.objects;
CREATE POLICY platform_rbac_housekeeping_storage_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
 bucket_id='housekeeping-photos'
 AND array_length(storage.foldername(name),1)=3
 AND (storage.foldername(name))[3]=ANY(ARRAY['Before','During','After'])
 AND EXISTS (
   SELECT 1 FROM public.housekeeping_tasks ht JOIN public.tasks t ON t.id=ht.task_id
   WHERE t.id::text=(storage.foldername(objects.name))[2]
     AND t.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);
DROP POLICY IF EXISTS platform_rbac_housekeeping_storage_delete ON storage.objects;
CREATE POLICY platform_rbac_housekeeping_storage_delete ON storage.objects FOR DELETE TO authenticated
USING (
 bucket_id='housekeeping-photos'
 AND array_length(storage.foldername(name),1)=3
 AND (storage.foldername(name))[3]=ANY(ARRAY['Before','During','After'])
 AND EXISTS (
   SELECT 1 FROM public.housekeeping_tasks ht JOIN public.tasks t ON t.id=ht.task_id
   WHERE t.id::text=(storage.foldername(objects.name))[2]
     AND t.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);

DROP POLICY IF EXISTS platform_rbac_maintenance_storage_select ON storage.objects;
CREATE POLICY platform_rbac_maintenance_storage_select ON storage.objects FOR SELECT TO authenticated
USING (
 bucket_id='maintenance-photos'
 AND array_length(storage.foldername(name),1)=3
 AND lower((storage.foldername(name))[3])=ANY(ARRAY['before','during','after'])
 AND EXISTS (
   SELECT 1 FROM public.maintenance_requests mr
   WHERE mr.id::text=(storage.foldername(objects.name))[2]
     AND mr.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_view')
 )
);
DROP POLICY IF EXISTS platform_rbac_maintenance_storage_insert ON storage.objects;
CREATE POLICY platform_rbac_maintenance_storage_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
 bucket_id='maintenance-photos'
 AND array_length(storage.foldername(name),1)=3
 AND lower((storage.foldername(name))[3])=ANY(ARRAY['before','during','after'])
 AND EXISTS (
   SELECT 1 FROM public.maintenance_requests mr
   WHERE mr.id::text=(storage.foldername(objects.name))[2]
     AND mr.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);
DROP POLICY IF EXISTS platform_rbac_maintenance_storage_delete ON storage.objects;
CREATE POLICY platform_rbac_maintenance_storage_delete ON storage.objects FOR DELETE TO authenticated
USING (
 bucket_id='maintenance-photos'
 AND array_length(storage.foldername(name),1)=3
 AND lower((storage.foldername(name))[3])=ANY(ARRAY['before','during','after'])
 AND EXISTS (
   SELECT 1 FROM public.maintenance_requests mr
   WHERE mr.id::text=(storage.foldername(objects.name))[2]
     AND mr.company_id::text=(storage.foldername(objects.name))[1]
     AND public.hv_has_platform_permission('operations_manage')
 )
);


-- Review moderation writes are RPC-only so moderators cannot alter review
-- content, authorship, ratings or report identity through direct table updates.
DROP POLICY IF EXISTS platform_rbac_review_reports_update ON public.marketplace_review_reports;
DROP POLICY IF EXISTS platform_rbac_reviews_update ON public.marketplace_reviews;

CREATE OR REPLACE FUNCTION public.hv_platform_moderate_review(p_review_id uuid,p_moderation_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_old_status text;
BEGIN
  IF NOT public.hv_has_platform_permission('marketplace_moderate') THEN
    RAISE EXCEPTION 'Marketplace moderation permission required.' USING ERRCODE='42501';
  END IF;
  IF p_review_id IS NULL OR p_moderation_status IS NULL OR p_moderation_status NOT IN ('visible','hidden','removed') THEN
    RAISE EXCEPTION 'Invalid review moderation request.' USING ERRCODE='22023';
  END IF;
  SELECT moderation_status INTO v_old_status
  FROM public.marketplace_reviews WHERE id=p_review_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review not found.' USING ERRCODE='P0002'; END IF;
  IF v_old_status IS DISTINCT FROM p_moderation_status THEN
    UPDATE public.marketplace_reviews
    SET moderation_status=p_moderation_status,updated_at=now()
    WHERE id=p_review_id;
    INSERT INTO public.marketplace_review_moderation_audit(
      review_id,action,old_value,new_value,performed_by
    ) VALUES(p_review_id,'review_status_changed',v_old_status,p_moderation_status,(SELECT auth.uid()));
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_moderate_review(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_moderate_review(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hv_platform_resolve_review_report(p_report_id uuid,p_status text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_old_status text;
BEGIN
  IF NOT public.hv_has_platform_permission('marketplace_moderate') THEN
    RAISE EXCEPTION 'Marketplace moderation permission required.' USING ERRCODE='42501';
  END IF;
  IF p_report_id IS NULL OR p_status IS NULL OR p_status NOT IN ('reviewing','resolved','dismissed') THEN
    RAISE EXCEPTION 'Invalid review report status.' USING ERRCODE='22023';
  END IF;
  SELECT status INTO v_old_status
  FROM public.marketplace_review_reports WHERE id=p_report_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Review report not found.' USING ERRCODE='P0002'; END IF;
  IF v_old_status IN ('resolved','dismissed') THEN
    RAISE EXCEPTION 'Closed review reports cannot be reopened.' USING ERRCODE='42501';
  END IF;
  IF p_status='reviewing' AND v_old_status<>'open' THEN
    RAISE EXCEPTION 'Only open reports can be marked reviewing.' USING ERRCODE='22023';
  END IF;
  IF v_old_status IS DISTINCT FROM p_status THEN
    UPDATE public.marketplace_review_reports
    SET status=p_status,
        resolved_at=CASE WHEN p_status IN ('resolved','dismissed') THEN now() ELSE NULL END,
        resolved_by=CASE WHEN p_status IN ('resolved','dismissed') THEN (SELECT auth.uid()) ELSE NULL END
    WHERE id=p_report_id;
    INSERT INTO public.marketplace_review_moderation_audit(
      report_id,action,old_value,new_value,performed_by
    ) VALUES(p_report_id,'report_status_changed',v_old_status,p_status,(SELECT auth.uid()));
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.hv_platform_resolve_review_report(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_platform_resolve_review_report(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION private.hv_reject_marketplace_review_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Marketplace review moderation audit records are immutable.' USING ERRCODE='42501';
END;
$function$;
DROP TRIGGER IF EXISTS marketplace_review_moderation_audit_immutable ON public.marketplace_review_moderation_audit;
CREATE TRIGGER marketplace_review_moderation_audit_immutable
BEFORE UPDATE OR DELETE ON public.marketplace_review_moderation_audit
FOR EACH ROW EXECUTE FUNCTION private.hv_reject_marketplace_review_audit_mutation();
REVOKE ALL ON FUNCTION private.hv_reject_marketplace_review_audit_mutation() FROM PUBLIC,anon,authenticated,service_role;


-- Remove permissive legacy policies. PostgreSQL ORs permissive policies, so
-- leaving these in place would let legacy is_platform_admin flags bypass RBAC.
DROP POLICY IF EXISTS "Platform admins read signup requests" ON public.account_signup_requests;
DROP POLICY IF EXISTS account_signup_requests_platform_admin_select ON public.account_signup_requests;
DROP POLICY IF EXISTS booking_core_platform_admin_dashboard_read ON public.booking_core;
DROP POLICY IF EXISTS "Super admin inserts companies" ON public.companies;
DROP POLICY IF EXISTS "Super admin reads all companies" ON public.companies;
DROP POLICY IF EXISTS "Super admin updates companies" ON public.companies;
DROP POLICY IF EXISTS company_account_conversion_events_platform_read ON public.company_account_conversion_events;
DROP POLICY IF EXISTS company_account_conversions_platform_read ON public.company_account_conversions;
DROP POLICY IF EXISTS employee_departments_select_company_scope ON public.employee_departments;
DROP POLICY IF EXISTS housekeeping_photos_delete ON public.housekeeping_task_photos;
DROP POLICY IF EXISTS housekeeping_photos_insert ON public.housekeeping_task_photos;
DROP POLICY IF EXISTS housekeeping_photos_select ON public.housekeeping_task_photos;
DROP POLICY IF EXISTS housekeeping_tasks_insert ON public.housekeeping_tasks;
DROP POLICY IF EXISTS housekeeping_tasks_select ON public.housekeeping_tasks;
DROP POLICY IF EXISTS maintenance_activity_select_company ON public.maintenance_request_activity;
DROP POLICY IF EXISTS maintenance_photos_select_company ON public.maintenance_request_photos;
DROP POLICY IF EXISTS maintenance_requests_select_company ON public.maintenance_requests;
DROP POLICY IF EXISTS marketplace_host_admin_audit_read ON public.marketplace_host_admin_audit_logs;
DROP POLICY IF EXISTS hv_cohosts_read ON public.marketplace_listing_cohosts;
DROP POLICY IF EXISTS marketplace_review_moderation_audit_admin_read ON public.marketplace_review_moderation_audit;
DROP POLICY IF EXISTS marketplace_review_reports_platform_admin_select ON public.marketplace_review_reports;
DROP POLICY IF EXISTS marketplace_review_reports_platform_admin_update ON public.marketplace_review_reports;
DROP POLICY IF EXISTS marketplace_reviews_platform_admin_select ON public.marketplace_reviews;
DROP POLICY IF EXISTS marketplace_reviews_platform_admin_update ON public.marketplace_reviews;
DROP POLICY IF EXISTS payments_platform_admin_dashboard_read ON public.payments;
DROP POLICY IF EXISTS platform_company_audit_logs_admin_read ON public.platform_company_audit_logs;
DROP POLICY IF EXISTS "Super admin reads all profiles" ON public.profiles;
DROP POLICY IF EXISTS properties_platform_admin_dashboard_read ON public.properties;
DROP POLICY IF EXISTS reservation_service_fee_transactions_platform_admin_dashboard_read ON public.reservation_service_fee_transactions;
DROP POLICY IF EXISTS reservations_platform_admin_dashboard_read ON public.reservations;
DROP POLICY IF EXISTS subscriptions_platform_admin_dashboard_read ON public.subscriptions;
DROP POLICY IF EXISTS task_comments_delete ON public.task_comments;
DROP POLICY IF EXISTS task_comments_insert ON public.task_comments;
DROP POLICY IF EXISTS task_comments_select ON public.task_comments;
DROP POLICY IF EXISTS tasks_delete ON public.tasks;
DROP POLICY IF EXISTS tasks_insert ON public.tasks;
DROP POLICY IF EXISTS tasks_select ON public.tasks;
DROP POLICY IF EXISTS tasks_update ON public.tasks;

-- Co-host visibility remains scoped to the co-host, listing host, or Marketplace viewers.
DROP POLICY IF EXISTS platform_rbac_cohosts_select ON public.marketplace_listing_cohosts;
CREATE POLICY platform_rbac_cohosts_select ON public.marketplace_listing_cohosts
FOR SELECT TO authenticated
USING (
  cohost_user_id=(SELECT auth.uid())
  OR public.hv_is_listing_host(listing_id)
  OR public.hv_has_platform_permission('marketplace_view')
);


-- Support roles are authorized by their explicit permissions, not the legacy platform-admin flag.
CREATE OR REPLACE FUNCTION public.hv_support_admin_get_ticket(p_ticket_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_ticket jsonb; v_messages jsonb;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 select jsonb_build_object('id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
 'requester_name',p.full_name,'requester_phone',p.phone,'service_area',t.service_area,'category',t.category,
 'subject',t.subject,'description',t.description,'priority',t.priority,'status',t.status,
 'company_id',t.company_id,'company_name',c.name,'billing_account_id',t.billing_account_id,
 'billing_account_name',ba.account_name,'subscription_id',t.subscription_id,'booking_id',t.booking_id,
 'assigned_to',t.assigned_to,'assignee_name',ap.full_name,'created_at',t.created_at,'updated_at',t.updated_at)
 into v_ticket from public.hv_support_tickets t
 left join public.profiles p on p.id=t.requester_user_id
 left join public.companies c on c.id=t.company_id
 left join public.billing_accounts ba on ba.id=t.billing_account_id
 left join public.profiles ap on ap.id=t.assigned_to where t.id=p_ticket_id;
 if v_ticket is null then raise exception 'Ticket not found' using errcode='P0002'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_user_id',m.sender_user_id,
 'sender_name',p.full_name,'sender_role',m.sender_role,'message',m.message,
 'is_internal_note',m.is_internal_note,'created_at',m.created_at) order by m.created_at),'[]'::jsonb)
 into v_messages from public.hv_support_ticket_messages m
 left join public.profiles p on p.id=m.sender_user_id where m.ticket_id=p_ticket_id;
 return jsonb_build_object('ticket',v_ticket,'messages',v_messages);
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_admin_list_tickets(p_status text DEFAULT NULL::text, p_service_area text DEFAULT NULL::text, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_rows jsonb;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 select coalesce(jsonb_agg(x order by (x->>'updated_at') desc),'[]'::jsonb) into v_rows
 from (
  select jsonb_build_object(
   'id',t.id,'ticket_number',t.ticket_number,'requester_user_id',t.requester_user_id,
   'requester_name',p.full_name,'requester_phone',p.phone,'requester_role',p.role,
   'service_area',t.service_area,'category',t.category,'subject',t.subject,
   'description',t.description,'priority',t.priority,'status',t.status,
   'company_id',t.company_id,'company_name',c.name,
   'billing_account_id',t.billing_account_id,'billing_account_name',ba.account_name,
   'subscription_id',t.subscription_id,'booking_id',t.booking_id,
   'assigned_to',t.assigned_to,'assignee_name',ap.full_name,
   'created_at',t.created_at,'updated_at',t.updated_at,'last_message_at',t.last_message_at
  ) x from public.hv_support_tickets t
  left join public.profiles p on p.id=t.requester_user_id
  left join public.companies c on c.id=t.company_id
  left join public.billing_accounts ba on ba.id=t.billing_account_id
  left join public.profiles ap on ap.id=t.assigned_to
  where (p_status is null or t.status=p_status)
    and (p_service_area is null or t.service_area=p_service_area)
  order by t.updated_at desc limit greatest(1,least(coalesce(p_limit,100),250))
 ) q;
 return v_rows;
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_admin_reply(p_ticket_id uuid, p_message text, p_is_internal_note boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_message_id uuid; v_status text;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 if p_message is null or char_length(btrim(p_message))<1 or char_length(p_message)>10000 then
  raise exception 'Message must contain 1 to 10000 characters' using errcode='22023';
 end if;
 select status into v_status from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 insert into public.hv_support_ticket_messages(ticket_id,sender_user_id,sender_role,message,is_internal_note)
 values(p_ticket_id,v_actor,'support',btrim(p_message),coalesce(p_is_internal_note,false))
 returning id into v_message_id;
 update public.hv_support_tickets set last_message_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_ticket_id;
 insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,event_note)
 values(p_ticket_id,v_actor,case when coalesce(p_is_internal_note,false) then 'internal_note_added' else 'message_added' end,'Support response recorded');
 return v_message_id;
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_admin_update_ticket(p_ticket_id uuid, p_status text DEFAULT NULL::text, p_priority text DEFAULT NULL::text, p_assigned_to uuid DEFAULT NULL::uuid, p_update_assignment boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := (select auth.uid()); v_old_status text; v_old_priority text; v_old_assignee uuid;
begin
 if v_actor is null or not public.hv_has_platform_permission('support_manage_tickets') then
  raise exception 'Support ticket permission required' using errcode='42501';
 end if;
 if p_status is not null and p_status not in ('open','in_progress','waiting_for_customer','waiting_internal','resolved','closed') then
  raise exception 'Invalid ticket status' using errcode='22023';
 end if;
 if p_priority is not null and p_priority not in ('low','normal','high','urgent') then
  raise exception 'Invalid ticket priority' using errcode='22023';
 end if;
 if p_update_assignment and p_assigned_to is not null and not private.hv_user_has_platform_permission(p_assigned_to,'support_manage_tickets') then
  raise exception 'Assignee must be an active Support Agent or staff member with support ticket access' using errcode='22023';
 end if;
 select status,priority,assigned_to into v_old_status,v_old_priority,v_old_assignee
 from public.hv_support_tickets where id=p_ticket_id for update;
 if not found then raise exception 'Ticket not found' using errcode='P0002'; end if;
 update public.hv_support_tickets set
  status=coalesce(p_status,status),priority=coalesce(p_priority,priority),
  assigned_to=case when p_update_assignment then p_assigned_to else assigned_to end,
  resolved_at=case when p_status='resolved' then clock_timestamp() when p_status in ('open','in_progress','waiting_for_customer','waiting_internal') then null else resolved_at end,
  closed_at=case when p_status='closed' then clock_timestamp() when p_status is not null and p_status<>'closed' then null else closed_at end,
  updated_at=clock_timestamp()
 where id=p_ticket_id;
 if p_status is not null and p_status<>v_old_status then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'status_changed',v_old_status,p_status);
 end if;
 if p_priority is not null and p_priority<>v_old_priority then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,'priority_changed',v_old_priority,p_priority);
 end if;
 if p_update_assignment and p_assigned_to is distinct from v_old_assignee then
  insert into public.hv_support_ticket_events(ticket_id,actor_user_id,event_type,old_value,new_value)
  values(p_ticket_id,v_actor,case when p_assigned_to is null then 'unassigned' else 'assigned' end,v_old_assignee::text,p_assigned_to::text);
 end if;
 return true;
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_support_get_booking_details(p_booking_id uuid, p_access_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.booking_core%rowtype;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;

  if not public.hv_has_platform_permission('support_view_booking_details') then
    raise exception 'Support booking-details permission required' using errcode='42501';
  end if;

  if p_booking_id is null or p_access_reason is null
     or char_length(btrim(p_access_reason)) < 8
     or char_length(btrim(p_access_reason)) > 500 then
    raise exception 'A support reason between 8 and 500 characters is required' using errcode='22023';
  end if;

  select * into v_booking
  from public.booking_core b
  where b.id = p_booking_id
  for share;

  if not found then
    raise exception 'Booking not found' using errcode='P0002';
  end if;

  insert into public.hv_booking_support_access_audit(booking_id, actor_user_id, access_reason)
  values (p_booking_id, v_actor, btrim(p_access_reason));

  select jsonb_build_object(
    'booking', to_jsonb(v_booking),
    'guest', case when v_booking.guest_user_id is null then null else (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.guest_user_id
    ) end,
    'host', (
      select jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',p.phone)
      from public.profiles p where p.id=v_booking.host_user_id
    ),
    'listing', (
      select jsonb_build_object('id',l.id,'title',l.title,'listing_currency',l.listing_currency,'publication_status',l.publication_status)
      from public.marketplace_listings l where l.id=v_booking.listing_id
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',bp.id,'provider',bp.provider,'amount',bp.amount,
        'currency_code',bp.currency_code,'status',bp.status,
        'succeeded_at',bp.succeeded_at,'created_at',bp.created_at
      ) order by bp.created_at desc)
      from public.booking_payments bp where bp.booking_id=v_booking.id
    ), '[]'::jsonb),
    'accessed_at', clock_timestamp()
  ) into v_result;

  return v_result;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_support_list_access_audit(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null or not (public.hv_has_platform_permission('support_view_booking_details') OR public.hv_has_platform_permission('bookings_view') OR public.hv_has_platform_permission('manage_bookings')) then
    raise exception 'Support booking-details permission required' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'accessed_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',a.id,'booking_id',a.booking_id,'actor_user_id',a.actor_user_id,
      'actor_name',p.full_name,'access_reason',a.access_reason,'accessed_at',a.accessed_at
    ) x
    from public.hv_booking_support_access_audit a
    left join public.profiles p on p.id=a.actor_user_id
    order by a.accessed_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_support_list_bookings(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_rows jsonb;
begin
  if v_actor is null or not (public.hv_has_platform_permission('manage_bookings') OR public.hv_has_platform_permission('bookings_view') OR public.hv_has_platform_permission('support_view_booking_details')) then
    raise exception 'Missing booking support permission' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(x order by (x->>'created_at') desc),'[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
      'id',b.id,'source',b.source,'listing_id',b.listing_id,
      'listing_title',l.title,'guest_user_id',b.guest_user_id,
      'host_user_id',b.host_user_id,'check_in',b.check_in,'check_out',b.check_out,
      'booking_status',b.booking_status,'payment_status',b.payment_status,
      'total_amount',b.total_amount,'booking_currency',b.booking_currency,
      'created_at',b.created_at
    ) x
    from public.booking_core b
    left join public.marketplace_listings l on l.id=b.listing_id
    order by b.created_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) q;
  return v_rows;
end;
$function$
;


-- Convert legacy platform-admin checks to explicit permissions for company and SaaS administration.
CREATE OR REPLACE FUNCTION public.platform_admin_finalize_company_conversion(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_conversion public.company_account_conversions%rowtype;
  v_recipient public.profiles%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_listing_count integer:=0;
  v_review_count integer:=0;
  v_booking_count integer:=0;
  v_booking_reassigned_count integer:=0;
  v_host_earnings_count integer:=0;
  v_host_payouts_count integer:=0;
  v_profile_count integer:=0;
  v_old_host jsonb:='{}'::jsonb;
  v_old_company_host jsonb:='{}'::jsonb;
  v_source_account_status text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,0));
  PERFORM 1 FROM public.companies WHERE id=p_company_id FOR UPDATE;

  IF v_actor IS NULL OR NOT (public.hv_has_platform_permission('company_conversions_manage') AND public.hv_has_platform_permission('users_edit')) THEN RAISE EXCEPTION 'Company conversion management permission required.' USING ERRCODE='42501'; END IF;

  SELECT * INTO v_conversion FROM public.company_account_conversions WHERE company_id=p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No company conversion request was found.'; END IF;
  IF v_conversion.status='completed' THEN
    RETURN jsonb_build_object('success',true,'already_completed',true,'conversion_id',v_conversion.id,
      'conversion_type',v_conversion.conversion_type,'status',v_conversion.status);
  END IF;
  IF v_conversion.status NOT IN ('awaiting_subscription','ready_to_finalize') THEN
    RAISE EXCEPTION 'This conversion is not ready to finalize.';
  END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=v_conversion.recipient_user_id AND is_active=true FOR UPDATE;
  IF NOT FOUND OR v_recipient.company_id IS DISTINCT FROM p_company_id THEN
    RAISE EXCEPTION 'The selected recipient is no longer an active member of this company.';
  END IF;

  IF v_conversion.conversion_type='individual_saas' THEN
    IF v_conversion.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=v_conversion.target_billing_account_id
        AND a.owner_user_id=v_conversion.recipient_user_id
        AND a.account_type='personal' AND a.status='active'
    ) THEN RAISE EXCEPTION 'The recipient Individual SaaS billing account is not active.'; END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.marketplace_host_accounts h
      WHERE h.user_id=v_conversion.recipient_user_id AND h.status='active'
    ) THEN RAISE EXCEPTION 'An approved individual Marketplace Host account is required.'; END IF;

    SELECT s.* INTO v_subscription
    FROM public.subscriptions s
    JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
    WHERE s.billing_account_id=v_conversion.target_billing_account_id
      AND s.status IN ('active','grace_period','complimentary')
      AND s.unit_count BETWEEN 1 AND 20
      AND (s.status='complimentary' OR (s.current_period_end IS NOT NULL AND s.current_period_end + interval '7 days'>now()))
    ORDER BY s.current_period_end DESC LIMIT 1 FOR UPDATE OF s;
    IF NOT FOUND THEN RAISE EXCEPTION 'The recipient must complete an active Individual SaaS subscription before final conversion.'; END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_conversion.target_billing_account_id
        AND m.user_id<>v_conversion.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalizing the conversion.';
    END IF;

    SELECT count(*)::integer INTO v_active_company_properties
    FROM public.properties p WHERE p.company_id=p_company_id AND lower(pg_catalog.btrim(p.status))='active';
    SELECT count(*)::integer INTO v_active_personal_properties
    FROM public.properties p WHERE p.billing_account_id=v_conversion.target_billing_account_id
      AND p.company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(p.status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 OR v_subscription.unit_count<v_required_units THEN
      RAISE EXCEPTION 'The Individual SaaS subscription capacity is below the total active property count (% active properties). Upgrade the plan or deactivate properties before finalizing.',v_required_units;
    END IF;

    PERFORM set_config('hostavation.company_conversion_transfer',v_conversion.id::text,true);
    UPDATE public.properties SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_amenities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_beds SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_details SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_inventory SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_locations SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_media SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    UPDATE public.property_utilities SET billing_account_id=v_conversion.target_billing_account_id
    WHERE company_id=p_company_id AND billing_account_id IS DISTINCT FROM v_conversion.target_billing_account_id;
    PERFORM set_config('hostavation.company_conversion_transfer','',true);
  END IF;

  SELECT to_jsonb(h) INTO v_old_host FROM public.marketplace_host_accounts h
  WHERE h.user_id=v_conversion.recipient_user_id;
  SELECT to_jsonb(ch) INTO v_old_company_host FROM public.marketplace_company_host_accounts ch
  WHERE ch.company_id=p_company_id;

  UPDATE public.marketplace_host_accounts
  SET host_type=CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      status='active',approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,v_actor),
      suspended_at=NULL,suspension_reason=NULL,updated_at=now()
  WHERE user_id=v_conversion.recipient_user_id;

  INSERT INTO public.marketplace_host_admin_audit_logs(
    host_user_id,action,reason,old_values,new_values,performed_by
  ) VALUES (
    v_conversion.recipient_user_id,'company_conversion_finalized',
    'Company account converted to '||v_conversion.conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',CASE WHEN v_conversion.conversion_type='individual_saas' THEN 'saas_linked' ELSE 'standalone' END,
      'status','active','source_company_id',p_company_id,'conversion_id',v_conversion.id),
    v_actor
  );

  UPDATE public.marketplace_company_host_accounts
  SET status='suspended',suspended_at=now(),
      suspension_reason='Company converted to an individual host account',updated_at=now()
  WHERE company_id=p_company_id AND status<>'suspended';

  UPDATE public.marketplace_listings
  SET host_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE company_id=p_company_id AND host_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_listing_count=ROW_COUNT;

  UPDATE public.marketplace_reviews r
  SET reviewee_user_id=v_conversion.recipient_user_id,updated_at=now()
  WHERE r.reviewer_role='guest'
    AND r.listing_id IN (SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id)
    AND r.reviewee_user_id IS DISTINCT FROM v_conversion.recipient_user_id;
  GET DIAGNOSTICS v_review_count=ROW_COUNT;

  SELECT count(*)::integer INTO v_booking_count
  FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
  WHERE l.company_id=p_company_id;
  SELECT count(*)::integer INTO v_host_earnings_count
  FROM public.host_earnings e
  WHERE e.booking_id IN (
    SELECT b.id FROM public.booking_core b JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );
  SELECT count(*)::integer INTO v_host_payouts_count
  FROM public.host_payouts p
  WHERE p.host_user_id IN (
    SELECT DISTINCT b.host_user_id
    FROM public.booking_core b
    JOIN public.marketplace_listings l ON l.id=b.listing_id
    WHERE l.company_id=p_company_id
  );

  -- Reassign unsettled marketplace bookings to the new host. Earnings-backed bookings
  -- retain their original host attribution so completed financial history is unchanged.
  UPDATE public.booking_core b
  SET host_user_id=v_conversion.recipient_user_id
  WHERE b.listing_id IN (
    SELECT l.id FROM public.marketplace_listings l WHERE l.company_id=p_company_id
  )
    AND b.host_user_id IS DISTINCT FROM v_conversion.recipient_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.host_earnings e WHERE e.booking_id=b.id
    );
  GET DIAGNOSTICS v_booking_reassigned_count=ROW_COUNT;

  IF v_conversion.conversion_type='individual_saas' THEN
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND id<>v_conversion.recipient_user_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.profiles
    SET role='owner',company_saas_access=false,is_super_admin=false
    WHERE id=v_conversion.recipient_user_id AND company_id=p_company_id;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id AND user_id<>v_conversion.recipient_user_id;
  ELSE
    UPDATE public.profiles
    SET company_saas_access=false
    WHERE company_id=p_company_id
      AND coalesce(is_platform_admin,false)=false;

    UPDATE public.company_user_permissions SET is_allowed=false,updated_at=now()
    WHERE company_id=p_company_id;
  END IF;

  SELECT count(*)::integer INTO v_profile_count
  FROM public.profiles
  WHERE company_id=p_company_id AND company_saas_access=true
    AND coalesce(is_platform_admin,false)=false;

  IF v_conversion.source_billing_account_id IS NOT NULL THEN
    SELECT status INTO v_source_account_status FROM public.billing_accounts
    WHERE id=v_conversion.source_billing_account_id FOR UPDATE;
    DELETE FROM public.billing_account_members WHERE billing_account_id=v_conversion.source_billing_account_id;
    UPDATE public.billing_accounts SET status='closed',updated_at=now()
    WHERE id=v_conversion.source_billing_account_id AND status<>'closed';
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,old_values,new_values
    ) VALUES (
      v_conversion.source_billing_account_id,v_actor,'platform_admin',
      'company_account_closed_by_conversion','billing_account',v_conversion.source_billing_account_id,
      'Company SaaS billing access closed after conversion.',
      jsonb_build_object('status',v_source_account_status),
      jsonb_build_object('status','closed','conversion_id',v_conversion.id)
    );
  END IF;

  UPDATE public.company_account_conversions
  SET status='completed',finalized_by=v_actor,completed_at=now(),updated_at=now(),
      snapshot=coalesce(snapshot,'{}'::jsonb)||jsonb_build_object(
        'active_company_properties',v_active_company_properties,
        'active_personal_properties',v_active_personal_properties,
        'required_unit_count',v_required_units,
        'marketplace_listings_transferred',v_listing_count,
        'guest_reviews_reassigned',v_review_count,
        'marketplace_bookings_visible_to_recipient',v_booking_count,
        'marketplace_bookings_transferred',v_booking_reassigned_count,
        'host_earnings_preserved',v_host_earnings_count,
        'host_payouts_preserved',v_host_payouts_count,
        'profiles_remaining_in_company',v_profile_count,
        'unsettled_bookings_transferred',v_booking_reassigned_count,
        'settled_booking_host_user_id_preserved',true,
        'company_host_account_suspended',true
      )
  WHERE id=v_conversion.id;

  INSERT INTO public.company_account_conversion_events(
    conversion_id,company_id,event_type,details,performed_by
  ) VALUES (
    v_conversion.id,p_company_id,'conversion_completed',
    jsonb_build_object('conversion_type',v_conversion.conversion_type,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count,
      'settled_booking_host_user_id_preserved',true,
      'host_earnings_and_payouts_not_reassigned',true),
    v_actor
  );

  INSERT INTO public.platform_company_audit_logs(company_id,action,old_values,new_values,performed_by)
  VALUES (
    p_company_id,'company_converted_to_individual_host',
    jsonb_build_object('conversion_status',v_conversion.status,
      'recipient_user_id',v_conversion.recipient_user_id,
      'source_billing_account_id',v_conversion.source_billing_account_id,
      'company_host',coalesce(v_old_company_host,'{}'::jsonb)),
    jsonb_build_object('conversion_id',v_conversion.id,'conversion_type',v_conversion.conversion_type,
      'conversion_status','completed','recipient_user_id',v_conversion.recipient_user_id,
      'target_billing_account_id',v_conversion.target_billing_account_id,
      'marketplace_listings_transferred',v_listing_count,
      'guest_reviews_reassigned',v_review_count,
      'marketplace_bookings_visible_to_recipient',v_booking_count,
      'marketplace_bookings_transferred',v_booking_reassigned_count),
    v_actor
  );

  IF v_conversion.target_billing_account_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(
      billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values
    ) VALUES (
      v_conversion.target_billing_account_id,v_actor,'platform_admin',
      'personal_account_received_company_properties','company_conversion',v_conversion.id,
      'Individual SaaS conversion completed.',
      jsonb_build_object('company_id',p_company_id,'property_count',v_active_company_properties)
    );
  END IF;

  RETURN jsonb_build_object('success',true,'conversion_id',v_conversion.id,
    'conversion_type',v_conversion.conversion_type,'status','completed',
    'marketplace_listings_transferred',v_listing_count,'guest_reviews_reassigned',v_review_count,
    'marketplace_bookings_visible_to_recipient',v_booking_count,
    'host_earnings_preserved',v_host_earnings_count,'host_payouts_preserved',v_host_payouts_count);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_prepare_company_conversion(p_company_id uuid, p_recipient_user_id uuid, p_conversion_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_company public.companies%rowtype;
  v_recipient public.profiles%rowtype;
  v_existing public.company_account_conversions%rowtype;
  v_source_id uuid;
  v_source_count integer:=0;
  v_source_subscriptions integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_open_purchase_requests integer:=0;
  v_open_maintenance_requests integer:=0;
  v_wallet_balance numeric(14,2):=0;
  v_active_company_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_required_units integer:=1;
  v_personal_account public.billing_accounts%rowtype;
  v_personal_count integer:=0;
  v_personal_created boolean:=false;
  v_active_sub_count integer:=0;
  v_subscription public.subscriptions%rowtype;
  v_conversion_id uuid;
  v_status text;
  v_host public.marketplace_host_accounts%rowtype;
  v_old_host jsonb:='{}'::jsonb;
  v_host_type text;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR NOT (public.hv_has_platform_permission('company_conversions_manage') AND public.hv_has_platform_permission('users_edit')) THEN RAISE EXCEPTION 'Company conversion management permission required.' USING ERRCODE='42501'; END IF;
  IF p_conversion_type NOT IN ('individual_saas','marketplace_host') THEN RAISE EXCEPTION 'Unsupported conversion type.'; END IF;

  SELECT * INTO v_company FROM public.companies WHERE id=p_company_id FOR UPDATE;
  IF NOT FOUND OR v_company.is_active IS DISTINCT FROM true THEN RAISE EXCEPTION 'An active company is required for conversion.'; END IF;

  SELECT * INTO v_recipient FROM public.profiles
  WHERE id=p_recipient_user_id AND company_id=p_company_id AND is_active=true
  FOR UPDATE;
  IF NOT FOUND OR coalesce(v_recipient.is_platform_admin,false) THEN
    RAISE EXCEPTION 'Select an active regular company member as the new individual host.';
  END IF;

  SELECT * INTO v_existing FROM public.company_account_conversions
  WHERE company_id=p_company_id AND status<>'cancelled' FOR UPDATE;
  IF FOUND THEN
    IF v_existing.recipient_user_id=p_recipient_user_id
       AND v_existing.conversion_type=p_conversion_type
       AND v_existing.status IN ('awaiting_subscription','ready_to_finalize') THEN
      RETURN jsonb_build_object('success',true,'already_prepared',true,
        'conversion_id',v_existing.id,'conversion_type',v_existing.conversion_type,
        'status',v_existing.status,'target_billing_account_id',v_existing.target_billing_account_id,
        'required_unit_count',coalesce((v_existing.snapshot->>'required_unit_count')::integer,1));
    END IF;
    RAISE EXCEPTION 'This company already has a pending or completed conversion.';
  END IF;

  SELECT count(*)::integer INTO v_source_count FROM public.billing_accounts
  WHERE company_id=p_company_id AND account_type='company' AND status<>'closed';
  IF v_source_count>1 THEN RAISE EXCEPTION 'More than one open company billing account exists. Resolve billing account duplication before conversion.'; END IF;

  IF v_source_count=1 THEN
    SELECT id INTO v_source_id FROM public.billing_accounts
    WHERE company_id=p_company_id AND account_type='company' AND status<>'closed'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    SELECT count(*)::integer INTO v_source_subscriptions FROM public.subscriptions
    WHERE billing_account_id=v_source_id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_source_subscriptions>0 THEN RAISE EXCEPTION 'Resolve or cancel the company subscription before conversion. Existing subscription history will be preserved.'; END IF;

    SELECT count(*)::integer INTO v_open_invoices FROM public.invoices
    WHERE billing_account_id=v_source_id AND status IN ('draft','issued','overdue');
    SELECT count(*)::integer INTO v_pending_payments FROM public.payments
    WHERE billing_account_id=v_source_id AND status IN ('pending','processing');
    SELECT count(*)::integer INTO v_pending_transfers FROM public.bank_transfer_submissions
    WHERE billing_account_id=v_source_id AND status='submitted';
    SELECT coalesce(sum(balance),0) INTO v_wallet_balance FROM public.wallets
    WHERE billing_account_id=v_source_id;
    IF v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
      RAISE EXCEPTION 'Resolve outstanding company billing items before conversion (invoices %, payments %, bank transfers %, wallet balance %).',
        v_open_invoices,v_pending_payments,v_pending_transfers,v_wallet_balance;
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_open_purchase_requests FROM public.maintenance_purchase_requests
  WHERE company_id=p_company_id AND status IN ('draft','pending_approval','approved','partially_received');
  SELECT count(*)::integer INTO v_open_maintenance_requests FROM public.maintenance_requests
  WHERE company_id=p_company_id
    AND lower(pg_catalog.btrim(status)) NOT IN ('closed','cancelled','completed');
  IF v_open_purchase_requests>0 OR v_open_maintenance_requests>0 THEN
    RAISE EXCEPTION 'Complete or cancel all open maintenance requests and maintenance purchase requests before conversion (maintenance %, purchasing %).',
      v_open_maintenance_requests,v_open_purchase_requests;
  END IF;

  IF p_conversion_type='individual_saas' THEN
    SELECT count(*)::integer INTO v_active_company_properties FROM public.properties
    WHERE company_id=p_company_id AND lower(pg_catalog.btrim(status))='active';

    SELECT count(*)::integer INTO v_personal_count FROM public.billing_accounts
    WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed';
    IF v_personal_count>1 THEN RAISE EXCEPTION 'The selected user has multiple personal billing accounts. Resolve them before conversion.'; END IF;

    IF v_personal_count=1 THEN
      SELECT * INTO v_personal_account FROM public.billing_accounts
      WHERE owner_user_id=p_recipient_user_id AND account_type='personal' AND status<>'closed'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
      IF v_personal_account.status<>'active' THEN RAISE EXCEPTION 'The selected user already has a non-active personal billing account. Resolve it before conversion.'; END IF;
      IF EXISTS (SELECT 1 FROM public.company_account_conversions c
        WHERE c.target_billing_account_id=v_personal_account.id AND c.status<>'cancelled') THEN
        RAISE EXCEPTION 'The selected personal billing account is already linked to another company conversion.';
      END IF;
    ELSE
      INSERT INTO public.billing_accounts(account_name,account_type,owner_user_id,company_id,status)
      VALUES(left(coalesce(nullif(btrim(v_recipient.full_name),''),'Individual Host')||' · Individual SaaS',200),
        'personal',p_recipient_user_id,NULL,'active')
      RETURNING * INTO v_personal_account;
      v_personal_created:=true;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=v_personal_account.id
        AND m.user_id<>p_recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The selected personal billing account has other members. Remove them before converting the company.';
    END IF;

    INSERT INTO public.billing_account_members(billing_account_id,user_id,member_role,added_by)
    VALUES(v_personal_account.id,p_recipient_user_id,'owner',v_actor)
    ON CONFLICT (billing_account_id,user_id) DO UPDATE SET member_role='owner';

    INSERT INTO public.wallets(billing_account_id,currency,balance)
    VALUES(v_personal_account.id,'EGP',0) ON CONFLICT DO NOTHING;

    SELECT count(*)::integer INTO v_active_personal_properties FROM public.properties
    WHERE billing_account_id=v_personal_account.id AND company_id IS DISTINCT FROM p_company_id
      AND lower(pg_catalog.btrim(status))='active';
    v_required_units:=greatest(1,v_active_company_properties+v_active_personal_properties);
    IF v_required_units>20 THEN
      RAISE EXCEPTION 'Individual SaaS plans support up to 20 active properties. This company has % active properties and the selected user already has % active personal properties. Reduce the active count before conversion.',
        v_active_company_properties,v_active_personal_properties;
    END IF;

    SELECT count(*)::integer INTO v_active_sub_count FROM public.subscriptions
    WHERE billing_account_id=v_personal_account.id
      AND status IN ('trialing','active','past_due','grace_period','scheduled','suspended');
    IF v_active_sub_count>1 THEN RAISE EXCEPTION 'The selected personal account has multiple current or pending subscriptions. Resolve them before conversion.'; END IF;
    IF v_active_sub_count=1 THEN
      SELECT s.* INTO v_subscription FROM public.subscriptions s
      WHERE s.billing_account_id=v_personal_account.id
        AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
      IF v_subscription.status IN ('active','grace_period')
         AND v_subscription.current_period_end + interval '7 days'>now()
         AND v_subscription.unit_count>=v_required_units THEN
        v_status:='ready_to_finalize';
      ELSIF v_subscription.status IN ('active','grace_period') THEN
        RAISE EXCEPTION 'The selected user already has an Individual SaaS subscription, but its capacity is below the combined active property count. Upgrade or resolve that subscription first.';
      ELSE
        RAISE EXCEPTION 'The selected personal account has a pending, suspended, or past-due subscription. Resolve it before conversion.';
      END IF;
    ELSE
      v_status:='awaiting_subscription';
    END IF;
    v_host_type:='saas_linked';
  ELSE
    v_status:='ready_to_finalize';
    v_host_type:='standalone';
  END IF;

  SELECT * INTO v_host FROM public.marketplace_host_accounts WHERE user_id=p_recipient_user_id FOR UPDATE;
  v_old_host:=CASE WHEN FOUND THEN to_jsonb(v_host) ELSE '{}'::jsonb END;
  IF FOUND THEN
    UPDATE public.marketplace_host_accounts
    SET host_type=v_host_type,status='active',approved_at=coalesce(approved_at,now()),
      approved_by=coalesce(approved_by,v_actor),suspended_at=NULL,suspension_reason=NULL,updated_at=now()
    WHERE user_id=p_recipient_user_id;
  ELSE
    INSERT INTO public.marketplace_host_accounts(user_id,host_type,status,approved_at,approved_by)
    VALUES(p_recipient_user_id,v_host_type,'active',now(),v_actor);
  END IF;

  INSERT INTO public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by)
  VALUES(p_recipient_user_id,'company_conversion_prepared',
    'Platform Admin prepared company conversion to '||p_conversion_type,
    coalesce(v_old_host,'{}'::jsonb),
    jsonb_build_object('host_type',v_host_type,'status','active','company_id',p_company_id),v_actor);

  INSERT INTO public.company_account_conversions(
    company_id,recipient_user_id,conversion_type,status,source_billing_account_id,target_billing_account_id,
    target_billing_account_created,requested_by,snapshot
  ) VALUES(
    p_company_id,p_recipient_user_id,p_conversion_type,v_status,v_source_id,
    CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
    v_personal_created,v_actor,
    jsonb_build_object('active_company_properties',v_active_company_properties,
      'active_personal_properties',v_active_personal_properties,'required_unit_count',v_required_units,
      'company_open_purchase_requests',v_open_purchase_requests,'source_open_invoices',v_open_invoices,
      'source_pending_payments',v_pending_payments,'source_pending_bank_transfers',v_pending_transfers,
      'source_wallet_balance',v_wallet_balance)
  ) RETURNING id INTO v_conversion_id;

  INSERT INTO public.company_account_conversion_events(conversion_id,company_id,event_type,details,performed_by)
  VALUES(v_conversion_id,p_company_id,'conversion_prepared',
    jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id,
      'status',v_status,'source_billing_account_id',v_source_id,
      'target_billing_account_id',CASE WHEN p_conversion_type='individual_saas' THEN v_personal_account.id ELSE NULL END,
      'target_billing_account_created',v_personal_created,'required_unit_count',v_required_units),v_actor);

  IF v_source_id IS NOT NULL THEN
    INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values)
    VALUES(v_source_id,v_actor,'platform_admin','company_conversion_prepared','company_conversion',v_conversion_id,
      'Company conversion prepared; source billing account remains active until finalization.',
      jsonb_build_object('conversion_type',p_conversion_type,'recipient_user_id',p_recipient_user_id));
  END IF;

  IF v_status='ready_to_finalize' THEN
    v_result:=public.platform_admin_finalize_company_conversion(p_company_id);
    RETURN v_result||jsonb_build_object('prepared',true,'required_unit_count',v_required_units);
  END IF;

  RETURN jsonb_build_object('success',true,'prepared',true,'conversion_id',v_conversion_id,
    'conversion_type',p_conversion_type,'status',v_status,'recipient_user_id',p_recipient_user_id,
    'target_billing_account_id',v_personal_account.id,'target_billing_account_created',v_personal_created,
    'required_unit_count',v_required_units,
    'next_step','The recipient must complete the Individual SaaS subscription checkout. Platform Admin can finalize after XPay confirms payment.');
END;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_update_company(p_company_id uuid, p_name text, p_email text, p_phone text, p_address text, p_is_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_old public.companies%rowtype;
  v_new public.companies%rowtype;
  v_action text;
  v_profile_changed boolean;
  v_status_changed boolean;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '28000';
  end if;
  if p_company_id is null then
    raise exception 'Company ID is required.' using errcode = '22023';
  end if;

  select * into v_old
  from public.companies
  where id = p_company_id
  for update;

  if not found then
    raise exception 'Company not found.' using errcode = 'P0002';
  end if;

  if nullif(btrim(coalesce(p_name,'')), '') is null then
    raise exception 'Company name is required.' using errcode = '22023';
  end if;
  if length(btrim(p_name)) > 160 or length(coalesce(p_email,'')) > 254
     or length(coalesce(p_phone,'')) > 40 or length(coalesce(p_address,'')) > 500 then
    raise exception 'One or more company fields exceed the allowed length.' using errcode = '22023';
  end if;
  if p_email is not null and btrim(p_email) <> ''
     and p_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid company email address is required.' using errcode = '22023';
  end if;

  v_profile_changed :=
    btrim(p_name) IS DISTINCT FROM v_old.name
    OR nullif(btrim(coalesce(p_email,'')), '') IS DISTINCT FROM v_old.email
    OR nullif(btrim(coalesce(p_phone,'')), '') IS DISTINCT FROM v_old.phone
    OR nullif(btrim(coalesce(p_address,'')), '') IS DISTINCT FROM v_old.address;
  v_status_changed := p_is_active IS NOT NULL AND p_is_active IS DISTINCT FROM v_old.is_active;

  if v_profile_changed and not public.hv_has_platform_permission('companies_edit') then
    raise exception 'Company edit permission required.' using errcode='42501';
  end if;
  if v_status_changed and not public.hv_has_platform_permission('companies_suspend') then
    raise exception 'Company suspension permission required.' using errcode='42501';
  end if;
  if not v_profile_changed and not v_status_changed then
    return jsonb_build_object('success',true,'company_id',p_company_id,'changed',false);
  end if;

  update public.companies
  set name = btrim(p_name),
      email = nullif(btrim(coalesce(p_email,'')), ''),
      phone = nullif(btrim(coalesce(p_phone,'')), ''),
      address = nullif(btrim(coalesce(p_address,'')), ''),
      is_active = coalesce(p_is_active, v_old.is_active),
      updated_at = now()
  where id = p_company_id
  returning * into v_new;

  v_action := case
    when v_old.is_active is distinct from v_new.is_active then
      case when v_new.is_active then 'company_reactivated' else 'company_deactivated' end
    else 'company_profile_updated'
  end;

  insert into public.platform_company_audit_logs
    (company_id, action, old_values, new_values, performed_by)
  values (
    p_company_id,
    v_action,
    jsonb_build_object('name',v_old.name,'email',v_old.email,'phone',v_old.phone,'address',v_old.address,'is_active',v_old.is_active),
    jsonb_build_object('name',v_new.name,'email',v_new.email,'phone',v_new.phone,'address',v_new.address,'is_active',v_new.is_active),
    v_actor
  );

  return jsonb_build_object('success',true,'company_id',p_company_id,'action',v_action);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_update_employee_role(p_target_user_id uuid, p_new_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor_id uuid;
    v_target_company_id uuid;
    v_old_role text;
BEGIN
    v_actor_id := auth.uid();

    -- Require an authenticated user
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- Only active Platform Admins may execute this function
    IF NOT public.hv_has_platform_permission('company_users_manage') THEN
        RAISE EXCEPTION 'Company user role management permission required' USING ERRCODE='42501';
    END IF;

    -- Only allow these two roles
    IF p_new_role NOT IN ('admin', 'employee') THEN
        RAISE EXCEPTION 'Invalid role. Only admin and employee are allowed';
    END IF;

    -- Prevent self-modification
    IF p_target_user_id = v_actor_id THEN
        RAISE EXCEPTION 'You cannot change your own role';
    END IF;

    -- Lock and validate the target profile
    SELECT
        p.company_id,
        p.role
    INTO
        v_target_company_id,
        v_old_role
    FROM public.profiles p
    WHERE p.id = p_target_user_id
      AND p.company_id IS NOT NULL
      AND p.role IN ('admin', 'employee')
      AND p.is_super_admin = false
      AND p.is_platform_admin = false
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target user not found or not eligible for role modification';
    END IF;

    -- Do not create unnecessary audit entries
    IF v_old_role = p_new_role THEN
        RETURN jsonb_build_object(
            'success', true,
            'changed', false,
            'message', 'User already has this role'
        );
    END IF;

    -- Update only the role field
    UPDATE public.profiles
    SET role = p_new_role
    WHERE id = p_target_user_id;

    -- Record the change
    INSERT INTO public.platform_role_audit_logs (
        company_id,
        target_user_id,
        changed_by,
        old_role,
        new_role
    )
    VALUES (
        v_target_company_id,
        p_target_user_id,
        v_actor_id,
        v_old_role,
        p_new_role
    );

    RETURN jsonb_build_object(
        'success', true,
        'changed', true,
        'company_id', v_target_company_id,
        'user_id', p_target_user_id,
        'old_role', v_old_role,
        'new_role', p_new_role
    );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.sf_billing_admin_grant_complimentary(p_billing_account_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();v_plan public.subscription_plans%rowtype;v_units integer;v_sub uuid;
BEGIN
IF v_actor IS NULL OR NOT public.hv_has_platform_permission('saas_manage_subscriptions') THEN RAISE EXCEPTION 'SaaS subscription management permission required' USING ERRCODE='42501';END IF;
IF p_reason IS NULL OR length(btrim(p_reason))<3 THEN RAISE EXCEPTION 'A reason is required';END IF;
PERFORM 1 FROM public.billing_accounts WHERE id=p_billing_account_id AND account_type='personal' AND status='active' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Active personal billing account not found';END IF;
SELECT count(*)::int INTO v_units FROM public.properties WHERE billing_account_id=p_billing_account_id AND lower(btrim(status))='active';v_units:=greatest(1,v_units);
IF v_units>20 THEN RAISE EXCEPTION 'Capacity exceeds 20';END IF;
SELECT * INTO v_plan FROM public.subscription_plans WHERE account_type='personal' AND is_active AND plan_code=CASE WHEN v_units=1 THEN 'personal_1' WHEN v_units<=3 THEN 'personal_2_3' WHEN v_units<=5 THEN 'personal_4_5' WHEN v_units<=10 THEN 'personal_6_10' ELSE 'personal_11_20' END;
IF NOT FOUND THEN RAISE EXCEPTION 'Matching active plan not found';END IF;
IF EXISTS(SELECT 1 FROM public.subscriptions WHERE billing_account_id=p_billing_account_id AND status IN('trialing','active','past_due','grace_period','scheduled','suspended')) THEN RAISE EXCEPTION 'Resolve current subscription first';END IF;
INSERT INTO public.subscriptions(billing_account_id,plan_id,status,unit_count,billing_cycle,custom_cycle_days,starts_at,current_period_start,current_period_end,auto_renew,currency,unit_price_snapshot,fixed_price_snapshot,discount_percent_snapshot,subtotal_snapshot,vat_rate_snapshot,total_snapshot,created_by)
VALUES(p_billing_account_id,v_plan.id,'complimentary',v_units,'custom',3650,now(),now(),NULL,false,'EGP',NULL,0,0,0,0,0,v_actor) RETURNING id INTO v_sub;
INSERT INTO public.billing_complimentary_controls(billing_account_id,granted_by,grant_reason) VALUES(p_billing_account_id,v_actor,btrim(p_reason)) ON CONFLICT(billing_account_id) DO UPDATE SET granted_at=now(),granted_by=v_actor,grant_reason=btrim(p_reason),released_at=NULL,released_by=NULL,release_reason=NULL,updated_at=now();
INSERT INTO public.subscription_audit_logs(billing_account_id,subscription_id,action,reason,new_values,performed_by) VALUES(p_billing_account_id,v_sub,'complimentary_granted',btrim(p_reason),jsonb_build_object('status','complimentary','unit_count',v_units,'expires_at',NULL,'plan_code',v_plan.plan_code),v_actor);
INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,reason,new_values) VALUES(p_billing_account_id,v_actor,'platform_admin','complimentary_granted','subscription',v_sub,btrim(p_reason),jsonb_build_object('unit_count',v_units,'plan_code',v_plan.plan_code,'expires_at',NULL));
RETURN jsonb_build_object('success',true,'subscription_id',v_sub,'status','complimentary','unit_count',v_units,'expires_at',NULL);
END;$function$
;

CREATE OR REPLACE FUNCTION public.sf_billing_admin_release_paid_checkout(p_billing_account_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();
BEGIN
IF v_actor IS NULL OR NOT public.hv_has_platform_permission('saas_manage_subscriptions') THEN RAISE EXCEPTION 'SaaS subscription management permission required' USING ERRCODE='42501';END IF;
IF p_reason IS NULL OR length(btrim(p_reason))<3 THEN RAISE EXCEPTION 'A reason is required';END IF;
UPDATE public.billing_complimentary_controls SET released_at=now(),released_by=v_actor,release_reason=btrim(p_reason),updated_at=now() WHERE billing_account_id=p_billing_account_id;
IF NOT FOUND THEN RAISE EXCEPTION 'Complimentary entitlement not found';END IF;
INSERT INTO public.billing_audit_logs(billing_account_id,actor_user_id,actor_role,action,entity_type,reason,new_values) VALUES(p_billing_account_id,v_actor,'platform_admin','complimentary_paid_checkout_released','billing_account',btrim(p_reason),jsonb_build_object('released_at',now()));
RETURN jsonb_build_object('success',true,'released_at',now());
END;$function$
;

CREATE OR REPLACE FUNCTION public.sf_get_employee_permissions(p_employee_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid:=auth.uid();
  v_actor_company uuid;
  v_actor_role text;
  v_is_super_admin boolean;
  v_employee_company uuid;
  v_employee_role text;
  v_employee_super boolean;
  v_employee_platform boolean;
  v_result jsonb;
BEGIN
  IF NOT public.hv_has_platform_permission('company_users_manage') AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=p_employee_id AND p.company_id=public.current_user_company_id() AND p.company_saas_access=true) THEN RAISE EXCEPTION 'Employee is outside the active company SaaS scope.' USING ERRCODE='42501'; END IF;
  if v_uid is null then raise exception 'Authentication required'; end if;

  select company_id, role, coalesce(is_super_admin,false)
    into v_actor_company, v_actor_role, v_is_super_admin
  from public.profiles
  where id=v_uid and is_active=true;

  if not found or not (v_is_super_admin or v_actor_role in ('owner','admin')) then
    raise exception 'Not authorized to view employee permissions';
  end if;

  select company_id, role, coalesce(is_super_admin,false), coalesce(is_platform_admin,false)
    into v_employee_company, v_employee_role, v_employee_super, v_employee_platform
  from public.profiles
  where id=p_employee_id and is_active=true;

  if not found or v_employee_role<>'employee' or v_employee_super or v_employee_platform then
    raise exception 'Target must be an active standard employee';
  end if;

  if not v_is_super_admin and v_employee_company is distinct from v_actor_company then
    raise exception 'Employee is outside your company';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'module_key',pc.module_key,
      'action_key',pc.action_key,
      'display_name',pc.display_name,
      'description',pc.description,
      'is_allowed',coalesce(cup.is_allowed,false)
    ) order by pc.sort_order,pc.module_key,pc.action_key
  )
  into v_result
  from public.permission_catalog pc
  left join public.company_user_permissions cup
    on cup.permission_id=pc.id
   and cup.company_id=v_employee_company
   and cup.user_id=p_employee_id
  where pc.is_active=true;

  return coalesce(v_result,'[]'::jsonb);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sf_revert_reservation_checkin(p_reservation_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_uid uuid := auth.uid();
 v_reservation public.reservations%ROWTYPE;
 v_reason text := NULLIF(BTRIM(p_reason), '');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.id=p_reservation_id AND public.sf_company_saas_access_enabled(r.company_id,auth.uid())) THEN RAISE EXCEPTION 'Company SaaS access is disabled for this reservation.' USING ERRCODE='42501'; END IF;
 IF v_uid IS NULL THEN
  RAISE EXCEPTION 'Authentication required.';
 END IF;

 IF v_reason IS NULL OR char_length(v_reason) < 8 OR char_length(v_reason) > 1000 THEN
  RAISE EXCEPTION 'Provide a reversal reason between 8 and 1000 characters.';
 END IF;

 IF NOT EXISTS (
  SELECT 1
  FROM public.profiles p
  WHERE p.id = v_uid
    AND p.is_active = true
    AND (
      p.company_id = (SELECT r.company_id FROM public.reservations r WHERE r.id = p_reservation_id)
      AND (p.role IN ('owner','admin','super_admin') OR p.is_super_admin = true)
    )
 ) THEN
  RAISE EXCEPTION 'Active company owner, admin, or super admin required for this reservation.';
 END IF;

 SELECT *
 INTO v_reservation
 FROM public.reservations r
 WHERE r.id = p_reservation_id
 FOR UPDATE;

 IF NOT FOUND THEN
  RAISE EXCEPTION 'Reservation not found.';
 END IF;

 IF v_reservation.reservation_status IS DISTINCT FROM 'Checked In' THEN
  RAISE EXCEPTION 'Only a Checked In reservation can be reverted. Current status: %',
   v_reservation.reservation_status;
 END IF;

 PERFORM pg_catalog.set_config('hostavation.reservation_mutation','checkin_reversal',true);
 PERFORM pg_catalog.set_config('hostavation.checkin_reversal_reason',v_reason,true);

 UPDATE public.reservations
 SET reservation_status = 'Confirmed'
 WHERE id = p_reservation_id
   AND reservation_status = 'Checked In';

 IF NOT FOUND THEN
  RAISE EXCEPTION 'Reservation status was not updated.';
 END IF;

 RETURN jsonb_build_object(
  'success', true,
  'reservation_id', p_reservation_id,
  'old_status', 'Checked In',
  'new_status', 'Confirmed',
  'actor_user_id', v_uid,
  'reason', v_reason
 );
END;
$function$
;


-- Remove legacy platform-admin bypasses from company conversion, check-in reversal and occupancy operations.
CREATE OR REPLACE FUNCTION public.sf_guard_company_account_conversion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_active_tasks integer:=0;
  v_open_maintenance_requests integer:=0;
  v_open_purchase_requests integer:=0;
  v_active_properties integer:=0;
  v_active_personal_properties integer:=0;
  v_unit_count integer:=0;
  v_open_invoices integer:=0;
  v_pending_payments integer:=0;
  v_pending_transfers integer:=0;
  v_wallet_balance numeric(14,2):=0;
BEGIN
  IF TG_OP='INSERT' AND NEW.conversion_type='individual_saas' THEN
    IF NEW.target_billing_account_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.billing_accounts a
      WHERE a.id=NEW.target_billing_account_id
        AND a.owner_user_id=NEW.recipient_user_id
        AND a.account_type='personal'
        AND a.company_id IS NULL
        AND a.status='active'
    ) THEN
      RAISE EXCEPTION 'The recipient must have an active personal billing account before Individual SaaS conversion.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.billing_account_members m
      WHERE m.billing_account_id=NEW.target_billing_account_id
        AND m.user_id<>NEW.recipient_user_id
    ) THEN
      RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before conversion.';
    END IF;
  END IF;

  IF TG_OP='INSERT' THEN
    SELECT count(*)::integer INTO v_active_tasks
    FROM public.tasks t
    WHERE t.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(t.status)) NOT IN ('completed','cancelled');
    SELECT count(*)::integer INTO v_open_maintenance_requests
    FROM public.maintenance_requests m
    WHERE m.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(m.status)) NOT IN ('closed','cancelled','completed');
    SELECT count(*)::integer INTO v_open_purchase_requests
    FROM public.maintenance_purchase_requests r
    WHERE r.company_id=NEW.company_id
      AND r.status IN ('draft','pending_approval','approved','partially_received');
    IF v_active_tasks>0 OR v_open_maintenance_requests>0 OR v_open_purchase_requests>0 THEN
      RAISE EXCEPTION 'Resolve all open company tasks, maintenance requests, and maintenance purchase requests before conversion (tasks %, maintenance %, purchasing %).',
        v_active_tasks,v_open_maintenance_requests,v_open_purchase_requests;
    END IF;
  END IF;

  IF TG_OP='UPDATE' AND NEW.status='completed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF auth.uid() IS NULL OR NOT public.hv_has_platform_permission('company_conversions_manage') THEN
      RAISE EXCEPTION 'Company conversion management permission is required to finalize a company conversion.'
        USING ERRCODE='42501';
    END IF;

    IF NEW.source_billing_account_id IS NOT NULL THEN
      SELECT count(*)::integer INTO v_open_invoices
      FROM public.invoices
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status IN ('draft','issued','overdue');

      SELECT count(*)::integer INTO v_pending_payments
      FROM public.payments
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status IN ('pending','processing');

      SELECT count(*)::integer INTO v_pending_transfers
      FROM public.bank_transfer_submissions
      WHERE billing_account_id=NEW.source_billing_account_id
        AND status='submitted';

      SELECT coalesce(sum(w.balance),0) INTO v_wallet_balance
      FROM public.wallets w
      WHERE w.billing_account_id=NEW.source_billing_account_id;

      IF EXISTS (
        SELECT 1 FROM public.subscriptions s
        WHERE s.billing_account_id=NEW.source_billing_account_id
          AND s.status IN ('trialing','active','past_due','grace_period','scheduled','suspended')
      ) OR v_open_invoices>0 OR v_pending_payments>0 OR v_pending_transfers>0 OR v_wallet_balance<>0 THEN
        RAISE EXCEPTION 'Company billing changed after preparation. Resolve subscriptions, open invoices, pending payments, bank transfers, and wallet balance before finalization.';
      END IF;
    END IF;

    SELECT count(*)::integer INTO v_active_tasks
    FROM public.tasks t
    WHERE t.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(t.status)) NOT IN ('completed','cancelled');
    SELECT count(*)::integer INTO v_open_maintenance_requests
    FROM public.maintenance_requests m
    WHERE m.company_id=NEW.company_id
      AND lower(pg_catalog.btrim(m.status)) NOT IN ('closed','cancelled','completed');
    SELECT count(*)::integer INTO v_open_purchase_requests
    FROM public.maintenance_purchase_requests r
    WHERE r.company_id=NEW.company_id
      AND r.status IN ('draft','pending_approval','approved','partially_received');
    IF v_active_tasks>0 OR v_open_maintenance_requests>0 OR v_open_purchase_requests>0 THEN
      RAISE EXCEPTION 'Company operations changed after preparation. Resolve all open tasks, maintenance requests, and maintenance purchase requests before finalization (tasks %, maintenance %, purchasing %).',
        v_active_tasks,v_open_maintenance_requests,v_open_purchase_requests;
    END IF;

    IF NEW.conversion_type='individual_saas' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.billing_accounts a
        WHERE a.id=NEW.target_billing_account_id
          AND a.owner_user_id=NEW.recipient_user_id
          AND a.account_type='personal'
          AND a.company_id IS NULL
          AND a.status='active'
      ) THEN
        RAISE EXCEPTION 'The recipient personal billing account is no longer active or correctly owned.';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.billing_account_members m
        WHERE m.billing_account_id=NEW.target_billing_account_id
          AND m.user_id<>NEW.recipient_user_id
      ) THEN
        RAISE EXCEPTION 'The recipient personal billing account has additional members. Remove them before finalization.';
      END IF;
      SELECT count(*)::integer INTO v_active_properties
      FROM public.properties p
      WHERE p.company_id=NEW.company_id
        AND lower(pg_catalog.btrim(p.status))='active';

      SELECT count(*)::integer INTO v_active_personal_properties
      FROM public.properties p
      WHERE p.billing_account_id=NEW.target_billing_account_id
        AND p.company_id IS DISTINCT FROM NEW.company_id
        AND lower(pg_catalog.btrim(p.status))='active';

      SELECT s.unit_count INTO v_unit_count
      FROM public.subscriptions s
      JOIN public.subscription_plans pl ON pl.id=s.plan_id AND pl.account_type='personal'
      WHERE s.billing_account_id=NEW.target_billing_account_id
        AND s.status IN ('active','grace_period','complimentary')
        AND (s.status='complimentary' OR (s.current_period_end IS NOT NULL AND s.current_period_end + interval '7 days'>now()))
      ORDER BY s.current_period_end DESC
      LIMIT 1;

      IF v_unit_count IS NULL OR v_unit_count<greatest(1,v_active_properties+v_active_personal_properties) THEN
        RAISE EXCEPTION 'The paid Individual SaaS capacity no longer covers the combined active property count.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.sf_validate_property_media()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_property_id uuid;
  v_company_id uuid;
  v_billing_account_id uuid;
  v_media_count integer;
  v_conversion_id uuid;
BEGIN
  v_conversion_id := NULLIF(current_setting('hostavation.company_conversion_transfer',true),'')::uuid;

  IF TG_OP='UPDATE' THEN
    IF NEW.property_id IS DISTINCT FROM OLD.property_id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
      RAISE EXCEPTION 'Property media ownership and storage path are immutable';
    END IF;

    IF NEW.billing_account_id IS DISTINCT FROM OLD.billing_account_id
       AND NOT (
         v_conversion_id IS NOT NULL
         AND public.hv_has_platform_permission('company_conversions_manage')
         AND EXISTS (
           SELECT 1 FROM public.company_account_conversions c
           WHERE c.id=v_conversion_id
             AND c.company_id=OLD.company_id
             AND c.target_billing_account_id=NEW.billing_account_id
             AND c.conversion_type='individual_saas'
             AND c.status IN ('awaiting_subscription','ready_to_finalize')
         )
       ) THEN
      RAISE EXCEPTION 'Property media ownership and storage path are immutable';
    END IF;
  END IF;

  IF NEW.file_size > 5242880 OR NEW.file_size <= 0 THEN
    RAISE EXCEPTION 'Each property image must be between 1 byte and 5 MB';
  END IF;

  IF NEW.mime_type NOT IN ('image/jpeg','image/png','image/webp') THEN
    RAISE EXCEPTION 'Unsupported property image format';
  END IF;

  SELECT p.id,p.company_id,p.billing_account_id
    INTO v_property_id,v_company_id,v_billing_account_id
  FROM public.properties p
  WHERE p.id=NEW.property_id
    AND (
      (
        p.company_id IS NOT NULL
        AND p.company_id=NEW.company_id
        AND (
          NEW.billing_account_id IS NULL
          OR (
            NEW.billing_account_id=p.billing_account_id
            AND EXISTS (
              SELECT 1 FROM public.company_account_conversions c
              WHERE c.company_id=p.company_id
                AND c.recipient_user_id=auth.uid()
                AND c.target_billing_account_id=p.billing_account_id
                AND c.conversion_type='individual_saas'
                AND c.status='completed'
                AND public.sf_pm_current_billing_account_id()=p.billing_account_id
            )
          )
          OR (
            v_conversion_id IS NOT NULL
            AND public.hv_has_platform_permission('company_conversions_manage')
            AND EXISTS (
              SELECT 1 FROM public.company_account_conversions c
              WHERE c.id=v_conversion_id
                AND c.company_id=p.company_id
                AND c.target_billing_account_id=NEW.billing_account_id
                AND c.conversion_type='individual_saas'
                AND c.status IN ('awaiting_subscription','ready_to_finalize')
            )
          )
        )
      )
      OR
      (
        p.company_id IS NULL
        AND NEW.company_id IS NULL
        AND p.billing_account_id=NEW.billing_account_id
        AND NEW.billing_account_id=public.sf_pm_current_billing_account_id()
      )
    )
  FOR UPDATE;

  IF v_property_id IS NULL THEN
    RAISE EXCEPTION 'Property does not exist in the specified tenant';
  END IF;

  SELECT count(*)::integer
    INTO v_media_count
  FROM public.property_media m
  WHERE m.property_id=NEW.property_id
    AND m.company_id IS NOT DISTINCT FROM NEW.company_id
    AND m.billing_account_id IS NOT DISTINCT FROM NEW.billing_account_id
    AND m.id IS DISTINCT FROM NEW.id;

  IF v_media_count >= 30 THEN
    RAISE EXCEPTION 'A property cannot have more than 30 images';
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.stayflow_refresh_property_occupancy()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_company_id uuid;
  v_is_platform_staff boolean;
  v_company_saas_access boolean;
  v_property_id uuid;
  v_count integer:=0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;

  SELECT p.company_id,coalesce(p.company_saas_access,false)
  INTO v_company_id,v_company_saas_access
  FROM public.profiles p
  WHERE p.id=auth.uid() AND p.is_active=true;
  v_is_platform_staff := coalesce(cardinality(public.hv_current_platform_roles()),0)>0;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active user profile not found' USING ERRCODE='42501';
  END IF;

  IF v_is_platform_staff THEN
    IF NOT public.hv_has_platform_permission('operations_manage') THEN
      RAISE EXCEPTION 'Platform operations management permission required.' USING ERRCODE='42501';
    END IF;
    FOR v_property_id IN SELECT p.id FROM public.properties p
    LOOP
      PERFORM private.sf_recalculate_property_occupancy_audited(v_property_id,'system',auth.uid());
      v_count:=v_count+1;
    END LOOP;
  ELSE
    IF v_company_id IS NULL OR NOT v_company_saas_access
       OR public.current_user_company_id() IS DISTINCT FROM v_company_id THEN
      RAISE EXCEPTION 'Company SaaS access is disabled for this account.' USING ERRCODE='42501';
    END IF;

    FOR v_property_id IN
      SELECT p.id FROM public.properties p WHERE p.company_id=v_company_id
    LOOP
      PERFORM private.sf_recalculate_property_occupancy_audited(v_property_id,'system',auth.uid());
      v_count:=v_count+1;
    END LOOP;
  END IF;

  RETURN v_count;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.stayflow_validate_reservation_property()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_property_company uuid;
 v_property_status text;
 v_uid uuid := auth.uid();
 v_marker text := current_setting('hostavation.reservation_mutation', true);
BEGIN
 -- Existing reservation correction only: no dates, unit, company or guest changes.
 IF TG_OP = 'UPDATE'
    AND v_marker = 'checkin_reversal'
    AND OLD.reservation_status = 'Checked In'
    AND NEW.reservation_status = 'Confirmed'
    AND (to_jsonb(OLD) - 'reservation_status') IS NOT DISTINCT FROM
        (to_jsonb(NEW) - 'reservation_status')
 THEN
  IF v_uid IS NULL OR NOT EXISTS (
   SELECT 1
   FROM public.profiles p
   JOIN public.reservations r ON r.id = NEW.id
   WHERE p.id = v_uid
     AND p.is_active = true AND (p.company_saas_access = true OR (r.company_id IS NULL AND r.billing_account_id=public.sf_pm_current_billing_account_id() AND p.role='owner'))
     AND (
       p.company_id IS NOT DISTINCT FROM r.company_id
       AND (p.role IN ('owner','admin','super_admin') OR p.is_super_admin = true)
     )
  ) THEN
   RAISE EXCEPTION 'Active authorized company administrator required for check-in reversal.';
  END IF;
  RETURN NEW;
 END IF;

 IF TG_OP = 'UPDATE'
    AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id
    AND NEW.property_id IS NOT DISTINCT FROM OLD.property_id
    AND NEW.check_in IS NOT DISTINCT FROM OLD.check_in
    AND NEW.check_out IS NOT DISTINCT FROM OLD.check_out
    AND NEW.reservation_status IS NOT DISTINCT FROM OLD.reservation_status
 THEN
  RETURN NEW;
 END IF;

 SELECT company_id, status
 INTO v_property_company, v_property_status
 FROM public.properties
 WHERE id = NEW.property_id
 FOR UPDATE;

 IF NOT FOUND THEN
  RAISE EXCEPTION 'Property not found';
 END IF;

 IF v_property_company IS DISTINCT FROM NEW.company_id THEN
  RAISE EXCEPTION 'Property does not belong to this company';
 END IF;

 IF NEW.reservation_status IN ('Cancelled','No Show','Checked Out') THEN
  RETURN NEW;
 END IF;

 IF v_property_status <> 'Active' THEN
  RAISE EXCEPTION 'This property cannot accept reservations because its status is %', v_property_status;
 END IF;

 IF EXISTS (
  SELECT 1 FROM public.long_term_contracts c
  WHERE c.property_id = NEW.property_id
    AND c.company_id = NEW.company_id
    AND c.contract_status = 'Active'
    AND NEW.check_in < COALESCE(c.contract_end_date, 'infinity'::date)
    AND NEW.check_out > c.contract_start_date
 ) THEN
  RAISE EXCEPTION 'This property has an active long-term rental contract during the selected dates';
 END IF;

 IF EXISTS (
  SELECT 1 FROM public.reservations r
  WHERE r.property_id = NEW.property_id
    AND r.id IS DISTINCT FROM NEW.id
    AND r.reservation_status NOT IN ('Cancelled','No Show','Checked Out')
    AND r.check_in < NEW.check_out
    AND r.check_out > NEW.check_in
 ) THEN
  RAISE EXCEPTION 'This property already has a reservation during the selected dates';
 END IF;

 RETURN NEW;
END;
$function$
;


-- Cross-company notification creation requires explicit platform operations permission.
CREATE OR REPLACE FUNCTION public.stayflow_create_notification(p_company_id uuid, p_source_module text, p_event_type text, p_title text, p_message text, p_severity text DEFAULT 'Info'::text, p_entity_type text DEFAULT NULL::text, p_entity_id uuid DEFAULT NULL::uuid, p_action_url text DEFAULT NULL::text, p_dedupe_key text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_metadata jsonb DEFAULT '{}'::jsonb, p_recipient_user_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

DECLARE
    v_notification_id UUID;
    v_created_by UUID;
    v_recipient_count INTEGER;

BEGIN
  IF p_recipient_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles recipient
    WHERE recipient.id=p_recipient_user_id
      AND recipient.company_id=p_company_id
      AND recipient.is_active=true
      AND recipient.company_saas_access=false
      AND coalesce(recipient.is_platform_admin,false)=false
  ) THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NOT NULL AND NOT public.sf_company_saas_access_enabled(p_company_id,auth.uid()) AND NOT public.hv_has_platform_permission('operations_manage') THEN RAISE EXCEPTION 'Company SaaS access is disabled for this company.' USING ERRCODE='42501'; END IF;

    -- Validate required inputs
    IF p_company_id IS NULL
       OR NULLIF(BTRIM(p_source_module), '') IS NULL
       OR NULLIF(BTRIM(p_event_type), '') IS NULL
       OR NULLIF(BTRIM(p_title), '') IS NULL
       OR NULLIF(BTRIM(p_message), '') IS NULL
    THEN
        RAISE EXCEPTION 'Required notification fields are missing';
    END IF;

    IF p_severity NOT IN ('Info', 'Warning', 'Urgent') THEN
        RAISE EXCEPTION 'Invalid notification severity';
    END IF;

    -- Ensure company exists and is active
    IF NOT EXISTS (
        SELECT 1
        FROM public.companies c
        WHERE c.id = p_company_id
          AND c.is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Company does not exist or is inactive';
    END IF;

    -- Validate personal recipient if supplied
    IF p_recipient_user_id IS NOT NULL
       AND NOT EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = p_recipient_user_id
              AND p.company_id = p_company_id
              AND p.is_active = TRUE AND p.company_saas_access = TRUE
       )
    THEN
        RAISE EXCEPTION 'Invalid or inactive notification recipient';
    END IF;

    v_created_by := auth.uid();

    -- Create notification, avoiding duplicate events
    INSERT INTO public.notifications (
        company_id,
        source_module,
        event_type,
        title,
        message,
        severity,
        entity_type,
        entity_id,
        action_url,
        created_by,
        expires_at,
        dedupe_key,
        metadata
    )
    VALUES (
        p_company_id,
        BTRIM(p_source_module),
        BTRIM(p_event_type),
        BTRIM(p_title),
        BTRIM(p_message),
        p_severity,
        p_entity_type,
        p_entity_id,
        p_action_url,
        v_created_by,
        p_expires_at,
        p_dedupe_key,
        COALESCE(p_metadata, '{}'::JSONB)
    )
    ON CONFLICT (company_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL
    DO NOTHING
    RETURNING id INTO v_notification_id;

    -- If duplicate, reuse existing notification
    IF v_notification_id IS NULL AND p_dedupe_key IS NOT NULL THEN

        SELECT n.id
        INTO v_notification_id
        FROM public.notifications n
        WHERE n.company_id = p_company_id
          AND n.dedupe_key = p_dedupe_key
        LIMIT 1;

    END IF;

    IF v_notification_id IS NULL THEN
        RAISE EXCEPTION 'Unable to create or retrieve notification';
    END IF;

    -- Distribute to active company members
    INSERT INTO public.notification_recipients (
        notification_id,
        company_id,
        user_id
    )
    SELECT
        v_notification_id,
        p_company_id,
        p.id
    FROM public.profiles p

    LEFT JOIN public.notification_preferences cp
        ON cp.company_id = p_company_id
       AND cp.user_id IS NULL
       AND cp.source_module = p_source_module
       AND cp.event_type = p_event_type

    LEFT JOIN public.notification_preferences up
        ON up.company_id = p_company_id
       AND up.user_id = p.id
       AND up.source_module = p_source_module
       AND up.event_type = p_event_type

    WHERE p.company_id = p_company_id
      AND p.is_active = TRUE AND p.company_saas_access = TRUE

      -- Personal or shared notification
      AND (
          p_recipient_user_id IS NULL
          OR p.id = p_recipient_user_id
      )

      -- Company-level setting
      AND COALESCE(cp.is_enabled, TRUE) = TRUE

      -- Individual user setting
      AND COALESCE(up.is_enabled, TRUE) = TRUE

    ON CONFLICT (notification_id, user_id)
    DO NOTHING;

    GET DIAGNOSTICS v_recipient_count = ROW_COUNT;

    RETURN v_notification_id;

END;
$function$
;
