-- ============================================================================
-- Migration 075: Meta Travel Catalogs V1.1 Production Hardening
-- Additive migration: publication approvals, batch handle tracking,
-- account/catalog pause flags, and explicit SELECT/INSERT/UPDATE/DELETE RLS.
-- ============================================================================

-- 1. Add V1.1 runtime control columns to meta_travel_catalogs
ALTER TABLE meta_travel_catalogs
  ADD COLUMN IF NOT EXISTS sync_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS account_sync_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS feature_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Add batch handle & approval reference to meta_travel_sync_jobs
ALTER TABLE meta_travel_sync_jobs
  ADD COLUMN IF NOT EXISTS batch_handle TEXT,
  ADD COLUMN IF NOT EXISTS approval_id UUID,
  ADD COLUMN IF NOT EXISTS payload_hash TEXT;

-- 3. Create explicit publication approvals table with immutable payload hash & expiration
CREATE TABLE IF NOT EXISTS meta_travel_publication_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  catalog_id UUID NOT NULL REFERENCES meta_travel_catalogs(id) ON DELETE CASCADE,
  meta_catalog_id TEXT NOT NULL,
  vertical TEXT NOT NULL CHECK (vertical IN ('flights', 'destinations', 'hotels')),
  inventory_ids UUID[] NOT NULL DEFAULT '{}',
  payload_hash TEXT NOT NULL,
  item_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'expired')),
  requested_by UUID REFERENCES auth.users(id),
  approved_by UUID REFERENCES auth.users(id),
  approved_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  executed_at TIMESTAMPTZ,
  execution_result JSONB DEFAULT '{}'::jsonb,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meta_travel_approvals_account_status
  ON meta_travel_publication_approvals(account_id, status, expires_at DESC);

ALTER TABLE meta_travel_publication_approvals ENABLE ROW LEVEL SECURITY;

-- 4. Replace broad FOR ALL policies with explicit SELECT/INSERT/UPDATE/DELETE policies
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'meta_travel_catalogs',
    'meta_travel_inventory',
    'meta_travel_feeds',
    'meta_travel_sync_jobs',
    'meta_travel_audit_logs',
    'meta_travel_publication_approvals'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%s_account_isolation" ON %I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_select_policy" ON %I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_insert_policy" ON %I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_update_policy" ON %I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_delete_policy" ON %I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY "%s_select_policy" ON %I FOR SELECT USING (public.is_account_member(account_id, ''viewer''));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_insert_policy" ON %I FOR INSERT WITH CHECK (public.is_account_member(account_id, ''admin''));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_update_policy" ON %I FOR UPDATE USING (public.is_account_member(account_id, ''admin'')) WITH CHECK (public.is_account_member(account_id, ''admin''));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_delete_policy" ON %I FOR DELETE USING (public.is_account_member(account_id, ''admin''));',
      tbl, tbl
    );
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.meta_travel_catalogs,
  public.meta_travel_inventory,
  public.meta_travel_feeds,
  public.meta_travel_sync_jobs,
  public.meta_travel_audit_logs,
  public.meta_travel_publication_approvals
TO authenticated, service_role;
