-- ============================================================
-- 065_perisclaw_missions_and_approvals.sql
--
-- Perisclaw-inspired WhatsApp Missions & Approval-Before-Send Queue:
--   1. whatsapp_missions: multi-step goal tracking with follow-up cadence,
--      miss counters, escalation, and approval-before-send safety.
--   2. whatsapp_mission_drafts: pending outbound WhatsApp drafts waiting
--      for human approval before sending.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS whatsapp_missions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  goal_prompt TEXT NOT NULL,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN (
      'active',
      'waiting_reply',
      'needs_approval',
      'escalated',
      'completed',
      'paused'
    )),
  follow_up_interval_hours INTEGER NOT NULL DEFAULT 24,
  max_misses INTEGER NOT NULL DEFAULT 2,
  miss_count INTEGER NOT NULL DEFAULT 0,
  require_approval BOOLEAN NOT NULL DEFAULT TRUE,
  next_check_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_action_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_missions_account_status
  ON whatsapp_missions(account_id, status, next_check_at ASC);

ALTER TABLE whatsapp_missions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_missions_select ON whatsapp_missions;
CREATE POLICY whatsapp_missions_select ON whatsapp_missions FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS whatsapp_missions_insert ON whatsapp_missions;
CREATE POLICY whatsapp_missions_insert ON whatsapp_missions FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS whatsapp_missions_update ON whatsapp_missions;
CREATE POLICY whatsapp_missions_update ON whatsapp_missions FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS whatsapp_missions_delete ON whatsapp_missions;
CREATE POLICY whatsapp_missions_delete ON whatsapp_missions FOR DELETE
  USING (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON whatsapp_missions;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON whatsapp_missions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 2. Approval-before-send drafts queue
CREATE TABLE IF NOT EXISTS whatsapp_mission_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  mission_id UUID NOT NULL REFERENCES whatsapp_missions(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  draft_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved_sent', 'rejected')),
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_mission_drafts_account_pending
  ON whatsapp_mission_drafts(account_id, status, created_at DESC);

ALTER TABLE whatsapp_mission_drafts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_mission_drafts_select ON whatsapp_mission_drafts;
CREATE POLICY whatsapp_mission_drafts_select ON whatsapp_mission_drafts FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS whatsapp_mission_drafts_insert ON whatsapp_mission_drafts;
CREATE POLICY whatsapp_mission_drafts_insert ON whatsapp_mission_drafts FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS whatsapp_mission_drafts_update ON whatsapp_mission_drafts;
CREATE POLICY whatsapp_mission_drafts_update ON whatsapp_mission_drafts FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS whatsapp_mission_drafts_delete ON whatsapp_mission_drafts;
CREATE POLICY whatsapp_mission_drafts_delete ON whatsapp_mission_drafts FOR DELETE
  USING (is_account_member(account_id, 'agent'));
