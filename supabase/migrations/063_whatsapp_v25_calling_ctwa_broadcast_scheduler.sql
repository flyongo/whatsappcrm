-- ============================================================
-- 063_whatsapp_v25_calling_ctwa_broadcast_scheduler.sql
--
-- 1. Opt-out / DND compliance, Click-to-WhatsApp Ad (CTWA) referral
--    attribution, and broadcast frequency capping on contacts &
--    conversations.
-- 2. WhatsApp Business Calling API call logs & WebRTC signaling
--    sessions (`whatsapp_calls`) with Realtime enabled.
-- 3. Template extensions for Carousel cards & Limited-Time Offers (LTO).
-- 4. Enterprise Broadcast enhancements: throttling, frequency cap,
--    media/button overrides, retargeting lineage, conversion ROI, and
--    per-recipient vars (`broadcast_recipients.recipient_vars`).
-- 5. Travel & Tour scheduled automation settings & reminder tracking
--    (`travel_scheduler_settings` + reminder columns on `travel_bookings`).
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- 1. Contacts: Opt-out, CTWA attribution & frequency cap
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS opted_out BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS opted_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS opt_out_reason TEXT,
  ADD COLUMN IF NOT EXISTS marketing_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS ctwa_clid TEXT,
  ADD COLUMN IF NOT EXISTS ctwa_source_id TEXT,
  ADD COLUMN IF NOT EXISTS ctwa_source_url TEXT,
  ADD COLUMN IF NOT EXISTS ctwa_headline TEXT,
  ADD COLUMN IF NOT EXISTS ctwa_media_url TEXT,
  ADD COLUMN IF NOT EXISTS last_broadcast_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_contacts_account_opted_out
  ON contacts(account_id, opted_out);

CREATE INDEX IF NOT EXISTS idx_contacts_account_ctwa_clid
  ON contacts(account_id, ctwa_clid)
  WHERE ctwa_clid IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_account_last_broadcast
  ON contacts(account_id, last_broadcast_at)
  WHERE last_broadcast_at IS NOT NULL;

-- 2. Conversations: CTWA ad attribution
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ctwa_clid TEXT,
  ADD COLUMN IF NOT EXISTS ctwa_source_id TEXT,
  ADD COLUMN IF NOT EXISTS ctwa_headline TEXT;

-- 3. Message templates: Carousel cards & Limited-Time Offer metadata
ALTER TABLE message_templates
  ADD COLUMN IF NOT EXISTS carousel_cards JSONB,
  ADD COLUMN IF NOT EXISTS limited_time_offer JSONB;

-- 4. WhatsApp Business Calling API sessions & call logs
CREATE TABLE IF NOT EXISTS whatsapp_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  handled_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  call_id TEXT NOT NULL UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  status TEXT NOT NULL DEFAULT 'ringing'
    CHECK (status IN (
      'ringing',
      'pre_accepted',
      'connected',
      'rejected',
      'missed',
      'ended',
      'failed'
    )),
  from_number TEXT,
  to_number TEXT,
  offer_sdp TEXT,
  answer_sdp TEXT,
  duration_seconds INTEGER,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_calls_account_created
  ON whatsapp_calls(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_calls_conversation
  ON whatsapp_calls(conversation_id, created_at DESC);

ALTER TABLE whatsapp_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_calls_select ON whatsapp_calls;
CREATE POLICY whatsapp_calls_select ON whatsapp_calls FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS whatsapp_calls_insert ON whatsapp_calls;
CREATE POLICY whatsapp_calls_insert ON whatsapp_calls FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS whatsapp_calls_update ON whatsapp_calls;
CREATE POLICY whatsapp_calls_update ON whatsapp_calls FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS whatsapp_calls_delete ON whatsapp_calls;
CREATE POLICY whatsapp_calls_delete ON whatsapp_calls FOR DELETE
  USING (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON whatsapp_calls;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON whatsapp_calls
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.whatsapp_calls;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 5. Enterprise Broadcast columns
ALTER TABLE broadcasts
  ADD COLUMN IF NOT EXISTS send_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS media_header_url TEXT,
  ADD COLUMN IF NOT EXISTS cta_button_params JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS retarget_from_broadcast_id UUID REFERENCES broadcasts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS retarget_segment TEXT,
  ADD COLUMN IF NOT EXISTS conversions_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS conversion_revenue NUMERIC(12,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_broadcasts_scheduled_due
  ON broadcasts(status, scheduled_at)
  WHERE status = 'scheduled';

ALTER TABLE broadcast_recipients
  ADD COLUMN IF NOT EXISTS recipient_vars JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS clicked_at TIMESTAMPTZ;

-- 6. Travel Bookings: attribution & automated lifecycle reminder timestamps
ALTER TABLE travel_bookings
  ADD COLUMN IF NOT EXISTS ctwa_clid TEXT,
  ADD COLUMN IF NOT EXISTS broadcast_id UUID REFERENCES broadcasts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quote_followup_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pre_departure_reminder_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS post_trip_csat_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS csat_rating SMALLINT CHECK (csat_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS csat_feedback TEXT;

-- 7. Travel & Tour Scheduled Automation Settings per account
CREATE TABLE IF NOT EXISTS travel_scheduler_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  quote_followup_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  quote_followup_hours INTEGER NOT NULL DEFAULT 6,
  pre_departure_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  pre_departure_hours INTEGER NOT NULL DEFAULT 24,
  post_trip_csat_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  post_trip_csat_hours INTEGER NOT NULL DEFAULT 24,
  include_negotiation_nudge BOOLEAN NOT NULL DEFAULT TRUE,
  google_review_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE travel_scheduler_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS travel_scheduler_settings_select ON travel_scheduler_settings;
CREATE POLICY travel_scheduler_settings_select ON travel_scheduler_settings FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS travel_scheduler_settings_insert ON travel_scheduler_settings;
CREATE POLICY travel_scheduler_settings_insert ON travel_scheduler_settings FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS travel_scheduler_settings_update ON travel_scheduler_settings;
CREATE POLICY travel_scheduler_settings_update ON travel_scheduler_settings FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON travel_scheduler_settings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON travel_scheduler_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
