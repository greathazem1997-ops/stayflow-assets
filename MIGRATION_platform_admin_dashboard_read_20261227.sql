-- Platform Management live dashboard: read-only cross-platform access.
-- Applied to Production project lgqqdtbctaabhvokztmh on 2026-12-27.
-- ADR-001: explicit active Platform Admin check; no writes and no public access.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'properties','reservations','booking_core','payments',
    'reservation_service_fee_transactions','subscriptions','marketplace_listings'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname='public' AND tablename=t
        AND policyname = t || '_platform_admin_dashboard_read'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.is_active IS TRUE AND p.is_platform_admin IS TRUE))',
        t || '_platform_admin_dashboard_read', t
      );
    END IF;
  END LOOP;
END $$;
