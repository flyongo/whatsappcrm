-- ============================================================
-- 064_ai_sales_agent_and_universal_connectors.sql
--
-- 1. Jio Haptik / Interakt-style AI Sales Agents (`ai_sales_agents`)
--    with custom qualification fields, tool access, and lead scoring.
-- 2. Lead score, stage, and AI-extracted qualification traits on
--    `contacts` and `conversations`.
-- 3. Universal Connectors Hub (`crm_connectors`) covering CRM,
--    E-Commerce, Automation (n8n/Zapier/Make), Meta CAPI,
--    Open-Source Web Search/RAG (SearXNG/Tavily/Firecrawl/DDG), and
--    Open-Source/Commercial LLM routing (Ollama/vLLM/HuggingFace/etc).
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- 1. AI Sales Agents (Agentic Personas & Qualification Rules)
CREATE TABLE IF NOT EXISTS ai_sales_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  role_type TEXT NOT NULL DEFAULT 'sales_qualifier'
    CHECK (role_type IN (
      'sales_qualifier',
      'travel_concierge',
      'support_resolver',
      'cart_booking_recovery',
      'appointment_scheduler'
    )),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  goal_prompt TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT 'multilingual_indian'
    CHECK (tone IN (
      'professional',
      'friendly',
      'luxury_concierge',
      'multilingual_indian'
    )),
  qualification_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  allowed_tools TEXT[] NOT NULL DEFAULT ARRAY[
    'flight_search',
    'negotiate_fare',
    'tour_catalog',
    'search_web',
    'qualify_lead',
    'create_booking'
  ],
  hot_lead_threshold INTEGER NOT NULL DEFAULT 70,
  auto_sync_crm BOOLEAN NOT NULL DEFAULT TRUE,
  auto_create_deal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_sales_agents_account
  ON ai_sales_agents(account_id, is_active, is_default DESC);

ALTER TABLE ai_sales_agents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_sales_agents_select ON ai_sales_agents;
CREATE POLICY ai_sales_agents_select ON ai_sales_agents FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_sales_agents_insert ON ai_sales_agents;
CREATE POLICY ai_sales_agents_insert ON ai_sales_agents FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_sales_agents_update ON ai_sales_agents;
CREATE POLICY ai_sales_agents_update ON ai_sales_agents FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_sales_agents_delete ON ai_sales_agents;
CREATE POLICY ai_sales_agents_delete ON ai_sales_agents FOR DELETE
  USING (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON ai_sales_agents;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON ai_sales_agents
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 2. Contact & Conversation Lead Qualification / Scoring columns
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lead_stage TEXT NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS qualification_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE contacts
  DROP CONSTRAINT IF EXISTS contacts_lead_stage_check;

ALTER TABLE contacts
  ADD CONSTRAINT contacts_lead_stage_check
  CHECK (lead_stage IN ('new', 'qualifying', 'hot', 'qualified', 'converted', 'lost'));

CREATE INDEX IF NOT EXISTS idx_contacts_account_lead_stage
  ON contacts(account_id, lead_stage, lead_score DESC);

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS active_ai_agent_id UUID REFERENCES ai_sales_agents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ai_collected_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ai_lead_score INTEGER NOT NULL DEFAULT 0;

-- 3. Universal External Connectors (`crm_connectors`)
CREATE TABLE IF NOT EXISTS crm_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  category TEXT NOT NULL
    CHECK (category IN (
      'crm',
      'ecommerce',
      'automation',
      'search_rag',
      'ad_attribution',
      'llm_fallback'
    )),
  provider TEXT NOT NULL
    CHECK (provider IN (
      'hubspot',
      'zoho_crm',
      'salesforce',
      'pipedrive',
      'google_sheets',
      'airtable',
      'shopify',
      'woocommerce',
      'n8n',
      'zapier',
      'make',
      'custom_webhook',
      'meta_capi',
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
    )),
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  secrets_encrypted TEXT,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT,
  last_test_error TEXT,
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_connectors_account_cat
  ON crm_connectors(account_id, category, is_active);

ALTER TABLE crm_connectors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_connectors_select ON crm_connectors;
CREATE POLICY crm_connectors_select ON crm_connectors FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS crm_connectors_insert ON crm_connectors;
CREATE POLICY crm_connectors_insert ON crm_connectors FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS crm_connectors_update ON crm_connectors;
CREATE POLICY crm_connectors_update ON crm_connectors FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS crm_connectors_delete ON crm_connectors;
CREATE POLICY crm_connectors_delete ON crm_connectors FOR DELETE
  USING (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON crm_connectors;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON crm_connectors
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
