-- ============================================================
-- Migration 078: Least-Privilege Table & Sequence Grants
-- Ensures all public-schema tables and sequences created in
-- earlier migrations have explicit authenticated and service_role
-- privileges on fresh local/CI PostgreSQL bootstraps without
-- granting any privileges to anon.
-- ============================================================

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated, service_role;', r.tablename);
  END LOOP;
END $$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
