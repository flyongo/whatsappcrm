-- ============================================================
-- 068_ecosystem_connectors.sql
--
-- Extends `crm_connectors.provider` to include Indian & AiSensy
-- App Store ecosystem integrations:
-- PayU, CleverTap, WebEngage, MoEngage, LeadSquared, OpenCart,
-- and CallKaro AI Voice.
-- ============================================================

ALTER TABLE public.crm_connectors
  DROP CONSTRAINT IF EXISTS crm_connectors_provider_check;

ALTER TABLE public.crm_connectors
  ADD CONSTRAINT crm_connectors_provider_check
  CHECK (provider IN (
    'hubspot',
    'zoho_crm',
    'salesforce',
    'pipedrive',
    'google_sheets',
    'airtable',
    'shopify',
    'woocommerce',
    'opencart',
    'payu',
    'clevertap',
    'webengage',
    'moengage',
    'leadsquared',
    'callkaro_ai',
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
  ));
