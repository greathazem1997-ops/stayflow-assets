-- Allow the trusted platform-company-activity Edge Function (service_role)
-- to read expense audit events. RLS remains enabled and authenticated users
-- retain their existing company-scoped policy.
GRANT SELECT ON TABLE public.expense_audit_log TO service_role;
