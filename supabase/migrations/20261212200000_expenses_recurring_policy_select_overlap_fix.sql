-- Remove redundant SELECT permission from the recurring-rule management policy.
-- Keep company-scoped SELECT for all members and restrict writes to company managers.

BEGIN;

DROP POLICY IF EXISTS expense_recurring_rules_company_manage
  ON public.expense_recurring_rules;

CREATE POLICY expense_recurring_rules_company_insert
  ON public.expense_recurring_rules
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = (SELECT public.current_user_company_id())
    AND (SELECT public.can_manage_company_users())
  );

CREATE POLICY expense_recurring_rules_company_update
  ON public.expense_recurring_rules
  FOR UPDATE TO authenticated
  USING (
    company_id = (SELECT public.current_user_company_id())
    AND (SELECT public.can_manage_company_users())
  )
  WITH CHECK (
    company_id = (SELECT public.current_user_company_id())
    AND (SELECT public.can_manage_company_users())
  );

CREATE POLICY expense_recurring_rules_company_delete
  ON public.expense_recurring_rules
  FOR DELETE TO authenticated
  USING (
    company_id = (SELECT public.current_user_company_id())
    AND (SELECT public.can_manage_company_users())
  );

COMMIT;
