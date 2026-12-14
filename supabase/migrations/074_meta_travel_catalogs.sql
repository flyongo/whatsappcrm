-- 074_meta_travel_catalogs.sql
-- Additive, backward-compatible schema for Multi-Catalog Meta Travel Inventory Management
-- (Flights, Destinations, Hotels) — strictly separate from legacy whatsapp_config.catalog_id.

CREATE TABLE IF NOT EXISTS public.meta_travel_catalogs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  catalog_id text NOT NULL,
  name text NOT NULL,
  vertical text NOT NULL CHECK (vertical IN ('flights', 'destinations', 'hotels')),
  business_id text NOT NULL DEFAULT '1054383163296505',
  app_id text NOT NULL DEFAULT '1696046812108402',
  credential_ref text NOT NULL DEFAULT 'whatsapp_config_token',
  connectivity_status text NOT NULL DEFAULT 'unknown',
  read_verified boolean NOT NULL DEFAULT false,
  write_verified boolean NOT NULL DEFAULT false,
  inventory_count integer NOT NULL DEFAULT 0,
  feed_count integer NOT NULL DEFAULT 0,
  sync_enabled boolean NOT NULL DEFAULT true,
  require_publication_approval boolean NOT NULL DEFAULT true,
  freshness_limit_hours integer NOT NULL DEFAULT 24,
  last_verified_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, catalog_id)
);

CREATE TABLE IF NOT EXISTS public.meta_travel_inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  catalog_ref uuid NOT NULL REFERENCES public.meta_travel_catalogs(id) ON DELETE CASCADE,
  vertical text NOT NULL CHECK (vertical IN ('flights', 'destinations', 'hotels')),
  external_item_id text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'quarantined', 'published', 'expired')),
  price_amount numeric(12, 2),
  currency text NOT NULL DEFAULT 'INR',
  available boolean NOT NULL DEFAULT true,
  valid_until timestamptz,
  last_price_verified_at timestamptz,
  booking_url text,
  supplier_ref text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  meta_mapped_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, vertical, external_item_id)
);

CREATE TABLE IF NOT EXISTS public.meta_travel_feeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  catalog_ref uuid NOT NULL REFERENCES public.meta_travel_catalogs(id) ON DELETE CASCADE,
  name text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('csv', 'xml', 'json_api', 'manual')),
  source_url text,
  schedule_cron text,
  is_active boolean NOT NULL DEFAULT true,
  last_run_at timestamptz,
  last_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.meta_travel_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  catalog_ref uuid NOT NULL REFERENCES public.meta_travel_catalogs(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'dry_run' CHECK (mode IN ('dry_run', 'incremental', 'full')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'paused', 'completed', 'failed', 'stopped')),
  total_items integer NOT NULL DEFAULT 0,
  processed_items integer NOT NULL DEFAULT 0,
  succeeded_items integer NOT NULL DEFAULT 0,
  failed_items integer NOT NULL DEFAULT 0,
  error_summary text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.meta_travel_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  catalog_ref uuid REFERENCES public.meta_travel_catalogs(id) ON DELETE SET NULL,
  actor_user_id uuid,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meta_travel_inventory_acct_vert
  ON public.meta_travel_inventory (account_id, vertical, status);
CREATE INDEX IF NOT EXISTS idx_meta_travel_jobs_acct
  ON public.meta_travel_sync_jobs (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meta_travel_audit_acct
  ON public.meta_travel_audit_logs (account_id, created_at DESC);

ALTER TABLE public.meta_travel_catalogs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_travel_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_travel_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_travel_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_travel_audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meta_travel_catalogs' AND policyname = 'meta_travel_catalogs_account_isolation') THEN
    CREATE POLICY meta_travel_catalogs_account_isolation ON public.meta_travel_catalogs
      USING (public.is_account_member(account_id, 'viewer'))
      WITH CHECK (public.is_account_member(account_id, 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meta_travel_inventory' AND policyname = 'meta_travel_inventory_account_isolation') THEN
    CREATE POLICY meta_travel_inventory_account_isolation ON public.meta_travel_inventory
      USING (public.is_account_member(account_id, 'viewer'))
      WITH CHECK (public.is_account_member(account_id, 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meta_travel_feeds' AND policyname = 'meta_travel_feeds_account_isolation') THEN
    CREATE POLICY meta_travel_feeds_account_isolation ON public.meta_travel_feeds
      USING (public.is_account_member(account_id, 'viewer'))
      WITH CHECK (public.is_account_member(account_id, 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meta_travel_sync_jobs' AND policyname = 'meta_travel_sync_jobs_account_isolation') THEN
    CREATE POLICY meta_travel_sync_jobs_account_isolation ON public.meta_travel_sync_jobs
      USING (public.is_account_member(account_id, 'viewer'))
      WITH CHECK (public.is_account_member(account_id, 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'meta_travel_audit_logs' AND policyname = 'meta_travel_audit_logs_account_isolation') THEN
    CREATE POLICY meta_travel_audit_logs_account_isolation ON public.meta_travel_audit_logs
      USING (public.is_account_member(account_id, 'viewer'))
      WITH CHECK (public.is_account_member(account_id, 'admin'));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.meta_travel_catalogs,
  public.meta_travel_inventory,
  public.meta_travel_feeds,
  public.meta_travel_sync_jobs,
  public.meta_travel_audit_logs
TO authenticated, service_role;
