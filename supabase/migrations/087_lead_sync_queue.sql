-- ============================================================
-- Migration 087: Live Lead Sync Queue (LinkedIn & Google Maps)
-- ============================================================
-- Stores scraped lead batches pushed from the Chrome Extension
-- or Bookmarklet so the CRM Lead Finder receives them live.
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS lead_sync_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'extension',
  page_url TEXT,
  query_label TEXT,
  leads JSONB NOT NULL DEFAULT '[]'::jsonb,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_sync_queue_account_created
  ON lead_sync_queue(account_id, created_at DESC);

ALTER TABLE lead_sync_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Account members can manage lead sync queue" ON lead_sync_queue;
CREATE POLICY "Account members can manage lead sync queue"
  ON lead_sync_queue
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.user_id = auth.uid()
        AND profiles.account_id = lead_sync_queue.account_id
    )
  );
