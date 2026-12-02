-- ============================================================
-- 067_aisensy_premium_features.sql
--
-- Adds complete AiSensy PRO + PREMIUM + AI + NEW feature parity:
--   1. Workspace Opt-in Management, Live Chat Compliance (Read Receipts PRO,
--      Typing Indicators, Auto-Resolve, Working Hours IST, Welcome/Off-Hours,
--      Number Masking PREMIUM), Campaign Auto-Pause/Resume & Retry PRO,
--      and WhatsApp Pay India config on `accounts`.
--   2. `opt_consent_events` audit ledger + PREMIUM downloadable reports.
--   3. `contact_segments` & `contact_lists` + `contact_list_members`.
--   4. `tags` extensions (`category`, `track_customer_journey`,
--      `auto_tag_first_message`, `match_keywords`) & `quick_replies.is_favourite`.
--   5. `message_templates.ttl_seconds` (PREMIUM TTL) & `template_ai_prompts`.
--   6. `broadcasts` AI Campaign Agent (`campaign_kind`, `agent_goal`,
--      `ab_variants`, `winning_variant_index`, `followup_config`,
--      `retry_count`, `allow_duplicate_contacts` PREMIUM) + `tracked_links`
--      & `tracked_link_clicks` (Click & Carousel Click Tracking PRO).
--   7. `ads_campaigns` (CTWA, WhatsApp Status Ads NEW, Lead Form Ads,
--      Multiple Meta-Ad Chatflow Triggers PREMIUM) & `conversation_credit_logs`.
--   8. Flow Builder PRO extensions (`delay`, `set_attribute`, `meta_capi`,
--      `request_intervention` nodes + `ad_referral`, `ai_keywords` triggers
--      + `flow_runs.resume_at` for Delay / Timeout resumption).
-- ============================================================

-- 1. Workspace settings JSONB columns on accounts
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS optin_settings JSONB NOT NULL DEFAULT '{
    "api_campaign_opt_out": true,
    "opt_out_keywords": ["STOP", "STOPALL", "UNSUBSCRIBE", "OPTOUT", "DND"],
    "opt_out_reply_enabled": true,
    "opt_out_reply_text": "You have been unsubscribed from promotional messages. Reply START anytime to opt back in.",
    "opt_in_keywords": ["START", "ALLOW", "YES", "SUBSCRIBE", "OPTIN"],
    "opt_in_reply_enabled": true,
    "opt_in_reply_text": "Thank you! You are now opted in to receive WhatsApp updates from us."
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS chat_settings JSONB NOT NULL DEFAULT '{
    "auto_resolve_enabled": false,
    "auto_resolve_hours": 24,
    "manage_read_receipts": true,
    "show_typing_indicators": true,
    "number_masking_for_agents": false,
    "welcome_message_enabled": false,
    "welcome_message_text": "Namaste! Welcome to FLYONGO. How can we help with your trip today?",
    "off_hours_message_enabled": false,
    "off_hours_message_text": "Thanks for messaging FLYONGO! Our travel desk is currently offline. We will reply first thing during business hours.",
    "working_hours": {
      "timezone": "Asia/Kolkata",
      "mon": { "open": true, "start": "09:30", "end": "19:30" },
      "tue": { "open": true, "start": "09:30", "end": "19:30" },
      "wed": { "open": true, "start": "09:30", "end": "19:30" },
      "thu": { "open": true, "start": "09:30", "end": "19:30" },
      "fri": { "open": true, "start": "09:30", "end": "19:30" },
      "sat": { "open": true, "start": "10:00", "end": "18:00" },
      "sun": { "open": false, "start": "10:00", "end": "16:00" }
    }
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS campaign_settings JSONB NOT NULL DEFAULT '{
    "auto_pause_on_utility_to_marketing": true,
    "auto_resume_on_marketing_to_utility": true,
    "auto_retry_failed_messages": true,
    "auto_retry_max_attempts": 2,
    "paused_template_names": []
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS wa_pay_config JSONB NOT NULL DEFAULT '{
    "enabled": false,
    "payment_configuration_id": "",
    "gateway": "upi",
    "zero_fee_india": true,
    "order_confirmation_text": "Thank you! Your WhatsApp Pay order of ₹{{amount}} is confirmed."
  }'::jsonb;

-- 2. Opt-in / Opt-out consent audit log (Download Report PREMIUM)
CREATE TABLE IF NOT EXISTS public.opt_consent_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  contact_name TEXT,
  action TEXT NOT NULL CHECK (action IN ('opt_in', 'opt_out')),
  keyword TEXT,
  source TEXT NOT NULL DEFAULT 'inbound'
    CHECK (source IN ('inbound', 'manual', 'import', 'api')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opt_consent_events_account_date
  ON public.opt_consent_events(account_id, created_at DESC);

ALTER TABLE public.opt_consent_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS opt_consent_events_select ON public.opt_consent_events;
CREATE POLICY opt_consent_events_select ON public.opt_consent_events FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS opt_consent_events_insert ON public.opt_consent_events;
CREATE POLICY opt_consent_events_insert ON public.opt_consent_events FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 3. Saved Contact Segments & Static Lists
CREATE TABLE IF NOT EXISTS public.contact_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  filter_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contact_segments_account
  ON public.contact_segments(account_id, created_at DESC);

ALTER TABLE public.contact_segments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_segments_select ON public.contact_segments;
CREATE POLICY contact_segments_select ON public.contact_segments FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS contact_segments_write ON public.contact_segments;
CREATE POLICY contact_segments_write ON public.contact_segments FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.contact_segments;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.contact_segments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.contact_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contact_lists_account
  ON public.contact_lists(account_id, created_at DESC);

ALTER TABLE public.contact_lists ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_lists_select ON public.contact_lists;
CREATE POLICY contact_lists_select ON public.contact_lists FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS contact_lists_write ON public.contact_lists;
CREATE POLICY contact_lists_write ON public.contact_lists FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.contact_lists;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.contact_lists
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.contact_list_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id UUID NOT NULL REFERENCES public.contact_lists(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (list_id, contact_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_list_members_list
  ON public.contact_list_members(list_id);

CREATE INDEX IF NOT EXISTS idx_contact_list_members_contact
  ON public.contact_list_members(contact_id);

ALTER TABLE public.contact_list_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_list_members_all ON public.contact_list_members;
CREATE POLICY contact_list_members_all ON public.contact_list_members FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.contact_lists l
    WHERE l.id = contact_list_members.list_id
      AND is_account_member(l.account_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.contact_lists l
    WHERE l.id = contact_list_members.list_id
      AND is_account_member(l.account_id, 'agent')
  ));

-- 4. Tags (Category, Customer Journey, First-Message Auto-Tag) & Quick Replies Favourite
ALTER TABLE public.tags
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS track_customer_journey BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS auto_tag_first_message BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS match_keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE public.quick_replies
  ADD COLUMN IF NOT EXISTS is_favourite BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Message Templates TTL (PREMIUM) & Template AI Prompt History
ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS ttl_seconds INTEGER;

CREATE TABLE IF NOT EXISTS public.template_ai_prompts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  prompt TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Marketing',
  language TEXT NOT NULL DEFAULT 'en',
  style TEXT NOT NULL DEFAULT 'normal',
  optimize_for TEXT NOT NULL DEFAULT 'click_rate',
  generated_body TEXT,
  ai_score INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_template_ai_prompts_account
  ON public.template_ai_prompts(account_id, created_at DESC);

ALTER TABLE public.template_ai_prompts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS template_ai_prompts_select ON public.template_ai_prompts;
CREATE POLICY template_ai_prompts_select ON public.template_ai_prompts FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS template_ai_prompts_write ON public.template_ai_prompts;
CREATE POLICY template_ai_prompts_write ON public.template_ai_prompts FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 6. AI Campaign Agent, Auto-Retry & Click Tracking
ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS campaign_kind TEXT NOT NULL DEFAULT 'broadcast'
    CHECK (campaign_kind IN ('broadcast', 'campaign_agent', 'api', 'scheduled')),
  ADD COLUMN IF NOT EXISTS agent_goal TEXT,
  ADD COLUMN IF NOT EXISTS followup_config JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ab_variants JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS winning_variant_index INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS allow_duplicate_contacts BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS paused_reason TEXT,
  ADD COLUMN IF NOT EXISTS clicks_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.broadcast_recipients
  ADD COLUMN IF NOT EXISTS variant_index INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retry_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_retry_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.tracked_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  broadcast_id UUID REFERENCES public.broadcasts(id) ON DELETE CASCADE,
  short_code TEXT NOT NULL UNIQUE,
  target_url TEXT NOT NULL,
  label TEXT,
  card_index INTEGER,
  clicks_count INTEGER NOT NULL DEFAULT 0,
  unique_clicks_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tracked_links_account_broadcast
  ON public.tracked_links(account_id, broadcast_id);

ALTER TABLE public.tracked_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tracked_links_select ON public.tracked_links;
CREATE POLICY tracked_links_select ON public.tracked_links FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS tracked_links_write ON public.tracked_links;
CREATE POLICY tracked_links_write ON public.tracked_links FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

CREATE TABLE IF NOT EXISTS public.tracked_link_clicks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tracked_link_id UUID NOT NULL REFERENCES public.tracked_links(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  broadcast_id UUID REFERENCES public.broadcasts(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  user_agent TEXT,
  clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tracked_link_clicks_link
  ON public.tracked_link_clicks(tracked_link_id, clicked_at DESC);

ALTER TABLE public.tracked_link_clicks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tracked_link_clicks_select ON public.tracked_link_clicks;
CREATE POLICY tracked_link_clicks_select ON public.tracked_link_clicks FOR SELECT
  USING (is_account_member(account_id));

-- 7. Ads Manager, AI Ads Agent & Multiple Meta-Ad Chatflow Triggers (PREMIUM)
CREATE TABLE IF NOT EXISTS public.ads_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  ad_type TEXT NOT NULL DEFAULT 'click_to_whatsapp'
    CHECK (ad_type IN ('click_to_whatsapp', 'whatsapp_status', 'lead_form', 'website_to_whatsapp')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'completed')),
  meta_ad_id TEXT,
  website_url TEXT,
  target_audience TEXT,
  headline TEXT,
  primary_text TEXT,
  cta_label TEXT DEFAULT 'Send WhatsApp Message',
  media_type TEXT DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  aspect_ratio TEXT DEFAULT '3:4',
  image_prompt TEXT,
  trigger_flow_id UUID REFERENCES public.flows(id) ON DELETE SET NULL,
  trigger_agent_id UUID REFERENCES public.ai_sales_agents(id) ON DELETE SET NULL,
  daily_budget_inr NUMERIC(12,2) NOT NULL DEFAULT 500,
  spend_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  leads_count INTEGER NOT NULL DEFAULT 0,
  conversions_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ads_campaigns_account
  ON public.ads_campaigns(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ads_campaigns_meta_ad_id
  ON public.ads_campaigns(account_id, meta_ad_id)
  WHERE meta_ad_id IS NOT NULL;

ALTER TABLE public.ads_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ads_campaigns_select ON public.ads_campaigns;
CREATE POLICY ads_campaigns_select ON public.ads_campaigns FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ads_campaigns_write ON public.ads_campaigns;
CREATE POLICY ads_campaigns_write ON public.ads_campaigns FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.ads_campaigns;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.ads_campaigns
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 8. Conversation Credit & Cost Usage Ledger (INR)
CREATE TABLE IF NOT EXISTS public.conversation_credit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  broadcast_id UUID REFERENCES public.broadcasts(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('MC', 'MLC', 'UC', 'AC', 'SC', 'SC_FREE', 'WA_PAY')),
  direction TEXT NOT NULL DEFAULT 'BIC' CHECK (direction IN ('BIC', 'UIC')),
  country_code TEXT NOT NULL DEFAULT 'IN',
  cost_inr NUMERIC(10,4) NOT NULL DEFAULT 0,
  wamid TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_logs_account_date
  ON public.conversation_credit_logs(account_id, created_at DESC);

ALTER TABLE public.conversation_credit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS credit_logs_select ON public.conversation_credit_logs;
CREATE POLICY credit_logs_select ON public.conversation_credit_logs FOR SELECT
  USING (is_account_member(account_id));

-- 9. Flow Builder PRO extensions (`delay`, `set_attribute`, `meta_capi`, `request_intervention`, `ad_referral`, `ai_keywords`)
ALTER TABLE public.flows
  DROP CONSTRAINT IF EXISTS flows_trigger_type_check;

ALTER TABLE public.flows
  ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword',
    'first_inbound_message',
    'manual',
    'ad_referral',
    'ai_keywords'
  ));

ALTER TABLE public.flow_nodes
  DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;

ALTER TABLE public.flow_nodes
  ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start',
    'send_buttons',
    'send_list',
    'send_message',
    'send_media',
    'collect_input',
    'condition',
    'set_tag',
    'set_attribute',
    'delay',
    'meta_capi',
    'request_intervention',
    'handoff',
    'http_fetch',
    'flight_search',
    'negotiate_fare',
    'tour_catalog',
    'create_payment_booking',
    'end'
  ));

ALTER TABLE public.flow_runs
  ADD COLUMN IF NOT EXISTS resume_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pending_next_node_key TEXT,
  ADD COLUMN IF NOT EXISTS timeout_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS timeout_next_node_key TEXT;

CREATE INDEX IF NOT EXISTS idx_flow_runs_resume_due
  ON public.flow_runs(resume_at)
  WHERE status = 'active' AND resume_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_flow_runs_timeout_due
  ON public.flow_runs(timeout_at)
  WHERE status = 'active' AND timeout_at IS NOT NULL;
