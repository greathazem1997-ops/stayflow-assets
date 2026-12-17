-- Platform Company Activity Edge Function uses the service_role client
-- after validating the requesting user's active platform-admin profile.
-- Grant read-only access to the specific audit sources it aggregates.
GRANT SELECT ON TABLE public.platform_role_audit_logs TO service_role;
GRANT SELECT ON TABLE public.expense_audit_log TO service_role;
GRANT SELECT ON TABLE public.maintenance_request_activity TO service_role;
GRANT SELECT ON TABLE public.housekeeping_task_activity TO service_role;
GRANT SELECT ON TABLE public.property_status_audit_logs TO service_role;
GRANT SELECT ON TABLE public.employee_department_audit_logs TO service_role;
GRANT SELECT ON TABLE public.calendar_sync_logs TO service_role;
