-- StayFlow recurring expenses: catch-up generation and calendar-anchored dates
-- Staging-first migration. Mirrors the verified function deployed to Staging.
-- Does not enable pg_cron and does not modify Production.

BEGIN;

CREATE OR REPLACE FUNCTION public.sf_exp_generate_due_recurring_expenses()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  r record;
  v_expense_id uuid;
  v_notification_id uuid;
  v_recipient record;
  v_generated integer := 0;
  v_notifications integer := 0;
  v_processed integer := 0;
  v_due_date date;
  v_next_due date;
  v_dedupe text;
  v_month_start date;
  v_target_month date;
  v_anchor_day integer;
BEGIN
  FOR r IN
    SELECT rr.*
      FROM public.expense_recurring_rules rr
     WHERE rr.is_active = true
       AND rr.next_due_date <= (current_date + 3)
       AND (rr.end_date IS NULL OR rr.next_due_date <= rr.end_date)
     ORDER BY rr.next_due_date, rr.created_at
     FOR UPDATE SKIP LOCKED
  LOOP
    v_due_date := r.next_due_date;
    v_anchor_day := extract(day from r.start_date)::integer;

    -- Catch up missed occurrences, with a per-run safety cap of 100.
    WHILE v_due_date <= (current_date + 3)
      AND (r.end_date IS NULL OR v_due_date <= r.end_date)
      AND v_processed < 100
    LOOP
      v_expense_id := NULL;

      INSERT INTO public.expenses(
        company_id, property_id, category_id, custom_category_name,
        title, description, expense_date, amount, currency, status,
        created_by, recurring_rule_id, generated_at
      ) VALUES (
        r.company_id, r.property_id, r.category_id, r.custom_category_name,
        r.title, r.description, v_due_date, r.amount, r.currency,
        'open', NULL, r.id, now()
      )
      ON CONFLICT (recurring_rule_id, expense_date)
        WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL
      DO NOTHING
      RETURNING id INTO v_expense_id;

      IF v_expense_id IS NOT NULL THEN
        v_generated := v_generated + 1;
        v_dedupe := 'recurring-expense:' || r.id::text || ':' || v_due_date::text;

        FOR v_recipient IN
          SELECT p.id
            FROM public.profiles p
           WHERE p.company_id = r.company_id
             AND p.is_active = true
             AND p.role IN ('owner','admin')
             AND COALESCE((
               SELECT np.is_enabled
                 FROM public.notification_preferences np
                WHERE np.company_id = r.company_id
                  AND np.user_id = p.id
                  AND np.source_module = 'expenses'
                  AND np.event_type = 'recurring_expense_generated'
                ORDER BY np.updated_at DESC
                LIMIT 1
             ), true) = true
        LOOP
          v_notification_id := public.stayflow_create_notification(
            p_company_id => r.company_id,
            p_source_module => 'expenses',
            p_event_type => 'recurring_expense_generated',
            p_title => 'Recurring expense generated',
            p_message => r.title || ' was generated. Due date: ' || v_due_date::text,
            p_severity => 'Info',
            p_entity_type => 'expense',
            p_entity_id => v_expense_id,
            p_action_url => '/financial?tab=expenses',
            p_dedupe_key => v_dedupe || ':user:' || v_recipient.id::text,
            p_expires_at => NULL,
            p_metadata => jsonb_build_object(
              'recurring_rule_id', r.id,
              'due_date', v_due_date,
              'generated_at', now()
            ),
            p_recipient_user_id => v_recipient.id
          );
          IF v_notification_id IS NOT NULL THEN
            v_notifications := v_notifications + 1;
          END IF;
        END LOOP;
      END IF;

      -- Preserve the original anchor day for monthly/yearly schedules.
      -- Clamp to the target month's last day without permanently drifting.
      IF r.frequency = 'weekly' THEN
        v_next_due := v_due_date + 7;
      ELSIF r.frequency = 'monthly' THEN
        v_month_start := date_trunc('month', v_due_date)::date;
        v_target_month := (v_month_start + interval '1 month')::date;
        v_next_due := v_target_month
          + (
              LEAST(
                v_anchor_day,
                extract(day from (v_target_month + interval '1 month - 1 day'))::integer
              ) - 1
            );
      ELSIF r.frequency = 'yearly' THEN
        v_target_month := make_date(
          extract(year from v_due_date)::integer + 1,
          extract(month from r.start_date)::integer,
          1
        );
        v_next_due := v_target_month
          + (
              LEAST(
                extract(day from r.start_date)::integer,
                extract(day from (v_target_month + interval '1 month - 1 day'))::integer
              ) - 1
            );
      ELSE
        RAISE EXCEPTION 'Unsupported recurring frequency: %', r.frequency;
      END IF;

      v_due_date := v_next_due;
      v_processed := v_processed + 1;
    END LOOP;

    UPDATE public.expense_recurring_rules
       SET next_due_date = v_due_date,
           is_active = CASE
             WHEN end_date IS NOT NULL AND v_due_date > end_date THEN false
             ELSE is_active
           END,
           updated_at = now()
     WHERE id = r.id;
  END LOOP;

  RETURN jsonb_build_object(
    'generated_count', v_generated,
    'notification_count', v_notifications,
    'processed_count', v_processed,
    'processed_at', now()
  );
END;
$function$;

-- Keep the generator unavailable to browser-facing roles.
REVOKE ALL ON FUNCTION public.sf_exp_generate_due_recurring_expenses()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sf_exp_generate_due_recurring_expenses()
  TO service_role;

COMMIT;
