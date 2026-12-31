-- Granular RBAC authorization for Platform Admin, Marketplace Moderator and Support Agent.
CREATE OR REPLACE FUNCTION private.hv_user_has_platform_permission(p_user_id uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM private.platform_staff_role_assignments a
    JOIN private.platform_roles r ON r.id=a.role_id AND r.is_active=true
    JOIN private.platform_role_permissions rp ON rp.role_id=r.id
    JOIN private.platform_permissions p ON p.id=rp.permission_id AND p.is_active=true
    JOIN public.profiles profile ON profile.id=a.user_id AND profile.is_active=true
    WHERE a.user_id=p_user_id AND a.revoked_at IS NULL
      AND p.permission_code=p_permission
      AND (NOT p.is_protected OR r.role_key='platform_owner')
  ) OR EXISTS (
    SELECT 1 FROM public.hv_user_admin_permissions up
    JOIN public.profiles profile ON profile.id=up.user_id AND profile.is_active=true
    WHERE up.user_id=p_user_id AND up.permission_code=p_permission
      AND profile.is_platform_admin=true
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
DROP POLICY IF EXISTS platform_rbac_review_reports_update ON public.marketplace_review_reports;
CREATE POLICY platform_rbac_review_reports_update ON public.marketplace_review_reports FOR UPDATE TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate')) WITH CHECK (public.hv_has_platform_permission('marketplace_moderate'));
DROP POLICY IF EXISTS platform_rbac_reviews_select ON public.marketplace_reviews;
CREATE POLICY platform_rbac_reviews_select ON public.marketplace_reviews FOR SELECT TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate'));
DROP POLICY IF EXISTS platform_rbac_reviews_update ON public.marketplace_reviews;
CREATE POLICY platform_rbac_reviews_update ON public.marketplace_reviews FOR UPDATE TO authenticated USING (public.hv_has_platform_permission('marketplace_moderate')) WITH CHECK (public.hv_has_platform_permission('marketplace_moderate'));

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

  

  if not public.hv_has_admin_permission('support_view_booking_details') then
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
  if not public.hv_has_admin_permission('support_view_booking_details') then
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
  if not (public.hv_has_admin_permission('manage_bookings') or public.hv_has_admin_permission('support_view_booking_details')) then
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
  if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then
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
  if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then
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
 if v_actor is null or not public.hv_has_admin_permission('manage_listings_review') then raise exception 'Not authorized to manage Marketplace Guests.' using errcode='42501'; end if;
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
