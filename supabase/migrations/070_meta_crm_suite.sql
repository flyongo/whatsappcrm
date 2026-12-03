-- ============================================================
-- 070_meta_crm_suite.sql
--
-- Transforms the CRM into FlyOnGo Meta CRM (All Meta Activity):
--   1. `meta_channels` (Messenger Pages, Instagram Business,
--      Meta Lead Ads Instant Forms, WebChat, WhatsApp link)
--   2. `meta_lead_submissions` (Real-time Meta Lead Ad form leads)
--   3. `conversations` enhancements: `channel` widened to include
--      'messenger', 'webchat', 'whatsapp_call'; `is_favorite`,
--      `is_blocked`, `cx_score`, `cx_topic`, `external_thread_id`
--   4. `automations.priority` for ordered Event-Based Rules
--   5. `crm_connectors.provider` widened for Wati ecosystem
--      (Bitrix24, Kylas, Superleap, Yotpo, Eber, aiTrillion,
--      Swipe, Socket, Google Ads, TikTok Ads)
-- ============================================================

-- 1. Connected Meta & Omnichannel Accounts
CREATE TABLE IF NOT EXISTS public.meta_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('messenger', 'instagram', 'meta_lead_ads', 'webchat')),
  display_name TEXT NOT NULL,
  external_account_id TEXT NOT NULL,
  page_id TEXT,
  access_token_enc TEXT,
  verify_token TEXT,
  auto_welcome_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  auto_welcome_text TEXT DEFAULT 'Hi! Thanks for reaching out to FlyOnGo. How can we help you today?',
  default_flow_id UUID REFERENCES public.flows(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_webhook_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, channel, external_account_id)
);

CREATE INDEX IF NOT EXISTS idx_meta_channels_account
  ON public.meta_channels(account_id, channel, is_active);

ALTER TABLE public.meta_channels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meta_channels_select ON public.meta_channels;
CREATE POLICY meta_channels_select ON public.meta_channels FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS meta_channels_write ON public.meta_channels;
CREATE POLICY meta_channels_write ON public.meta_channels FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON public.meta_channels;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.meta_channels
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 2. Meta Lead Ads Instant Form Submissions
CREATE TABLE IF NOT EXISTS public.meta_lead_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  leadgen_id TEXT NOT NULL,
  form_id TEXT,
  form_name TEXT,
  page_id TEXT,
  ad_id TEXT,
  full_name TEXT,
  email TEXT,
  phone TEXT,
  raw_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  auto_messaged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, leadgen_id)
);

CREATE INDEX IF NOT EXISTS idx_meta_leads_account
  ON public.meta_lead_submissions(account_id, created_at DESC);

ALTER TABLE public.meta_lead_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meta_lead_submissions_select ON public.meta_lead_submissions;
CREATE POLICY meta_lead_submissions_select ON public.meta_lead_submissions FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS meta_lead_submissions_write ON public.meta_lead_submissions;
CREATE POLICY meta_lead_submissions_write ON public.meta_lead_submissions FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- 3. Widen conversations for Messenger, WebChat, Favorites, Blocked, CX Intelligence
DO $$
DECLARE
  con_name TEXT;
BEGIN
  SELECT conname INTO con_name
  FROM pg_constraint
  WHERE conrelid = 'public.conversations'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%channel%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.conversations DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE public.conversations
  ADD CONSTRAINT conversations_channel_check
  CHECK (channel IN ('whatsapp', 'instagram', 'messenger', 'webchat', 'whatsapp_call', 'rcs', 'sms'));

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS cx_score INTEGER,
  ADD COLUMN IF NOT EXISTS cx_topic TEXT,
  ADD COLUMN IF NOT EXISTS external_thread_id TEXT;

-- 4. Automations Priority Ordering
ALTER TABLE public.automations
  ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 100;

-- 5. Widen Connectors for full Wati + Meta Ecosystem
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
    'bitrix24',
    'kylas',
    'superleap',
    'google_sheets',
    'airtable',
    'shopify',
    'woocommerce',
    'opencart',
    'amazon_smartbiz',
    'yampi',
    'yotpo',
    'eber',
    'aitrillion',
    'swipe',
    'socket',
    'payu',
    'cashfree',
    'zoho_books',
    'zoho_billing',
    'wafeq',
    'judgeme',
    'calendly',
    'facebook_lead_forms',
    'google_ads_ctwa',
    'tiktok_ads',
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
