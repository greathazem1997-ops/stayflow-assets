-- Allow a reservation to receive its first Guest record through its secure registration link.
-- This migration intentionally preserves company-scoped authorization and token-based public submission.

create or replace function public.sf_create_guest_registration_link(p_reservation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_res public.reservations%rowtype;
  v_token text;
  v_hash text;
  v_link_id uuid;
  v_url text;
  v_expires timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select p.company_id into v_company
  from public.profiles p
  join public.companies c on c.id = p.company_id
  where p.id = v_uid and p.is_active = true and c.is_active = true;

  if v_company is null then
    raise exception 'Active company profile required';
  end if;

  if not public.sf_has_company_permission(v_company, v_uid, 'guest_registration_links', 'create') then
    raise exception 'Permission denied: create guest registration links';
  end if;

  select * into v_res
  from public.reservations r
  where r.id = p_reservation_id
    and r.company_id = v_company
    and r.archived_at is null
    and r.reservation_status in ('Pending', 'Confirmed', 'Checked In')
  for update;

  if not found then
    raise exception 'Active reservation not found';
  end if;

  with revoked_links as (
    update public.guest_registration_links
    set status = 'revoked'
    where reservation_id = p_reservation_id
      and company_id = v_company
      and status = 'active'
    returning id, reservation_id
  )
  insert into public.guest_registration_audit_logs
    (company_id, registration_link_id, reservation_id, actor_user_id, event_type, details)
  select v_company, id, reservation_id, v_uid, 'revoked',
         jsonb_build_object('reason', 'superseded_by_new_link')
  from revoked_links;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');
  v_expires := now() + interval '7 days';

  insert into public.guest_registration_links
    (company_id, reservation_id, token_hash, status, expires_at, created_by)
  values
    (v_company, p_reservation_id, v_hash, 'active', v_expires, v_uid)
  returning id into v_link_id;

  insert into public.guest_registration_audit_logs
    (company_id, registration_link_id, reservation_id, actor_user_id, event_type, details)
  values
    (v_company, v_link_id, p_reservation_id, v_uid, 'created', jsonb_build_object('expires_at', v_expires));

  v_url := 'https://hostavation.com/guest-registeration?token=' || v_token;
  return jsonb_build_object('success', true, 'link_id', v_link_id, 'url', v_url, 'expires_at', v_expires);
end;
$function$;

create or replace function public.sf_submit_guest_registration(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_hash text;
  v_link public.guest_registration_links%rowtype;
  v_res public.reservations%rowtype;
  v_guest public.guests%rowtype;
  v_main jsonb;
  v_doc jsonb;
  v_member jsonb;
  v_member_id uuid;
  v_doc_path text;
  v_count_adult integer := 0;
  v_count_child integer := 0;
begin
  if p_token is null or p_token !~ '^[a-fA-F0-9]{64}$' then
    raise exception 'Invalid registration link';
  end if;

  v_hash := encode(extensions.digest(lower(p_token), 'sha256'), 'hex');

  select * into v_link
  from public.guest_registration_links
  where token_hash = v_hash
  for update;

  if not found or v_link.status <> 'active' or v_link.expires_at <= now() then
    if found and v_link.status = 'active' and v_link.expires_at <= now() then
      update public.guest_registration_links set status = 'expired' where id = v_link.id;
      insert into public.guest_registration_audit_logs
        (company_id, registration_link_id, reservation_id, event_type)
      values (v_link.company_id, v_link.id, v_link.reservation_id, 'expired');
    end if;
    raise exception 'Registration link is expired or unavailable';
  end if;

  select * into v_res
  from public.reservations
  where id = v_link.reservation_id
    and company_id = v_link.company_id
    and archived_at is null
    and reservation_status in ('Pending', 'Confirmed', 'Checked In')
  for update;

  if not found then
    raise exception 'Reservation is not eligible for guest registration';
  end if;

  v_main := p_payload->'main';
  if coalesce(trim(v_main->>'full_name'), '') = ''
     or coalesce(trim(v_main->>'phone'), '') = ''
     or coalesce(trim(v_main->>'email'), '') = ''
     or coalesce(trim(v_main->>'nationality'), '') = ''
     or nullif(v_main->>'date_of_birth', '') is null
     or coalesce(trim(v_main->>'document_type'), '') = ''
     or coalesce(trim(v_main->>'document_number'), '') = '' then
    raise exception 'Complete all required primary guest details';
  end if;

  v_doc := v_main->'document';
  v_doc_path := v_doc->>'path';
  if v_doc_path is null
     or position('guest-registration/' || v_link.token_hash || '/' in v_doc_path) <> 1 then
    raise exception 'Invalid primary guest document path';
  end if;

  if v_res.guest_id is null then
    insert into public.guests
      (company_id, full_name, phone, email, nationality, date_of_birth, document_type, document_number, id_document_path)
    values
      (v_link.company_id, trim(v_main->>'full_name'), trim(v_main->>'phone'),
       nullif(trim(v_main->>'email'), ''), nullif(trim(v_main->>'nationality'), ''),
       nullif(v_main->>'date_of_birth', '')::date, nullif(trim(v_main->>'document_type'), ''),
       nullif(trim(v_main->>'document_number'), ''), v_doc_path)
    returning * into v_guest;

    update public.reservations
    set guest_id = v_guest.id, updated_at = now()
    where id = v_res.id and company_id = v_link.company_id and guest_id is null;

    if not found then
      raise exception 'Could not attach the new guest to the reservation';
    end if;
  else
    update public.guests set
      full_name = trim(v_main->>'full_name'),
      phone = trim(v_main->>'phone'),
      email = nullif(trim(v_main->>'email'), ''),
      nationality = nullif(trim(v_main->>'nationality'), ''),
      date_of_birth = nullif(v_main->>'date_of_birth', '')::date,
      document_type = nullif(trim(v_main->>'document_type'), ''),
      document_number = nullif(trim(v_main->>'document_number'), ''),
      id_document_path = v_doc_path,
      updated_at = now()
    where id = v_res.guest_id and company_id = v_link.company_id
    returning * into v_guest;

    if not found then
      raise exception 'Guest profile not found in this company';
    end if;
  end if;

  delete from public.guest_documents
  where guest_id = v_guest.id and company_id = v_link.company_id
    and storage_path like 'guest-registration/' || v_link.token_hash || '/%';

  insert into public.guest_documents
    (company_id, guest_id, file_name, storage_path, mime_type, file_size, uploaded_by, guest_member_id)
  values
    (v_link.company_id, v_guest.id, coalesce(v_doc->>'file_name', 'identity-document'), v_doc_path,
     v_doc->>'mime_type', nullif(v_doc->>'file_size', '')::bigint, null, null);

  -- Reconcile submitted companions by identity without deleting existing rows.
  -- Existing guest_documents reference guest_members with ON DELETE CASCADE, so
  -- deleting/recreating members here would silently erase previously uploaded documents.
  for v_member in
    select value from jsonb_array_elements(coalesce(p_payload->'companions', '[]'::jsonb))
  loop
    if coalesce(trim(v_member->>'full_name'), '') = '' then
      raise exception 'Companion name is required';
    end if;
    if coalesce(v_member->>'member_type', '') not in ('adult', 'child') then
      raise exception 'Invalid companion type';
    end if;

    if v_member->>'member_type' = 'adult' then
      v_count_adult := v_count_adult + 1;
      v_doc := v_member->'document';
      v_doc_path := v_doc->>'path';
      if coalesce(trim(v_member->>'document_type'), '') = ''
         or coalesce(trim(v_member->>'document_number'), '') = ''
         or v_doc_path is null
         or position('guest-registration/' || v_link.token_hash || '/' in v_doc_path) <> 1 then
        raise exception 'Adult companion identity document is required';
      end if;
    else
      v_count_child := v_count_child + 1;
      v_doc := v_member->'document';
      v_doc_path := v_doc->>'path';
    end if;

    select gm.id into v_member_id
    from public.guest_members gm
    where gm.company_id = v_link.company_id
      and gm.guest_id = v_guest.id
      and lower(trim(gm.full_name)) = lower(trim(v_member->>'full_name'))
      and gm.member_type = v_member->>'member_type'
    order by gm.created_at nulls last, gm.id
    limit 1
    for update;

    if v_member_id is null then
      insert into public.guest_members
        (company_id, guest_id, full_name, member_type, nationality, date_of_birth, document_type, document_number)
      values
        (v_link.company_id, v_guest.id, trim(v_member->>'full_name'), v_member->>'member_type',
         nullif(trim(v_member->>'nationality'), ''), nullif(v_member->>'date_of_birth', '')::date,
         nullif(trim(v_member->>'document_type'), ''), nullif(trim(v_member->>'document_number'), ''))
      returning id into v_member_id;
    else
      update public.guest_members
      set nationality = coalesce(nullif(trim(v_member->>'nationality'), ''), nationality),
          date_of_birth = coalesce(nullif(v_member->>'date_of_birth', '')::date, date_of_birth),
          document_type = coalesce(nullif(trim(v_member->>'document_type'), ''), document_type),
          document_number = coalesce(nullif(trim(v_member->>'document_number'), ''), document_number),
          updated_at = now()
      where id = v_member_id and company_id = v_link.company_id and guest_id = v_guest.id;
    end if;

    if v_member->>'member_type' = 'adult' then
      insert into public.guest_documents
        (company_id, guest_id, file_name, storage_path, mime_type, file_size, uploaded_by, guest_member_id)
      select v_link.company_id, v_guest.id, coalesce(v_doc->>'file_name', 'identity-document'),
             v_doc_path, v_doc->>'mime_type', nullif(v_doc->>'file_size', '')::bigint, null, v_member_id
      where not exists (
        select 1 from public.guest_documents gd
        where gd.company_id = v_link.company_id
          and gd.guest_id = v_guest.id
          and gd.guest_member_id = v_member_id
          and gd.storage_path = v_doc_path
      );
    end if;
  end loop;

  if v_count_adult + 1 > v_res.adults or v_count_child > v_res.children then
    raise exception 'Registered guest count exceeds reservation guest count';
  end if;

  update public.guest_registration_links
  set status = 'completed', completed_at = now()
  where id = v_link.id;

  insert into public.guest_registration_audit_logs
    (company_id, registration_link_id, reservation_id, event_type, details)
  values
    (v_link.company_id, v_link.id, v_link.reservation_id, 'submitted',
     jsonb_build_object('companions', v_count_adult + v_count_child,
                        'adult_companions', v_count_adult, 'child_companions', v_count_child,
                        'created_guest', v_res.guest_id is null));

  return jsonb_build_object('success', true, 'guest_id', v_guest.id);
end;
$function$;

revoke all on function public.sf_create_guest_registration_link(uuid) from public, anon;
grant execute on function public.sf_create_guest_registration_link(uuid) to authenticated;

revoke all on function public.sf_submit_guest_registration(text, jsonb) from public, anon, authenticated;
grant execute on function public.sf_submit_guest_registration(text, jsonb) to service_role;
