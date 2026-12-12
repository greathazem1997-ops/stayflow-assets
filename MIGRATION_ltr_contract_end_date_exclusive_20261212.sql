-- StayFlow Long-Term Rentals
-- Treat contract_end_date as the first excluded day.
-- Prorate only a shortened period ending before contract_end_date.
-- Applied and validated on Staging; do not run on Production without approval.

create or replace function public.stayflow_generate_rent_schedule(p_contract_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    v_contract public.long_term_contracts%rowtype;
    v_period_start date;
    v_next_period_start date;
    v_period_end date;
    v_due_date date;
    v_interval_months integer;
    v_index integer := 0;
    v_created integer := 0;
    v_rows integer;
    v_full_period_days integer;
    v_actual_period_days integer;
    v_installment_amount numeric;
begin
    select *
    into v_contract
    from public.long_term_contracts
    where id = p_contract_id
      and company_id = public.current_user_company_id()
    for update;

    if not found then
        raise exception 'Contract not found or access denied.';
    end if;

    if v_contract.contract_status <> 'Active' then
        raise exception 'Only Active contracts can generate rent schedules.';
    end if;

    if v_contract.rent_amount <= 0 then
        raise exception 'Rent amount must be greater than zero.';
    end if;

    v_due_date := coalesce(v_contract.first_due_date,v_contract.contract_start_date);

    if v_due_date < v_contract.contract_start_date then
        raise exception 'First due date cannot be before contract start date.';
    end if;

    if v_contract.contract_end_date is not null
       and v_due_date >= v_contract.contract_end_date then
        raise exception 'First due date cannot be after contract end date.';
    end if;

    case v_contract.rent_frequency
        when 'Monthly' then v_interval_months := 1;
        when 'Quarterly' then v_interval_months := 3;
        when 'Semiannual' then v_interval_months := 6;
        when 'Annual' then v_interval_months := 12;
        when 'Custom' then v_interval_months := null;
        else raise exception 'Unsupported rent frequency.';
    end case;

    if v_contract.rent_frequency = 'Custom'
       and coalesce(v_contract.custom_frequency_days,0) <= 0 then
        raise exception 'Custom frequency days must be greater than zero.';
    end if;

    v_period_start := v_contract.contract_start_date;

    loop
        if v_contract.contract_end_date is not null
           and v_period_start >= v_contract.contract_end_date then
            exit;
        end if;

        if v_contract.rent_frequency = 'Custom' then
            v_next_period_start :=
                v_contract.contract_start_date
                + (v_contract.custom_frequency_days * (v_index + 1));
            v_due_date :=
                coalesce(v_contract.first_due_date,v_contract.contract_start_date)
                + (v_contract.custom_frequency_days * v_index);
            v_full_period_days := v_contract.custom_frequency_days;
        else
            v_next_period_start :=
                (v_contract.contract_start_date
                 + make_interval(months => v_interval_months * (v_index + 1)))::date;
            v_due_date :=
                (coalesce(v_contract.first_due_date,v_contract.contract_start_date)
                 + make_interval(months => v_interval_months * v_index))::date;
            v_full_period_days := v_next_period_start - v_period_start;
        end if;

        if v_full_period_days <= 0 then
            raise exception 'Calculated rent period must contain at least one day.';
        end if;

        v_period_end := v_next_period_start - 1;

        if v_contract.contract_end_date is not null then
            v_period_end := least(v_period_end,v_contract.contract_end_date - 1);
        end if;

        v_actual_period_days := (v_period_end - v_period_start) + 1;

        if v_actual_period_days <= 0 then
            raise exception 'Calculated rental period is invalid.';
        end if;

        if v_actual_period_days < v_full_period_days then
            v_installment_amount :=
                round(
                    v_contract.rent_amount
                    * v_actual_period_days::numeric
                    / v_full_period_days::numeric,
                    2
                );
        else
            v_installment_amount := v_contract.rent_amount;
        end if;

        insert into public.rent_payments (
            company_id,contract_id,period_start,period_end,due_date,
            amount_due,amount_paid,currency,payment_status
        )
        values (
            v_contract.company_id,v_contract.id,v_period_start,v_period_end,v_due_date,
            v_installment_amount,0,v_contract.currency,
            case
                when v_due_date < current_date then 'Overdue'
                when v_due_date = current_date then 'Due'
                else 'Upcoming'
            end
        )
        on conflict (contract_id,period_start) do nothing;

        get diagnostics v_rows = row_count;
        v_created := v_created + v_rows;

        v_period_start := v_next_period_start;
        v_index := v_index + 1;

        if v_index >= 600 then
            raise exception 'Schedule exceeds 600 installments.';
        end if;
    end loop;

    return v_created;
end;
$function$;
