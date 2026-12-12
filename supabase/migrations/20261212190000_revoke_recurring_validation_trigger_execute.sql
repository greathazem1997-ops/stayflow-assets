-- Revoke direct execution of the recurring-rule validation trigger function.
-- Trigger execution does not require callers to hold EXECUTE on the trigger function.
REVOKE ALL ON FUNCTION public.sf_exp_validate_recurring_rule_fields()
  FROM PUBLIC, anon, authenticated;
