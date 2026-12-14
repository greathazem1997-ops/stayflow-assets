-- Housekeeping financial integration
-- Creates one linked expense only when a completed task is financially closed.
-- Apply to Production only after reviewing and approving this migration.

alter table public.housekeeping_tasks
  add column if not exists actual_cost numeric(20,4),
  add column if not exists closure_notes text,
  add column if not exists financially_closed_at timestamptz;

alter table public.expenses
  add column if not exists housekeeping_task_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'expenses_housekeeping_task_id_fkey'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_housekeeping_task_id_fkey
      foreign key (housekeeping_task_id) references public.tasks(id);
  end if;
end $$;

create unique index if not exists expenses_one_per_housekeeping_task_uidx
  on public.expenses(company_id, housekeeping_task_id)
  where housekeeping_task_id is not null;

-- Add the system category for every company that already has expense categories.
insert into public.expense_categories
  (company_id, name, slug, label_en, label_ar, is_system, is_active, sort_order)
select distinct ec.company_id,
       'Housekeeping',
       'housekeeping',
       'Housekeeping',
       'تدبير منزلي',
       true,
       true,
       60
  from public.expense_categories ec
 where not exists (
   select 1
     from public.expense_categories existing
    where existing.company_id = ec.company_id
      and existing.slug = 'housekeeping'
 );

create table if not exists public.housekeeping_task_activity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  task_id uuid not null references public.tasks(id) on delete cascade,
  actor_id uuid,
  activity_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists housekeeping_task_activity_task_idx
  on public.housekeeping_task_activity(company_id, task_id, created_at desc);

alter table public.housekeeping_task_activity enable row level security;

drop policy if exists housekeeping_task_activity_company_select
  on public.housekeeping_task_activity;
create policy housekeeping_task_activity_company_select
  on public.housekeeping_task_activity
  for select to authenticated
  using (company_id = public.current_user_company_id());

grant select on public.housekeeping_task_activity to authenticated;

create or replace function public.sf_housekeeping_close_task(
  p_task_id uuid,
  p_actual_cost numeric,
  p_closure_notes text default null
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

  if p_task_id is null or p_actual_cost is null or p_actual_cost <= 0 then
    raise exception 'A valid housekeeping task and positive actual cost are required.';
  end if;

  select *
    into v_task
    from public.tasks t
   where t.id = p_task_id
     and t.company_id = v_company_id
   for update;

  if not found then
    raise exception 'Housekeeping task not found.';
  end if;

  if v_task.status <> 'Completed' then
    raise exception 'Only completed housekeeping tasks can be financially closed.';
  end if;

  select *
    into v_hk
    from public.housekeeping_tasks ht
   where ht.task_id = v_task.id
   for update;

  if not found then
    raise exception 'Housekeeping task details not found.';
  end if;

  select ec.id
    into v_category_id
    from public.expense_categories ec
   where ec.company_id = v_company_id
     and ec.slug = 'housekeeping'
     and ec.is_active = true
   limit 1;

  if v_category_id is null then
    raise exception 'Housekeeping expense category is not configured for this company.';
  end if;

  v_title := left('Housekeeping: ' || v_task.title, 160);
  v_description := concat_ws(E'\n',
    nullif(btrim(v_task.description), ''),
    nullif(btrim(p_closure_notes), ''),
    'Housekeeping task ID: ' || v_task.id::text
  );

  select e.id, e.amount
    into v_expense_id, v_existing_amount
    from public.expenses e
   where e.company_id = v_company_id
     and e.housekeeping_task_id = v_task.id
     and e.deleted_at is null
   for update;

  if v_expense_id is null then
    if v_hk.financially_closed_at is not null then
      raise exception 'Financially closed housekeeping task has no linked expense; manual review required.';
    end if;

    v_expense_id := public.sf_exp_create_expense(
      v_category_id,
      v_title,
      current_date,
      p_actual_cost,
      'EGP',
      v_task.property_id,
      null,
      v_description
    );

    update public.expenses
       set housekeeping_task_id = v_task.id,
           updated_at = now()
     where id = v_expense_id
       and company_id = v_company_id;

    insert into public.housekeeping_task_activity(
      company_id, task_id, actor_id, activity_type, details
    ) values (
      v_company_id, v_task.id, auth.uid(), 'expense_created',
      jsonb_build_object('expense_id', v_expense_id, 'amount', p_actual_cost, 'currency', 'EGP')
    );
  elsif v_existing_amount is distinct from p_actual_cost then
    select coalesce(sum(
      case
        when le.entry_type = 'payment' then le.amount
        when le.entry_type = 'refund' then -le.amount
        when le.entry_type = 'adjustment' and le.adjustment_direction = 'debit' then le.amount
        when le.entry_type = 'adjustment' and le.adjustment_direction = 'credit' then -le.amount
        when le.entry_type = 'reversal' then
          case
            when original.entry_type = 'payment' then -le.amount
            when original.entry_type = 'refund' then le.amount
            when original.entry_type = 'adjustment' and original.adjustment_direction = 'debit' then -le.amount
            when original.entry_type = 'adjustment' and original.adjustment_direction = 'credit' then le.amount
            else 0
          end
        else 0
      end
    ), 0)
      into v_paid
      from public.expense_ledger_entries le
      left join public.expense_ledger_entries original
        on original.id = le.reverses_entry_id
       and original.company_id = le.company_id
     where le.expense_id = v_expense_id
       and le.company_id = v_company_id;

    if p_actual_cost < v_paid then
      raise exception 'New housekeeping cost cannot be lower than the amount already paid. Record a permitted refund or reversal first.';
    end if;

    update public.expenses
       set amount = p_actual_cost,
           title = v_title,
           description = v_description,
           updated_at = now()
     where id = v_expense_id
       and company_id = v_company_id;

    perform public.sf_exp_refresh_status(v_expense_id, v_company_id);

    insert into public.housekeeping_task_activity(
      company_id, task_id, actor_id, activity_type, details
    ) values (
      v_company_id, v_task.id, auth.uid(), 'expense_amount_adjusted',
      jsonb_build_object('expense_id', v_expense_id, 'old_amount', v_existing_amount,
                         'new_amount', p_actual_cost, 'paid_amount', v_paid)
    );
  end if;

  update public.housekeeping_tasks
     set actual_cost = p_actual_cost,
         closure_notes = nullif(btrim(p_closure_notes), ''),
         financially_closed_at = coalesce(financially_closed_at, now())
   where task_id = v_task.id;

  insert into public.housekeeping_task_activity(
    company_id, task_id, actor_id, activity_type, details
  ) values (
    v_company_id, v_task.id, auth.uid(), 'financially_closed',
    jsonb_build_object('expense_id', v_expense_id, 'actual_cost', p_actual_cost, 'currency', 'EGP')
  );

  return v_expense_id;
end;
$function$;

revoke all on function public.sf_housekeeping_close_task(uuid, numeric, text) from public;
revoke all on function public.sf_housekeeping_close_task(uuid, numeric, text) from anon;
grant execute on function public.sf_housekeeping_close_task(uuid, numeric, text) to authenticated;
