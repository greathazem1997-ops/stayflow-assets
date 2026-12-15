-- StayFlow Long-Term Rentals
-- Align contract and reservation conflict checks with half-open occupancy dates:
-- [start_date, end_date). The end date is the departure/check-out day and is excluded.
--
-- Applied to Supabase Production via migration:
-- ltr_exclusive_occupancy_overlap_validation_20261215

create or replace function public.stayflow_validate_long_term_contract()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
    v_property_company uuid;
    v_property_status text;
    v_cleaning_status text;
    v_guest_company uuid;
    v_existing_contract uuid;
    v_existing_reservation uuid;
begin
    -- Lock property row to prevent concurrent conflicts.
    select company_id, status, cleaning_status
      into v_property_company, v_property_status, v_cleaning_status
    from public.properties
    where id = new.property_id
    for update;

    if not found then
        raise exception 'Property not found.';
    end if;

    if v_property_company is distinct from new.company_id then
        raise exception 'Property does not belong to this company.';
    end if;

    -- Validate tenant ownership.
    select company_id
      into v_guest_company
    from public.guests
    where id = new.guest_id;

    if not found then
        raise exception 'Tenant record not found.';
    end if;

    if v_guest_company is distinct from new.company_id then
        raise exception 'Tenant does not belong to this company.';
    end if;

    -- Active contracts require an operationally Active property.
    if new.contract_status = 'Active'
       and v_property_status is distinct from 'Active'
    then
        raise exception 'Cannot activate a contract for an Inactive or Maintenance property.';
    end if;

    -- Active contracts require a clean property.
    if new.contract_status = 'Active'
       and v_cleaning_status not in ('Clean', 'Inspected')
    then
        raise exception 'Cannot activate a contract because the property cleaning status is %.',
            v_cleaning_status;
    end if;

    if new.contract_status = 'Active' then
        -- Contract occupancy uses [start_date, end_date).
        select id
          into v_existing_contract
        from public.long_term_contracts
        where property_id = new.property_id
          and company_id = new.company_id
          and contract_status = 'Active'
          and id is distinct from new.id
          and new.contract_start_date < coalesce(contract_end_date, 'infinity'::date)
          and coalesce(new.contract_end_date, 'infinity'::date) > contract_start_date
        limit 1;

        if found then
            raise exception 'This property already has an overlapping active rental contract.';
        end if;

        -- Reservation occupancy uses [check_in, check_out).
        select r.id
          into v_existing_reservation
        from public.reservations r
        where r.property_id = new.property_id
          and r.company_id = new.company_id
          and r.reservation_status not in ('Cancelled', 'No Show', 'Checked Out')
          and r.check_in < coalesce(new.contract_end_date, 'infinity'::date)
          and r.check_out > new.contract_start_date
        limit 1;

        if found then
            raise exception 'This property already has a reservation during the contract dates.';
        end if;
    end if;

    return new;
end;
$function$;
