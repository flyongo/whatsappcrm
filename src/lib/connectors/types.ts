export type CrmConnectorCategory =
  | 'crm'
  | 'ecommerce'
  | 'automation'
  | 'search_rag'
  | 'ad_attribution'
  | 'llm_fallback'

export type CrmConnectorProvider =
  | 'hubspot'
  | 'zoho_crm'
  | 'zoho_bigin'
  | 'salesforce'
  | 'pipedrive'
  | 'freshworks_crm'
  | 'freshdesk'
  | 'bitrix24'
  | 'kylas'
  | 'superleap'
  | 'google_sheets'
  | 'airtable'
  | 'shopify'
  | 'woocommerce'
  | 'opencart'
  | 'amazon_smartbiz'
  | 'yampi'
  | 'yotpo'
  | 'eber'
  | 'aitrillion'
  | 'swipe'
  | 'socket'
  | 'payu'
  | 'cashfree'
  | 'zoho_books'
  | 'zoho_billing'
  | 'wafeq'
  | 'judgeme'
  | 'calendly'
  | 'facebook_lead_forms'
  | 'google_ads_ctwa'
  | 'tiktok_ads'
  | 'clevertap'
  | 'webengage'
  | 'moengage'
  | 'leadsquared'
  | 'callkaro_ai'
  | 'n8n'
  | 'zapier'
  | 'make'
  | 'pabbly'
  | 'custom_webhook'
  | 'meta_capi'
  | 'msg91_sms'
  | 'twilio_sms'
  | 'rcs_business'
  | 'instagram_graph'
  | 'tavily'
  | 'searxng'
  | 'firecrawl'
  | 'duckduckgo'
  | 'serper'
  | 'ollama'
  | 'vllm'
  | 'huggingface'
  | 'openrouter'
  | 'groq'
  | 'together'
  | 'perplexity'
  | 'deepseek'
  | 'mistral'
  | 'xai_grok'
  | 'cohere'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'amazon_bedrock'
  | 'fireworks'
  | 'moonshot'
  | 'coarena'
  | 'freemodel'
  | 'alibaba_qwen'
  | 'meta_muse'
  | 'cerebras'
  | 'zhipu_glm'
  | 'minimax'
  | 'custom_openai'

export interface ConnectorCatalogEntry {
  provider: CrmConnectorProvider
  category: CrmConnectorCategory
  label: string
  openSource?: boolean
  description: string
  defaultBaseUrl?: string
  configFields: Array<{
    key: string
    label: string
    placeholder: string
    required?: boolean
  }>
  secretFields: Array<{
    key: string
    label: string
    placeholder: string
    required?: boolean
  }>
}

export const CRM_CONNECTOR_CATALOG: readonly ConnectorCatalogEntry[] = [
  // CRM & Data
  {
    provider: 'hubspot',
    category: 'crm',
    label: 'HubSpot CRM',
    description: 'Two-way sync of qualified WhatsApp leads, contacts & travel deals.',
    configFields: [
      { key: 'pipeline_id', label: 'HubSpot Pipeline ID (optional)', placeholder: 'default' },
    ],
    secretFields: [
      { key: 'access_token', label: 'Private App Token', placeholder: 'pat-na1-...', required: true },
    ],
  },
  {
    provider: 'zoho_crm',
    category: 'crm',
    label: 'Zoho CRM (India / Global)',
    description: 'Sync WhatsApp leads, tour inquiries & booking values into Zoho Leads/Deals.',
    defaultBaseUrl: 'https://www.zohoapis.in',
    configFields: [
      { key: 'base_url', label: 'Zoho API Domain', placeholder: 'https://www.zohoapis.in' },
      { key: 'module', label: 'Target Module', placeholder: 'Leads' },
    ],
    secretFields: [
      { key: 'access_token', label: 'OAuth Access Token', placeholder: '1000....', required: true },
    ],
  },
  {
    provider: 'salesforce',
    category: 'crm',
    label: 'Salesforce CRM',
    description: 'Push high-intent WhatsApp leads and PNR bookings into Salesforce.',
    configFields: [
      { key: 'instance_url', label: 'Instance URL', placeholder: 'https://yourorg.my.salesforce.com', required: true },
    ],
    secretFields: [
      { key: 'access_token', label: 'Bearer Access Token', placeholder: '00D...', required: true },
    ],
  },
  {
    provider: 'pipedrive',
    category: 'crm',
    label: 'Pipedrive CRM',
    description: 'Create Pipedrive Persons & Deals directly from WhatsApp qualification.',
    configFields: [
      { key: 'domain', label: 'Company Domain', placeholder: 'https://company.pipedrive.com' },
    ],
    secretFields: [
      { key: 'api_token', label: 'API Token', placeholder: 'pipedrive_api_token', required: true },
    ],
  },
  {
    provider: 'google_sheets',
    category: 'crm',
    label: 'Google Sheets (Apps Script / Webhook)',
    description: 'Append leads, flight inquiries & UPI payment rows to Google Sheets.',
    configFields: [
      { key: 'webhook_url', label: 'Apps Script Web App URL', placeholder: 'https://script.google.com/macros/s/.../exec', required: true },
      { key: 'sheet_name', label: 'Sheet Tab Name', placeholder: 'TravelLeads' },
    ],
    secretFields: [
      { key: 'bearer_token', label: 'Optional Shared Secret', placeholder: 'optional-secret' },
    ],
  },
  {
    provider: 'airtable',
    category: 'crm',
    label: 'Airtable Base',
    description: 'Log WhatsApp inquiries, itineraries & lead scores in Airtable.',
    configFields: [
      { key: 'base_id', label: 'Base ID', placeholder: 'appXXXXXXXXXXXXXX', required: true },
      { key: 'table_name', label: 'Table Name', placeholder: 'Leads', required: true },
    ],
    secretFields: [
      { key: 'access_token', label: 'Personal Access Token', placeholder: 'pat...', required: true },
    ],
  },

  // E-Commerce
  {
    provider: 'shopify',
    category: 'ecommerce',
    label: 'Shopify Store',
    description: 'Lookup orders, sync product catalog & recover abandoned checkouts.',
    configFields: [
      { key: 'shop_domain', label: 'Shop Domain', placeholder: 'yourstore.myshopify.com', required: true },
    ],
    secretFields: [
      { key: 'access_token', label: 'Admin API Access Token', placeholder: 'shpat_...', required: true },
    ],
  },
  {
    provider: 'woocommerce',
    category: 'ecommerce',
    label: 'WooCommerce (WordPress)',
    openSource: true,
    description: 'Open-source WordPress store sync for orders, COD & packages.',
    configFields: [
      { key: 'store_url', label: 'Store URL', placeholder: 'https://shop.flyongo.travel', required: true },
    ],
    secretFields: [
      { key: 'consumer_key', label: 'Consumer Key', placeholder: 'ck_...', required: true },
      { key: 'consumer_secret', label: 'Consumer Secret', placeholder: 'cs_...', required: true },
    ],
  },
  {
    provider: 'opencart',
    category: 'ecommerce',
    label: 'OpenCart Store',
    openSource: true,
    description: 'Sync OpenCart order status & WhatsApp abandoned-cart reminders.',
    configFields: [
      { key: 'store_url', label: 'OpenCart Store URL', placeholder: 'https://store.example.in', required: true },
    ],
    secretFields: [
      { key: 'api_key', label: 'REST API Key', placeholder: 'oc_api_...', required: true },
    ],
  },
  {
    provider: 'payu',
    category: 'ecommerce',
    label: 'PayU India Payments',
    description: 'Accept UPI, cards & netbanking via PayU India inside WhatsApp flows.',
    defaultBaseUrl: 'https://info.payu.in',
    configFields: [
      { key: 'merchant_key', label: 'Merchant Key', placeholder: 'gtKFFx', required: true },
    ],
    secretFields: [
      { key: 'merchant_salt', label: 'Merchant Salt', placeholder: 'salt_...', required: true },
    ],
  },
  {
    provider: 'leadsquared',
    category: 'crm',
    label: 'LeadSquared CRM',
    description: 'Two-way sync of Indian high-intent WhatsApp leads & activity scores into LeadSquared.',
    defaultBaseUrl: 'https://api-in21.leadsquared.com/v2',
    configFields: [
      { key: 'base_url', label: 'API Host', placeholder: 'https://api-in21.leadsquared.com/v2' },
      { key: 'access_key', label: 'Access Key', placeholder: 'u$...', required: true },
    ],
    secretFields: [
      { key: 'secret_key', label: 'Secret Key', placeholder: 'lsq_secret...', required: true },
    ],
  },
  {
    provider: 'clevertap',
    category: 'crm',
    label: 'CleverTap',
    description: 'Trigger event-driven WhatsApp journeys from CleverTap mobile & web funnels.',
    defaultBaseUrl: 'https://in1.api.clevertap.com/1',
    configFields: [
      { key: 'base_url', label: 'Region Endpoint', placeholder: 'https://in1.api.clevertap.com/1' },
      { key: 'account_id', label: 'CleverTap Account ID', placeholder: 'W9R-...', required: true },
    ],
    secretFields: [
      { key: 'passcode', label: 'Account Passcode', placeholder: 'ct_passcode', required: true },
    ],
  },
  {
    provider: 'webengage',
    category: 'crm',
    label: 'WebEngage',
    description: 'Connect WebEngage retention journeys directly to WhatsApp Cloud templates.',
    defaultBaseUrl: 'https://api.webengage.com/v1',
    configFields: [
      { key: 'license_code', label: 'License Code', placeholder: 'in~~...', required: true },
    ],
    secretFields: [
      { key: 'api_key', label: 'API Key', placeholder: 'we_api_...', required: true },
    ],
  },
  {
    provider: 'moengage',
    category: 'crm',
    label: 'MoEngage',
    description: 'Power omnichannel Indian lifecycle campaigns via MoEngage + WhatsApp.',
    defaultBaseUrl: 'https://api-03.moengage.com',
    configFields: [
      { key: 'workspace_id', label: 'Workspace ID', placeholder: 'APP_ID', required: true },
    ],
    secretFields: [
      { key: 'api_key', label: 'Data API Secret', placeholder: 'moe_secret', required: true },
    ],
  },
  {
    provider: 'callkaro_ai',
    category: 'automation',
    label: 'CallKaro AI Voice Agents',
    description: 'Combine outbound/inbound AI Voice Calls with automated WhatsApp follow-ups.',
    defaultBaseUrl: 'https://api.callkaro.ai/v1',
    configFields: [
      { key: 'agent_id', label: 'CallKaro Voice Agent ID', placeholder: 'ck_agent_...' },
    ],
    secretFields: [
      { key: 'api_key', label: 'CallKaro API Key', placeholder: 'ck_...', required: true },
    ],
  },

  // Workflow Automation
  {
    provider: 'n8n',
    category: 'automation',
    label: 'n8n Workflows',
    openSource: true,
    description: 'Self-hosted/cloud open-source workflow automation triggered on leads & bookings.',
    configFields: [
      { key: 'webhook_url', label: 'n8n Production Webhook URL', placeholder: 'https://n8n.yourdomain.com/webhook/...', required: true },
    ],
    secretFields: [
      { key: 'auth_header', label: 'Header Auth Token (optional)', placeholder: 'Bearer ...' },
    ],
  },
  {
    provider: 'make',
    category: 'automation',
    label: 'Make (Integromat)',
    description: 'Send WhatsApp lead qualification & payment proof events to Make scenarios.',
    configFields: [
      { key: 'webhook_url', label: 'Make Custom Webhook URL', placeholder: 'https://hook.eu2.make.com/...', required: true },
    ],
    secretFields: [],
  },
  {
    provider: 'zapier',
    category: 'automation',
    label: 'Zapier Webhooks',
    description: 'Trigger 6,000+ Zapier apps from WhatsApp CRM leads & ticket events.',
    configFields: [
      { key: 'webhook_url', label: 'Zapier Catch Hook URL', placeholder: 'https://hooks.zapier.com/hooks/catch/...', required: true },
    ],
    secretFields: [],
  },
  {
    provider: 'custom_webhook',
    category: 'automation',
    label: 'Custom REST / ERP Hook',
    description: 'Dispatch JSON lead/booking payloads to any internal backend or Travel ERP.',
    configFields: [
      { key: 'webhook_url', label: 'Endpoint URL', placeholder: 'https://api.yourdomain.com/crm-hook', required: true },
    ],
    secretFields: [
      { key: 'bearer_token', label: 'Authorization Bearer Token (optional)', placeholder: 'secret-token' },
    ],
  },

  // Ads Attribution
  {
    provider: 'meta_capi',
    category: 'ad_attribution',
    label: 'Meta Conversions API (CAPI)',
    description: 'Send Lead & Purchase conversion events (with ctwa_clid) back to Meta Ads for ROAS.',
    configFields: [
      { key: 'pixel_id', label: 'Meta Dataset / Pixel ID', placeholder: '123456789012345', required: true },
      { key: 'test_event_code', label: 'Test Event Code (optional)', placeholder: 'TEST12345' },
    ],
    secretFields: [
      { key: 'access_token', label: 'Dataset Access Token', placeholder: 'EAAG...', required: true },
    ],
  },

  // Open-Source & Cloud Search / Web Scraping for AI Agent
  {
    provider: 'searxng',
    category: 'search_rag',
    label: 'SearXNG Metasearch',
    openSource: true,
    description: 'Privacy-first open-source metasearch engine giving AI agents live visa, flight & destination answers.',
    configFields: [
      { key: 'base_url', label: 'SearXNG Instance URL', placeholder: 'https://searx.yourdomain.com', required: true },
    ],
    secretFields: [
      { key: 'api_key', label: 'Optional Header Token', placeholder: 'optional' },
    ],
  },
  {
    provider: 'tavily',
    category: 'search_rag',
    label: 'Tavily AI Search',
    description: 'AI-agent search API delivering clean web facts, airline advisories & hotel info.',
    configFields: [],
    secretFields: [
      { key: 'api_key', label: 'Tavily API Key', placeholder: 'tvly-...', required: true },
    ],
  },
  {
    provider: 'firecrawl',
    category: 'search_rag',
    label: 'Firecrawl Web Scraper',
    openSource: true,
    description: 'Open-source LLM scraper turning any travel/supplier webpage into clean Markdown.',
    defaultBaseUrl: 'https://api.firecrawl.dev',
    configFields: [
      { key: 'base_url', label: 'Firecrawl Base URL', placeholder: 'https://api.firecrawl.dev' },
    ],
    secretFields: [
      { key: 'api_key', label: 'Firecrawl API Key (blank for self-hosted)', placeholder: 'fc-...' },
    ],
  },
  {
    provider: 'serper',
    category: 'search_rag',
    label: 'Serper.dev (Google Search JSON)',
    description: 'Fast Google Search results for AI travel concierge live facts.',
    configFields: [],
    secretFields: [
      { key: 'api_key', label: 'Serper API Key', placeholder: 'serper-key', required: true },
    ],
  },
  {
    provider: 'duckduckgo',
    category: 'search_rag',
    label: 'DuckDuckGo Instant Search',
    openSource: true,
    description: 'Zero-key instant public factual web lookup for the AI Sales Agent.',
    configFields: [],
    secretFields: [],
  },

  // Additional / Fallback LLM Connectors (Open-Source & Cloud)
  {
    provider: 'ollama',
    category: 'llm_fallback',
    label: 'Ollama (Open-Source Local / VPS)',
    openSource: true,
    defaultBaseUrl: 'http://localhost:11434/v1',
    description: 'Self-hosted Llama 3, Qwen 2.5, Mistral or Gemma with zero token cost.',
    configFields: [
      { key: 'base_url', label: 'Ollama Base URL', placeholder: 'https://ollama.yourdomain.com/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'llama3.3:70b', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Optional API Token', placeholder: 'ollama' }],
  },
  {
    provider: 'vllm',
    category: 'llm_fallback',
    label: 'vLLM Inference Server',
    openSource: true,
    description: 'High-throughput OpenAI-compatible open-source LLM serving engine.',
    configFields: [
      { key: 'base_url', label: 'vLLM Base URL', placeholder: 'https://vllm.yourdomain.com/v1', required: true },
      { key: 'model', label: 'Model Name', placeholder: 'Qwen/Qwen2.5-72B-Instruct', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Bearer Key (if configured)', placeholder: 'EMPTY' }],
  },
  {
    provider: 'huggingface',
    category: 'llm_fallback',
    label: 'Hugging Face Inference',
    openSource: true,
    defaultBaseUrl: 'https://router.huggingface.co/v1',
    description: 'Access open-source Meta Llama, Mistral, Qwen & Indic models on HF Router.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://router.huggingface.co/v1' },
      { key: 'model', label: 'HF Repo Model', placeholder: 'meta-llama/Llama-3.3-70B-Instruct', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'HF Token (hf_...)', placeholder: 'hf_...', required: true }],
  },
  {
    provider: 'openrouter',
    category: 'llm_fallback',
    label: 'OpenRouter (400+ Models)',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    description: 'Unified gateway to Claude, GPT, Gemini, Llama, DeepSeek & Qwen.',
    configFields: [
      { key: 'model', label: 'Model ID', placeholder: 'google/gemini-2.5-flash', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'OpenRouter API Key', placeholder: 'sk-or-...', required: true }],
  },
  {
    provider: 'groq',
    category: 'llm_fallback',
    label: 'Groq Cloud (Ultra-Fast)',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    description: 'Sub-second LPU inference for real-time WhatsApp voice/chat sales agents.',
    configFields: [
      { key: 'model', label: 'Model ID', placeholder: 'llama-3.3-70b-versatile', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Groq API Key', placeholder: 'gsk_...', required: true }],
  },
  {
    provider: 'perplexity',
    category: 'llm_fallback',
    label: 'Perplexity Sonar (Live Search LLM)',
    defaultBaseUrl: 'https://api.perplexity.ai',
    description: 'Real-time web-grounded LLM ideal for live travel & visa guidance.',
    configFields: [
      { key: 'model', label: 'Model ID', placeholder: 'sonar-pro', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Perplexity API Key', placeholder: 'pplx-...', required: true }],
  },
  {
    provider: 'together',
    category: 'llm_fallback',
    label: 'Together AI (Open-Source Cloud)',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    description: 'Managed open-source Llama, DeepSeek & Qwen inference.',
    configFields: [
      { key: 'model', label: 'Model ID', placeholder: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Together API Key', placeholder: 'together_key', required: true }],
  },
  {
    provider: 'deepseek',
    category: 'llm_fallback',
    label: 'DeepSeek AI',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    description: 'High-reasoning, low-cost DeepSeek V3/R1 models.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'deepseek-chat', required: true }],
    secretFields: [{ key: 'api_key', label: 'DeepSeek Key', placeholder: 'sk-...', required: true }],
  },
  {
    provider: 'mistral',
    category: 'llm_fallback',
    label: 'Mistral AI',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    description: 'European frontier & multilingual open-weights Mistral models.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'mistral-large-latest', required: true }],
    secretFields: [{ key: 'api_key', label: 'Mistral API Key', placeholder: 'mistral_key', required: true }],
  },
  {
    provider: 'xai_grok',
    category: 'llm_fallback',
    label: 'xAI Grok',
    defaultBaseUrl: 'https://api.x.ai/v1',
    description: 'Grok models via xAI OpenAI-compatible API.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'grok-3-mini', required: true }],
    secretFields: [{ key: 'api_key', label: 'xAI API Key', placeholder: 'xai-...', required: true }],
  },
  {
    provider: 'cohere',
    category: 'llm_fallback',
    label: 'Cohere Command (Multilingual)',
    defaultBaseUrl: 'https://api.cohere.ai/compatibility/v1',
    description: 'Enterprise multilingual RAG & tool-use models.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'command-a-03-2025', required: true }],
    secretFields: [{ key: 'api_key', label: 'Cohere API Key', placeholder: 'cohere_key', required: true }],
  },
  {
    provider: 'openai',
    category: 'llm_fallback',
    label: 'OpenAI (GPT-6 / GPT-5 / GPT-4.1)',
    description: 'Direct OpenAI API key for multi-model ensemble & failover.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'gpt-6.2-sol', required: true }],
    secretFields: [{ key: 'api_key', label: 'OpenAI API Key', placeholder: 'sk-...', required: true }],
  },
  {
    provider: 'anthropic',
    category: 'llm_fallback',
    label: 'Anthropic (Claude 5.5 / 4.6)',
    description: 'Direct Anthropic API key for multi-model ensemble & failover.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'claude-sonnet-5-5', required: true }],
    secretFields: [{ key: 'api_key', label: 'Anthropic API Key', placeholder: 'sk-ant-...', required: true }],
  },
  {
    provider: 'gemini',
    category: 'llm_fallback',
    label: 'Google Gemini (Gemini 4 / 3.8 / 2.5)',
    description: 'Direct Google AI Studio key for multi-model ensemble & failover.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'gemini-4-hydrogen', required: true }],
    secretFields: [{ key: 'api_key', label: 'Gemini API Key', placeholder: 'AIza...', required: true }],
  },
  {
    provider: 'amazon_bedrock',
    category: 'llm_fallback',
    label: 'Amazon Bedrock (Ergo 1.0 & Nova 2)',
    defaultBaseUrl: 'https://bedrock-mantle.us-east-1.api.aws/v1',
    description: 'Amazon Ergo (amazon.ergo-1.0), Nova 2 Lite/Sonic & Bedrock OpenAI-compatible gateway.',
    configFields: [
      { key: 'base_url', label: 'Bedrock Endpoint URL', placeholder: 'https://bedrock-mantle.us-east-1.api.aws/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'amazon.ergo-1.0', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Bedrock API Key', placeholder: 'ABSK...', required: true }],
  },
  {
    provider: 'fireworks',
    category: 'llm_fallback',
    label: 'Fireworks AI (400-1000 tok/s)',
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    description: 'Ultra-fast inference for Ergo, Llama 4, DeepSeek V4 & Qwen 3.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'accounts/fireworks/models/llama4-maverick-instruct-basic', required: true }],
    secretFields: [{ key: 'api_key', label: 'Fireworks API Key', placeholder: 'fw_...', required: true }],
  },
  {
    provider: 'moonshot',
    category: 'llm_fallback',
    label: 'Moonshot AI (Kimi K2 / K3)',
    defaultBaseUrl: 'https://api.moonshot.ai/v1',
    description: 'Long-context Kimi K2 & K3 agentic reasoning models.',
    configFields: [{ key: 'model', label: 'Model ID', placeholder: 'kimi-k3', required: true }],
    secretFields: [{ key: 'api_key', label: 'Moonshot API Key', placeholder: 'sk-...', required: true }],
  },
  {
    provider: 'coarena',
    category: 'llm_fallback',
    label: 'Coarena AI (coarena.ai)',
    defaultBaseUrl: 'https://coarena.ai/api/v1',
    description: 'Unified Coarena API gateway (coarena.ai/account/api) supporting Claude, GPT, Gemini & open models.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://coarena.ai/api/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'ergo-1-0', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Coarena API Key', placeholder: 'sk-...', required: true }],
  },
  {
    provider: 'freemodel',
    category: 'llm_fallback',
    label: 'FreeModel AI (freemodel.in)',
    defaultBaseUrl: 'https://freemodel.in/v1',
    description: 'Unified FreeModel gateway (freemodel.in/docs) for Claude 5.5, GPT-6, DeepSeek V4, GLM-5.3, Kimi K3 & Qwen 3.8.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://freemodel.in/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'gpt-6-luna', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'FreeModel API Key', placeholder: 'fm_...', required: true }],
  },
  {
    provider: 'alibaba_qwen',
    category: 'llm_fallback',
    label: 'Alibaba Qwen (DashScope)',
    defaultBaseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    description: 'Alibaba Qwen 3 Max, Qwen Plus, Qwen3-Coder & Qwen-VL multilingual models.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'qwen3-max', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'DashScope API Key', placeholder: 'sk-...', required: true }],
  },
  {
    provider: 'meta_muse',
    category: 'llm_fallback',
    label: 'Meta AI — Muse (Spark / Wonder)',
    defaultBaseUrl: 'https://api.meta.ai/v1',
    description: 'Meta Superintelligence Labs Muse Spark 1.3 & Wonder 1.0 frontier multimodal models.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://api.meta.ai/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'muse-spark-1.3', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Meta AI API Key', placeholder: 'meta_...', required: true }],
  },
  {
    provider: 'cerebras',
    category: 'llm_fallback',
    label: 'Cerebras Inference (2000+ tok/s)',
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    description: 'Instant Wafer-Scale inference for Llama 4 Scout, Llama 3.3 & Qwen 3.',
    configFields: [
      { key: 'model', label: 'Model ID', placeholder: 'llama-4-scout-17b-16e-instruct', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Cerebras API Key', placeholder: 'csk-...', required: true }],
  },
  {
    provider: 'zhipu_glm',
    category: 'llm_fallback',
    label: 'Zhipu AI (GLM-5 / Z.ai)',
    defaultBaseUrl: 'https://api.z.ai/api/paas/v4',
    description: 'Z.ai / Zhipu GLM-5.4, GLM-5.3 Flash & GLM-5 agentic reasoning models.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://api.z.ai/api/paas/v4', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'glm-5.4', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'Z.ai API Key', placeholder: 'zai_...', required: true }],
  },
  {
    provider: 'minimax',
    category: 'llm_fallback',
    label: 'MiniMax (M4 / M3.1)',
    defaultBaseUrl: 'https://api.minimax.io/v1',
    description: 'MiniMax-M4 & M3.1 Flash multilingual conversational & coding models.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://api.minimax.io/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'MiniMax-M4', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'MiniMax API Key', placeholder: 'eyJ...', required: true }],
  },
  {
    provider: 'custom_openai',
    category: 'llm_fallback',
    label: 'Custom OpenAI-Compatible Endpoint',
    description: 'Any Azure OpenAI / LiteLLM / LM Studio / LocalAI gateway.',
    configFields: [
      { key: 'base_url', label: 'Base URL', placeholder: 'https://litellm.yourdomain.com/v1', required: true },
      { key: 'model', label: 'Model ID', placeholder: 'gpt-4o-mini', required: true },
    ],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'sk-...' }],
  },
  // Interakt Ecosystem Integrations
  {
    provider: 'pabbly',
    category: 'automation',
    label: 'Pabbly Connect',
    description: 'Send CRM contacts, WhatsApp orders & replies to Pabbly Connect workflows.',
    configFields: [{ key: 'webhook_url', label: 'Pabbly Webhook URL', placeholder: 'https://connect.pabbly.com/workflow/sendwebhookdata/...', required: true }],
    secretFields: [],
  },
  {
    provider: 'cashfree',
    category: 'ecommerce',
    label: 'Cashfree Payments',
    description: 'Generate Cashfree payment links and auto-confirm prepaid WhatsApp orders.',
    configFields: [{ key: 'environment', label: 'Environment (sandbox/prod)', placeholder: 'prod' }],
    secretFields: [
      { key: 'client_id', label: 'App ID / Client ID', placeholder: 'CF...', required: true },
      { key: 'client_secret', label: 'Client Secret', placeholder: 'cfsk_...', required: true },
    ],
  },
  {
    provider: 'amazon_smartbiz',
    category: 'ecommerce',
    label: 'Amazon Smartbiz',
    description: 'Sync Smartbiz storefronts & automate CoD order confirmation / cancellation.',
    configFields: [{ key: 'store_id', label: 'Smartbiz Store ID', placeholder: 'sbz_...', required: true }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'smartbiz_key', required: true }],
  },
  {
    provider: 'yampi',
    category: 'ecommerce',
    label: 'Yampi Storefront',
    description: 'Trigger abandoned checkout & order tracking alerts from Yampi.',
    configFields: [{ key: 'alias', label: 'Store Alias', placeholder: 'my-store', required: true }],
    secretFields: [
      { key: 'user_token', label: 'User Token', placeholder: 'tok_...', required: true },
      { key: 'user_secret', label: 'User Secret Key', placeholder: 'sec_...', required: true },
    ],
  },
  {
    provider: 'zoho_bigin',
    category: 'crm',
    label: 'Zoho Bigin CRM',
    description: 'Lightweight SMB pipeline sync for WhatsApp contacts and deals.',
    defaultBaseUrl: 'https://www.zohoapis.in/bigin/v2',
    configFields: [{ key: 'base_url', label: 'API Domain', placeholder: 'https://www.zohoapis.in/bigin/v2' }],
    secretFields: [{ key: 'access_token', label: 'OAuth Token', placeholder: '1000....', required: true }],
  },
  {
    provider: 'freshworks_crm',
    category: 'crm',
    label: 'Freshworks / Freshsales CRM',
    description: 'Two-way sync of WhatsApp leads, deals & tasks into Freshsales.',
    configFields: [{ key: 'domain', label: 'Domain', placeholder: 'https://company.myfreshworks.com', required: true }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'fs_...', required: true }],
  },
  {
    provider: 'freshdesk',
    category: 'crm',
    label: 'Freshdesk v2 Helpdesk',
    description: 'Convert escalated WhatsApp chats into Freshdesk support tickets.',
    configFields: [{ key: 'domain', label: 'Freshdesk URL', placeholder: 'https://company.freshdesk.com', required: true }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'fd_...', required: true }],
  },
  {
    provider: 'zoho_books',
    category: 'ecommerce',
    label: 'Zoho Books',
    description: 'Auto-send GST invoices & payment reminders via WhatsApp templates.',
    configFields: [{ key: 'organization_id', label: 'Organization ID', placeholder: '600123...', required: true }],
    secretFields: [{ key: 'access_token', label: 'OAuth Token', placeholder: '1000....', required: true }],
  },
  {
    provider: 'zoho_billing',
    category: 'ecommerce',
    label: 'Zoho Billing',
    description: 'Sync recurring subscriptions, renewals & invoice payment links.',
    configFields: [{ key: 'organization_id', label: 'Organization ID', placeholder: '600123...', required: true }],
    secretFields: [{ key: 'access_token', label: 'OAuth Token', placeholder: '1000....', required: true }],
  },
  {
    provider: 'wafeq',
    category: 'ecommerce',
    label: 'Wafeq Accounting',
    description: 'Automated WhatsApp e-invoice sharing for MENA & India businesses.',
    configFields: [{ key: 'organization_id', label: 'Wafeq Org ID', placeholder: 'org_...' }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'wfq_...', required: true }],
  },
  {
    provider: 'judgeme',
    category: 'ecommerce',
    label: 'Judge.me Reviews',
    description: 'Collect verified product reviews on WhatsApp automatically after delivery.',
    configFields: [{ key: 'shop_domain', label: 'Shop Domain', placeholder: 'yourstore.myshopify.com', required: true }],
    secretFields: [{ key: 'api_token', label: 'Private Token', placeholder: 'jm_...', required: true }],
  },
  {
    provider: 'calendly',
    category: 'automation',
    label: 'Calendly Scheduling',
    description: 'Trigger WhatsApp appointment reminders and rescheduling links from Calendly.',
    configFields: [{ key: 'event_type_url', label: 'Default Booking URL', placeholder: 'https://calendly.com/team/30min' }],
    secretFields: [{ key: 'access_token', label: 'Personal Access Token', placeholder: 'eyJ...', required: true }],
  },
  {
    provider: 'facebook_lead_forms',
    category: 'ad_attribution',
    label: 'Facebook Lead Forms',
    description: 'Instant WhatsApp greeting & AI qualification for Meta Instant Lead Forms.',
    configFields: [{ key: 'page_id', label: 'Facebook Page ID', placeholder: '1029384756', required: true }],
    secretFields: [{ key: 'page_token', label: 'Page Access Token', placeholder: 'EAAG...', required: true }],
  },
  {
    provider: 'msg91_sms',
    category: 'automation',
    label: 'MSG91 SMS Fallback',
    description: 'DLT-compliant India SMS fallback when WhatsApp delivery fails.',
    configFields: [{ key: 'sender_id', label: 'DLT Sender ID', placeholder: 'FLYONG', required: true }],
    secretFields: [{ key: 'authkey', label: 'MSG91 Authkey', placeholder: 'msg91_...', required: true }],
  },
  {
    provider: 'twilio_sms',
    category: 'automation',
    label: 'Twilio SMS Fallback',
    description: 'Global SMS fallback channel for critical campaign notifications.',
    configFields: [{ key: 'account_sid', label: 'Account SID', placeholder: 'AC...', required: true }],
    secretFields: [{ key: 'auth_token', label: 'Auth Token', placeholder: 'twilio_...', required: true }],
  },
  {
    provider: 'rcs_business',
    category: 'automation',
    label: 'RCS Business Messaging',
    description: 'First-hop verified rich media fallback before SMS.',
    configFields: [{ key: 'webhook_url', label: 'RCS Dispatch Endpoint', placeholder: 'https://rcs.provider.com/send', required: true }],
    secretFields: [{ key: 'api_key', label: 'RCS API Key', placeholder: 'rcs_...' }],
  },
  {
    provider: 'instagram_graph',
    category: 'ad_attribution',
    label: 'Instagram DM & Comment Quickflows',
    description: 'Connect Instagram Business DMs, story replies & Price-Please comments.',
    configFields: [{ key: 'ig_business_id', label: 'Instagram Account ID', placeholder: '178414...', required: true }],
    secretFields: [{ key: 'access_token', label: 'Instagram Graph Token', placeholder: 'IGAA...', required: true }],
  },
  // Wati + Meta Omnichannel Ecosystem
  {
    provider: 'bitrix24',
    category: 'crm',
    label: 'Bitrix24 CRM',
    description: 'Sync Meta & WhatsApp leads, deals and pipelines with Bitrix24.',
    configFields: [{ key: 'webhook_url', label: 'Bitrix24 REST Webhook', placeholder: 'https://company.bitrix24.in/rest/...', required: true }],
    secretFields: [],
  },
  {
    provider: 'kylas',
    category: 'crm',
    label: 'Kylas Sales CRM',
    description: 'Indian SMB CRM sync for qualified Meta & WhatsApp leads.',
    configFields: [{ key: 'base_url', label: 'API Host', placeholder: 'https://api.kylas.io/v1' }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'kylas_...', required: true }],
  },
  {
    provider: 'superleap',
    category: 'crm',
    label: 'Superleap AI CRM',
    description: 'Sync conversational pipeline updates & tasks with Superleap.',
    configFields: [{ key: 'workspace_id', label: 'Workspace ID', placeholder: 'sl_...' }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'sl_key_...', required: true }],
  },
  {
    provider: 'yotpo',
    category: 'ecommerce',
    label: 'Yotpo Reviews & Loyalty',
    description: 'Request WhatsApp reviews & loyalty point redemptions via Yotpo.',
    configFields: [{ key: 'app_key', label: 'App Key', placeholder: 'yotpo_app', required: true }],
    secretFields: [{ key: 'secret_key', label: 'Secret Key', placeholder: 'yotpo_sec', required: true }],
  },
  {
    provider: 'eber',
    category: 'ecommerce',
    label: 'Eber Loyalty',
    description: 'Send loyalty tier rewards & cashback alerts on WhatsApp.',
    configFields: [{ key: 'merchant_id', label: 'Merchant ID', placeholder: 'eb_...' }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'eb_key_...', required: true }],
  },
  {
    provider: 'aitrillion',
    category: 'ecommerce',
    label: 'aiTrillion Marketing',
    description: 'Trigger abandoned cart, loyalty & review flows from aiTrillion.',
    configFields: [{ key: 'site_id', label: 'Site ID', placeholder: 'ai_...' }],
    secretFields: [{ key: 'api_key', label: 'API Key', placeholder: 'ait_...', required: true }],
  },
  {
    provider: 'swipe',
    category: 'ecommerce',
    label: 'Swipe Billing & GST Invoices',
    description: 'Send Swipe GST PDF invoices & UPI links automatically on WhatsApp.',
    configFields: [{ key: 'gstin', label: 'Business GSTIN (optional)', placeholder: '27AAA...' }],
    secretFields: [{ key: 'api_key', label: 'Swipe API Token', placeholder: 'sw_...', required: true }],
  },
  {
    provider: 'socket',
    category: 'automation',
    label: 'MSG91 / Viasocket',
    description: 'No-code workflow automation bridge for Indian SaaS & Meta events.',
    configFields: [{ key: 'webhook_url', label: 'Viasocket Flow URL', placeholder: 'https://flow.sokt.io/func/...', required: true }],
    secretFields: [],
  },
  {
    provider: 'google_ads_ctwa',
    category: 'ad_attribution',
    label: 'Google Ads Click-to-WhatsApp',
    description: 'Attribute & convert Google Search/YouTube Click-to-WhatsApp leads.',
    configFields: [{ key: 'customer_id', label: 'Google Ads Customer ID', placeholder: '123-456-7890', required: true }],
    secretFields: [{ key: 'conversion_token', label: 'Conversion Webhook Secret', placeholder: 'gads_...', required: true }],
  },
  {
    provider: 'tiktok_ads',
    category: 'ad_attribution',
    label: 'TikTok Messaging Ads',
    description: 'Capture Click-to-Messaging leads and fire server-side conversions.',
    configFields: [{ key: 'advertiser_id', label: 'Advertiser ID', placeholder: '701234...', required: true }],
    secretFields: [{ key: 'access_token', label: 'Access Token', placeholder: 'tt_...', required: true }],
  },
]

export interface CrmConnectorRow {
  id: string
  account_id: string
  created_by: string | null
  category: CrmConnectorCategory
  provider: CrmConnectorProvider
  name: string
  is_active: boolean
  config: Record<string, unknown>
  secrets_encrypted: string | null
  last_tested_at: string | null
  last_test_status: string | null
  last_test_error: string | null
  last_synced_at: string | null
  created_at: string
  updated_at: string
}

export interface CrmConnectorPublic extends Omit<CrmConnectorRow, 'secrets_encrypted' | 'created_by'> {
  has_secrets: boolean
  configured_secret_keys: string[]
}

export interface QualificationFieldSpec {
  key: string
  label: string
  required?: boolean
  custom_field_id?: string
}

export type AiSalesAgentRole =
  | 'sales_qualifier'
  | 'travel_concierge'
  | 'support_resolver'
  | 'cart_booking_recovery'
  | 'appointment_scheduler'

export type AiSalesAgentTone =
  | 'professional'
  | 'friendly'
  | 'luxury_concierge'
  | 'multilingual_indian'

export interface AiSalesAgentRow {
  id: string
  account_id: string
  created_by: string | null
  name: string
  role_type: AiSalesAgentRole
  is_active: boolean
  is_default: boolean
  goal_prompt: string
  tone: AiSalesAgentTone
  qualification_fields: QualificationFieldSpec[]
  allowed_tools: string[]
  hot_lead_threshold: number
  auto_sync_crm: boolean
  auto_create_deal: boolean
  created_at: string
  updated_at: string
}

export function getCatalogEntry(provider: string): ConnectorCatalogEntry | undefined {
  return CRM_CONNECTOR_CATALOG.find((c) => c.provider === provider)
}
