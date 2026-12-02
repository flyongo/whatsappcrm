-- ============================================================
-- 069_interakt_ultra_suite.sql
--
-- Interakt Ultra-Advanced Omnichannel & Commerce Suite:
--   1. WhatsApp Commerce Suite:
--      - `commerce_settings` (Meta Catalog ID, Auto-Checkout Bot,
--        Pincode city assist, CoD / Online payment config)
--      - `commerce_products` (Catalog items, INR pricing, stock, SKU)
--      - `commerce_orders` (WhatsApp Cart -> Order -> CoD/Prepaid
--        -> Fulfillment & Tracking)
--   2. Native WhatsApp Forms (`wa_forms`, `wa_form_submissions`) &
--      Interaktive FAQ Lists (`interaktive_lists`)
--   3. Sales CRM Tasks (`crm_tasks`), Sub-Teams (`workspace_teams`,
--      `workspace_team_members`), Granular Role Permissions &
--      PII Masking (`accounts.role_permissions`), Advanced Routing
--      (`accounts.routing_settings`), Delayed Response & Multi-Channel
--      Fallback (`accounts.fallback_channels`, `accounts.instagram_quickflows`)
--   4. Omnichannel Inbox Enhancements (`conversations`: channel,
--      snoozed_until, delayed_auto_reply_sent_at, ai_summary,
--      ai_sentiment, first_agent_response_at, response_time_seconds,
--      last_replied_by) + Internal Whisper Notes (`conversation_notes`)
--   5. Custom Events (`custom_events`, `custom_event_logs`),
--      Semantic AI Intent Matching (`ai_intent_rules`),
--      Voice AI Inbound Receptionist (`voice_ai_logs`)
--   6. Campaign Post-Reply Flows & SMS/RCS Fallback (`broadcasts`)
--   7. Workflow Node Extensions (`flow_nodes` + `flows`) &
--      27+ Interakt Ecosystem Connectors (`crm_connectors`)
-- ============================================================

-- 1. Commerce Settings, Products & Orders
CREATE TABLE IF NOT EXISTS public.commerce_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES public.accounts(id) ON DELETE CASCADE,
  meta_catalog_id TEXT,
  catalog_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (catalog_source IN ('manual', 'meta_catalog', 'shopify', 'woocommerce', 'google_sheets', 'csv')),
  auto_checkout_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  collect_shipping_address BOOLEAN NOT NULL DEFAULT TRUE,
  collect_email BOOLEAN NOT NULL DEFAULT FALSE,
  default_shipping_fee_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  free_shipping_threshold_inr NUMERIC(10,2) NOT NULL DEFAULT 999,
  cod_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  prepaid_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  online_payment_provider TEXT NOT NULL DEFAULT 'wa_pay'
    CHECK (online_payment_provider IN ('wa_pay', 'razorpay', 'payu', 'stripe', 'cashfree', 'upi')),
  welcome_catalog_message TEXT DEFAULT 'Browse our latest catalog below and add items directly to your WhatsApp cart!',
  order_confirmation_template TEXT,
  cod_confirmation_template TEXT,
  abandoned_cart_minutes INTEGER NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.commerce_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS commerce_settings_select ON public.commerce_settings;
CREATE POLICY commerce_settings_select ON public.commerce_settings FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS commerce_settings_write ON public.commerce_settings;
CREATE POLICY commerce_settings_write ON public.commerce_settings FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON public.commerce_settings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.commerce_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.commerce_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  retailer_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT DEFAULT 'General',
  collection_name TEXT DEFAULT 'Featured',
  price_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  sale_price_inr NUMERIC(12,2),
  currency TEXT NOT NULL DEFAULT 'INR',
  image_url TEXT,
  product_url TEXT,
  stock_qty INTEGER NOT NULL DEFAULT 100,
  in_stock BOOLEAN NOT NULL DEFAULT TRUE,
  meta_product_id TEXT,
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'meta_catalog', 'shopify', 'woocommerce', 'csv')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, retailer_id)
);

CREATE INDEX IF NOT EXISTS idx_commerce_products_account
  ON public.commerce_products(account_id, is_active, created_at DESC);

ALTER TABLE public.commerce_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS commerce_products_select ON public.commerce_products;
CREATE POLICY commerce_products_select ON public.commerce_products FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS commerce_products_write ON public.commerce_products;
CREATE POLICY commerce_products_write ON public.commerce_products FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.commerce_products;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.commerce_products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.commerce_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  order_number TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  shipping_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_inr NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_method TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_method IN ('pending', 'prepaid', 'cod', 'wa_pay', 'razorpay', 'payu', 'stripe', 'cashfree', 'upi')),
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'paid', 'cod_unverified', 'cod_confirmed', 'failed', 'refunded')),
  order_status TEXT NOT NULL DEFAULT 'cart_submitted'
    CHECK (order_status IN ('cart_submitted', 'awaiting_address', 'awaiting_payment', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
  fulfillment_status TEXT NOT NULL DEFAULT 'unfulfilled'
    CHECK (fulfillment_status IN ('unfulfilled', 'packed', 'dispatched', 'in_transit', 'delivered', 'returned')),
  shipping_name TEXT,
  shipping_phone TEXT,
  shipping_pincode TEXT,
  shipping_city TEXT,
  shipping_address TEXT,
  payment_link_url TEXT,
  tracking_number TEXT,
  notes TEXT,
  checkout_step TEXT NOT NULL DEFAULT 'idle'
    CHECK (checkout_step IN ('idle', 'awaiting_name', 'awaiting_pincode', 'awaiting_address', 'awaiting_payment_mode', 'awaiting_payment', 'completed')),
  checkout_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commerce_orders_account_date
  ON public.commerce_orders(account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commerce_orders_contact_step
  ON public.commerce_orders(account_id, contact_id, checkout_step);

ALTER TABLE public.commerce_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS commerce_orders_select ON public.commerce_orders;
CREATE POLICY commerce_orders_select ON public.commerce_orders FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS commerce_orders_write ON public.commerce_orders;
CREATE POLICY commerce_orders_write ON public.commerce_orders FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.commerce_orders;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.commerce_orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 2. Native WhatsApp Forms & Interaktive FAQ Lists
CREATE TABLE IF NOT EXISTS public.wa_forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  template_type TEXT NOT NULL DEFAULT 'default'
    CHECK (template_type IN ('default', 'purchase_interest', 'feedback', 'survey', 'support')),
  meta_flow_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  intro_text TEXT DEFAULT 'Please complete this quick form directly inside WhatsApp:',
  submit_label TEXT DEFAULT 'Submit',
  confirmation_message TEXT DEFAULT 'Thank you! We received your details and will follow up shortly.',
  schema JSONB NOT NULL DEFAULT '{"screens":[{"id":"SCREEN_1","title":"Details","fields":[]}]}'::jsonb,
  trigger_flow_id UUID REFERENCES public.flows(id) ON DELETE SET NULL,
  submissions_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_forms_account
  ON public.wa_forms(account_id, created_at DESC);

ALTER TABLE public.wa_forms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_forms_select ON public.wa_forms;
CREATE POLICY wa_forms_select ON public.wa_forms FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS wa_forms_write ON public.wa_forms;
CREATE POLICY wa_forms_write ON public.wa_forms FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.wa_forms;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.wa_forms
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.wa_form_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  form_id UUID NOT NULL REFERENCES public.wa_forms(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  responses JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_form_submissions_form
  ON public.wa_form_submissions(account_id, form_id, submitted_at DESC);

ALTER TABLE public.wa_form_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_form_submissions_select ON public.wa_form_submissions;
CREATE POLICY wa_form_submissions_select ON public.wa_form_submissions FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS wa_form_submissions_insert ON public.wa_form_submissions;
CREATE POLICY wa_form_submissions_insert ON public.wa_form_submissions FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

CREATE TABLE IF NOT EXISTS public.interaktive_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  header_text TEXT DEFAULT 'Quick Menu',
  body_text TEXT NOT NULL DEFAULT 'Please pick one of the options below:',
  footer_text TEXT DEFAULT 'Powered by FLYONGO',
  button_label TEXT NOT NULL DEFAULT 'View Options',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interaktive_lists_account
  ON public.interaktive_lists(account_id, created_at DESC);

ALTER TABLE public.interaktive_lists ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS interaktive_lists_select ON public.interaktive_lists;
CREATE POLICY interaktive_lists_select ON public.interaktive_lists FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS interaktive_lists_write ON public.interaktive_lists;
CREATE POLICY interaktive_lists_write ON public.interaktive_lists FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.interaktive_lists;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.interaktive_lists
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 3. Sales CRM Tasks
CREATE TABLE IF NOT EXISTS public.crm_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  due_at TIMESTAMPTZ,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'completed', 'cancelled')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_tasks_account_due
  ON public.crm_tasks(account_id, status, due_at ASC NULLS LAST);

ALTER TABLE public.crm_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_tasks_select ON public.crm_tasks;
CREATE POLICY crm_tasks_select ON public.crm_tasks FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS crm_tasks_write ON public.crm_tasks;
CREATE POLICY crm_tasks_write ON public.crm_tasks FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.crm_tasks;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.crm_tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 4. Sub-Teams, Role Permissions, Routing & Multi-Channel Fallback
CREATE TABLE IF NOT EXISTS public.workspace_teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  lead_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_teams_account
  ON public.workspace_teams(account_id, created_at DESC);

ALTER TABLE public.workspace_teams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_teams_select ON public.workspace_teams;
CREATE POLICY workspace_teams_select ON public.workspace_teams FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS workspace_teams_write ON public.workspace_teams;
CREATE POLICY workspace_teams_write ON public.workspace_teams FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON public.workspace_teams;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.workspace_teams
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.workspace_team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.workspace_teams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('lead', 'member')),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (team_id, user_id)
);

ALTER TABLE public.workspace_team_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_team_members_all ON public.workspace_team_members;
CREATE POLICY workspace_team_members_all ON public.workspace_team_members FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.workspace_teams t
    WHERE t.id = workspace_team_members.team_id
      AND is_account_member(t.account_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.workspace_teams t
    WHERE t.id = workspace_team_members.team_id
      AND is_account_member(t.account_id, 'admin')
  ));

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS role_permissions JSONB NOT NULL DEFAULT '{
    "agent": {
      "hide_phone_number": false,
      "hide_custom_fields": false,
      "can_manage_commerce": true,
      "can_manage_campaigns": true,
      "can_manage_workflows": false,
      "can_view_analytics": true,
      "can_export_data": false
    },
    "viewer": {
      "hide_phone_number": true,
      "hide_custom_fields": true,
      "can_manage_commerce": false,
      "can_manage_campaigns": false,
      "can_manage_workflows": false,
      "can_view_analytics": true,
      "can_export_data": false
    }
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS routing_settings JSONB NOT NULL DEFAULT '{
    "enabled": true,
    "strategy": "round_robin",
    "online_only": false,
    "reopen_reassign": true,
    "custom_rules": []
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS fallback_channels JSONB NOT NULL DEFAULT '{
    "rcs_enabled": false,
    "rcs_provider": "custom_webhook",
    "rcs_webhook_url": "",
    "sms_enabled": false,
    "sms_provider": "msg91",
    "sms_sender_id": "",
    "sms_webhook_url": "",
    "sms_api_key": ""
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS instagram_quickflows JSONB NOT NULL DEFAULT '{
    "enabled": false,
    "page_name": "",
    "ig_business_id": "",
    "price_please_enabled": false,
    "price_please_keywords": ["pp", "price", "cost", "rate"],
    "price_please_reply": "Hi! Thanks for asking — check out the full price & itinerary in your DM!",
    "giveaway_enabled": false,
    "giveaway_keywords": ["giveaway", "join", "win"],
    "giveaway_reply": "Awesome! You are entered into our giveaway. Reply with your WhatsApp number for updates!",
    "leadgen_enabled": false,
    "leadgen_keywords": ["info", "details", "book", "quote"],
    "leadgen_reply": "Hey! Drop your preferred travel date & city and our team will send a tailored quote.",
    "story_reply_enabled": false,
    "story_reply_text": "Thanks for reacting to our story! How can we help you today?"
  }'::jsonb;

-- Widen member_presence status to support online | away | offline
DO $$
DECLARE
  con_name TEXT;
BEGIN
  SELECT conname INTO con_name
  FROM pg_constraint
  WHERE conrelid = 'public.member_presence'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%status%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.member_presence DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE public.member_presence
  ADD CONSTRAINT member_presence_status_check
  CHECK (status IN ('online', 'away', 'offline'));

-- 5. Omnichannel Inbox Enhancements & Whisper Notes
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp'
    CHECK (channel IN ('whatsapp', 'instagram', 'rcs', 'sms')),
  ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delayed_auto_reply_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ai_summary TEXT,
  ADD COLUMN IF NOT EXISTS ai_sentiment TEXT
    CHECK (ai_sentiment IS NULL OR ai_sentiment IN ('positive', 'neutral', 'negative', 'urgent')),
  ADD COLUMN IF NOT EXISTS first_agent_response_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS response_time_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS last_replied_by TEXT NOT NULL DEFAULT 'none'
    CHECK (last_replied_by IN ('none', 'customer', 'agent', 'bot', 'ai'));

CREATE INDEX IF NOT EXISTS idx_conversations_account_channel
  ON public.conversations(account_id, channel, status);

CREATE TABLE IF NOT EXISTS public.conversation_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  author_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name TEXT,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversation_notes_conv
  ON public.conversation_notes(conversation_id, created_at DESC);

ALTER TABLE public.conversation_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS conversation_notes_select ON public.conversation_notes;
CREATE POLICY conversation_notes_select ON public.conversation_notes FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS conversation_notes_write ON public.conversation_notes;
CREATE POLICY conversation_notes_write ON public.conversation_notes FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 6. Custom Events, Semantic AI Intent Matching & Voice AI Inbound Receptionist
CREATE TABLE IF NOT EXISTS public.custom_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  schema_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  trigger_flow_id UUID REFERENCES public.flows(id) ON DELETE SET NULL,
  trigger_campaign_id UUID REFERENCES public.broadcasts(id) ON DELETE SET NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  fired_count INTEGER NOT NULL DEFAULT 0,
  last_fired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, event_key)
);

ALTER TABLE public.custom_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS custom_events_select ON public.custom_events;
CREATE POLICY custom_events_select ON public.custom_events FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS custom_events_write ON public.custom_events;
CREATE POLICY custom_events_write ON public.custom_events FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

CREATE TABLE IF NOT EXISTS public.custom_event_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  event_key TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  source TEXT NOT NULL DEFAULT 'api',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custom_event_logs_account_key
  ON public.custom_event_logs(account_id, event_key, created_at DESC);

ALTER TABLE public.custom_event_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS custom_event_logs_select ON public.custom_event_logs;
CREATE POLICY custom_event_logs_select ON public.custom_event_logs FOR SELECT
  USING (is_account_member(account_id));

CREATE TABLE IF NOT EXISTS public.ai_intent_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  sample_phrases TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  action_type TEXT NOT NULL DEFAULT 'custom_reply'
    CHECK (action_type IN ('custom_reply', 'workflow', 'interaktive_list', 'wa_form', 'catalog')),
  target_id UUID,
  reply_text TEXT,
  confidence_threshold NUMERIC(4,2) NOT NULL DEFAULT 0.65,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  match_count INTEGER NOT NULL DEFAULT 0,
  last_matched_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_intent_rules_account
  ON public.ai_intent_rules(account_id, is_active);

ALTER TABLE public.ai_intent_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_intent_rules_select ON public.ai_intent_rules;
CREATE POLICY ai_intent_rules_select ON public.ai_intent_rules FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_intent_rules_write ON public.ai_intent_rules;
CREATE POLICY ai_intent_rules_write ON public.ai_intent_rules FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON public.ai_intent_rules;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.ai_intent_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.voice_ai_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  caller_name TEXT,
  caller_phone TEXT NOT NULL,
  call_type TEXT NOT NULL DEFAULT 'answered_ai'
    CHECK (call_type IN ('missed', 'answered_ai', 'spam_blocked', 'callback_scheduled')),
  spam_score NUMERIC(4,2) NOT NULL DEFAULT 0,
  ai_summary TEXT,
  callback_date TEXT,
  callback_time TEXT,
  notes TEXT,
  whatsapp_summary_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_ai_logs_account
  ON public.voice_ai_logs(account_id, created_at DESC);

ALTER TABLE public.voice_ai_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS voice_ai_logs_select ON public.voice_ai_logs;
CREATE POLICY voice_ai_logs_select ON public.voice_ai_logs FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS voice_ai_logs_write ON public.voice_ai_logs;
CREATE POLICY voice_ai_logs_write ON public.voice_ai_logs FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 7. Broadcast Campaign Ongoing Event Trigger, Post-Reply & Fallback Channels
ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS trigger_mode TEXT NOT NULL DEFAULT 'one_time'
    CHECK (trigger_mode IN ('one_time', 'ongoing', 'api')),
  ADD COLUMN IF NOT EXISTS trigger_event_key TEXT,
  ADD COLUMN IF NOT EXISTS post_reply_action TEXT NOT NULL DEFAULT 'none'
    CHECK (post_reply_action IN ('none', 'opt_out', 'send_products', 'send_interaktive_list', 'send_custom_reply', 'trigger_workflow')),
  ADD COLUMN IF NOT EXISTS post_reply_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS fallback_rcs_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS fallback_sms_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS fallback_sent_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT;

-- 8. Widen Flow Triggers & Flow Nodes for Interakt Advanced Nodes
ALTER TABLE public.flows
  DROP CONSTRAINT IF EXISTS flows_trigger_type_check;

ALTER TABLE public.flows
  ADD CONSTRAINT flows_trigger_type_check
  CHECK (trigger_type IN (
    'keyword',
    'first_inbound_message',
    'manual',
    'ad_referral',
    'ai_keywords',
    'custom_event',
    'cart_submitted',
    'campaign_reply'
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
    'send_product',
    'send_catalog',
    'send_wa_form',
    'send_payment_link',
    'webhook_trigger',
    'calculate_values',
    'clear_variable',
    'confirm_cod_order',
    'cancel_cod_order',
    'pass_conversion_event',
    'end'
  ));

-- 9. Widen Connector Providers to include full 27+ Interakt Ecosystem
ALTER TABLE public.crm_connectors
  DROP CONSTRAINT IF EXISTS crm_connectors_provider_check;

ALTER TABLE public.crm_connectors
  ADD CONSTRAINT crm_connectors_provider_check
  CHECK (provider IN (
    'hubspot',
    'zoho_crm',
    'zoho_bigin',
    'salesforce',
    'pipedrive',
    'freshworks_crm',
    'freshdesk',
    'google_sheets',
    'airtable',
    'shopify',
    'woocommerce',
    'opencart',
    'amazon_smartbiz',
    'yampi',
    'payu',
    'cashfree',
    'zoho_books',
    'zoho_billing',
    'wafeq',
    'judgeme',
    'calendly',
    'facebook_lead_forms',
    'clevertap',
    'webengage',
    'moengage',
    'leadsquared',
    'callkaro_ai',
    'n8n',
    'zapier',
    'make',
    'pabbly',
    'custom_webhook',
    'meta_capi',
    'msg91_sms',
    'twilio_sms',
    'rcs_business',
    'instagram_graph',
    'tavily',
    'searxng',
    'firecrawl',
    'duckduckgo',
    'serper',
    'ollama',
    'vllm',
    'huggingface',
    'openrouter',
    'groq',
    'together',
    'perplexity',
    'deepseek',
    'mistral',
    'xai_grok',
    'cohere',
    'custom_openai'
  ));
