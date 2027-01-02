-- Allow housekeeping tasks to be financially closed at zero cost.
-- Zero-cost closures are recorded on the task, without creating an expense.

create or replace function public.sf_housekeeping_close_task(
  p_task_id uuid, p_actual_cost numeric, p_closure_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_company_id uuid;
  v_task public.tasks%rowtype;
  v_hk public.housekeeping_tasks%rowtype;
  v_category_id uuid;
  v_expense_id uuid;
  v_existing_amount numeric(20,4);
  v_paid numeric(20,4);
  v_title text;
  v_description text;
begin
  v_company_id := public.sf_exp_current_company_id();
  perform public.sf_exp_authorize(v_company_id);

  if p_task_id is null or p_actual_cost is null or p_actual_cost < 0 then
    raise exception 'A valid housekeeping task and non-negative actual cost are required.';
  end if;

  select * into v_task from public.tasks t
   where t.id = p_task_id and t.company_id = v_company_id for update;
  if not found then raise exception 'Housekeeping task not found.'; end if;
  if v_task.status <> 'Completed' then
    raise exception 'Only completed housekeeping tasks can be financially closed.';
  end if;

  select * into v_hk from public.housekeeping_tasks ht
   where ht.task_id = v_task.id for update;
  if not found then raise exception 'Housekeeping task details not found.'; end if;

  v_title := left('Housekeeping: ' || v_task.title, 160);
  v_description := concat_ws(E'\n',
    nullif(btrim(v_task.description), ''),
    nullif(btrim(p_closure_notes), ''),
    'Housekeeping task ID: ' || v_task.id::text
  );

  select e.id, e.amount into v_expense_id, v_existing_amount
    from public.expenses e
   where e.company_id = v_company_id
     and e.housekeeping_task_id = v_task.id and e.deleted_at is null
   for update;

  if v_expense_id is null then
    if v_hk.financially_closed_at is not null
       and coalesce(v_hk.actual_cost, -1) <> 0 then
      raise exception 'Financially closed housekeeping task has no linked expense; manual review required.';
    end if;

    if p_actual_cost > 0 then
      select ec.id into v_category_id from public.expense_categories ec
       where ec.company_id = v_company_id and ec.slug = 'housekeeping'
         and ec.is_active = true limit 1;
      if v_category_id is null then
        raise exception 'Housekeeping expense category is not configured for this company.';
      end if;

      v_expense_id := public.sf_exp_create_expense(
        v_category_id, v_title, current_date, p_actual_cost, 'EGP',
        v_task.property_id, null, v_description
      );

      update public.expenses set housekeeping_task_id = v_task.id, updated_at = now()
       where id = v_expense_id and company_id = v_company_id;

      insert into public.housekeeping_task_activity(company_id,task_id,actor_id,activity_type,details)
      values (v_company_id,v_task.id,auth.uid(),'expense_created',
        jsonb_build_object('expense_id',v_expense_id,'amount',p_actual_cost,'currency','EGP'));
    end if;
  else
    if p_actual_cost = 0 then
      raise exception 'This task already has a posted expense. Do not change it to zero; use the financial adjustment or reversal process.';
    end if;

    if v_existing_amount is distinct from p_actual_cost then
      select coalesce(sum(case
        when le.entry_type='payment' then le.amount
        when le.entry_type='refund' then -le.amount
        when le.entry_type='adjustment' and le.adjustment_direction='debit' then le.amount
        when le.entry_type='adjustment' and le.adjustment_direction='credit' then -le.amount
        when le.entry_type='reversal' then case
          when original.entry_type='payment' then -le.amount
          when original.entry_type='refund' then le.amount
          when original.entry_type='adjustment' and original.adjustment_direction='debit' then -le.amount
          when original.entry_type='adjustment' and original.adjustment_direction='credit' then le.amount
          else 0 end
        else 0 end),0)
        into v_paid
        from public.expense_ledger_entries le
        left join public.expense_ledger_entries original
          on original.id=le.reverses_entry_id and original.company_id=le.company_id
       where le.expense_id=v_expense_id and le.company_id=v_company_id;

      if p_actual_cost < v_paid then
        raise exception 'New housekeeping cost cannot be lower than the amount already paid. Record a permitted refund or reversal first.';
      end if;

      update public.expenses set amount=p_actual_cost,title=v_title,
        description=v_description,updated_at=now()
       where id=v_expense_id and company_id=v_company_id;
      perform public.sf_exp_refresh_status(v_expense_id,v_company_id);

      insert into public.housekeeping_task_activity(company_id,task_id,actor_id,activity_type,details)
      values (v_company_id,v_task.id,auth.uid(),'expense_amount_adjusted',
        jsonb_build_object('expense_id',v_expense_id,'old_amount',v_existing_amount,
          'new_amount',p_actual_cost,'paid_amount',v_paid));
    end if;
  end if;

  update public.housekeeping_tasks set actual_cost=p_actual_cost,
    closure_notes=nullif(btrim(p_closure_notes), ''),
    financially_closed_at=coalesce(financially_closed_at,now())
   where task_id=v_task.id;

  insert into public.housekeeping_task_activity(company_id,task_id,actor_id,activity_type,details)
  values (v_company_id,v_task.id,auth.uid(),'financially_closed',
    jsonb_build_object('expense_id',v_expense_id,'actual_cost',p_actual_cost,
      'currency','EGP','no_expense_created',(p_actual_cost=0 and v_expense_id is null)));

  return v_expense_id;
end;
$function$;

revoke all on function public.sf_housekeeping_close_task(uuid,numeric,text) from public;
revoke all on function public.sf_housekeeping_close_task(uuid,numeric,text) from anon;
grant execute on function public.sf_housekeeping_close_task(uuid,numeric,text) to authenticated;
