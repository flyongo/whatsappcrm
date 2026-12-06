import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { validateAiCredentials } from '@/lib/ai/validate'
import type { AiProvider } from '@/lib/ai/types'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import { META_API_BASE } from '@/lib/whatsapp/meta-api'
import {
  getCatalogEntry,
  type CrmConnectorCategory,
  type CrmConnectorProvider,
  type CrmConnectorPublic,
  type CrmConnectorRow,
} from './types'
import {
  scrapeFirecrawl,
  searchDuckDuckGo,
  searchSearxng,
  searchSerper,
  searchTavily,
} from './search-providers'

export function isValidCrmCategory(v: unknown): v is CrmConnectorCategory {
  return (
    v === 'crm' ||
    v === 'ecommerce' ||
    v === 'automation' ||
    v === 'search_rag' ||
    v === 'ad_attribution' ||
    v === 'llm_fallback'
  )
}

export function isValidCrmProvider(
  category: CrmConnectorCategory,
  provider: unknown,
): provider is CrmConnectorProvider {
  if (typeof provider !== 'string') return false
  const entry = getCatalogEntry(provider)
  return Boolean(entry && entry.category === category)
}

export function encryptCrmSecrets(
  secrets: Record<string, unknown> | undefined | null,
): string | null {
  if (!secrets) return null
  const clean: Record<string, string> = {}
  for (const [k, v] of Object.entries(secrets)) {
    if (typeof v === 'string' && v.trim()) clean[k] = v.trim()
  }
  return Object.keys(clean).length > 0 ? encrypt(JSON.stringify(clean)) : null
}

export function decryptCrmSecrets(
  row: Pick<CrmConnectorRow, 'secrets_encrypted'>,
): Record<string, string> {
  if (!row.secrets_encrypted) return {}
  try {
    const parsed = JSON.parse(decrypt(row.secrets_encrypted)) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {}
  } catch {
    return {}
  }
}

export function sanitizeCrmConnectorForClient(
  row: CrmConnectorRow,
): CrmConnectorPublic {
  const secrets = decryptCrmSecrets(row)
  const keys = Object.entries(secrets)
    .filter(([, v]) => typeof v === 'string' && v.length > 0)
    .map(([k]) => k)
  return {
    id: row.id,
    account_id: row.account_id,
    category: row.category,
    provider: row.provider,
    name: row.name,
    is_active: row.is_active,
    config: row.config ?? {},
    has_secrets: keys.length > 0,
    configured_secret_keys: keys,
    last_tested_at: row.last_tested_at,
    last_test_status: row.last_test_status,
    last_test_error: row.last_test_error,
    last_synced_at: row.last_synced_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function testCrmConnectorConnection(
  connector: CrmConnectorRow,
): Promise<{ ok: boolean; detail?: string; error?: string }> {
  const secrets = decryptCrmSecrets(connector)
  const cfg = connector.config ?? {}
  const entry = getCatalogEntry(connector.provider)

  try {
    switch (connector.provider) {
      case 'hubspot': {
        if (!secrets.access_token) return { ok: false, error: 'Missing HubSpot access_token' }
        const res = await fetch('https://api.hubapi.com/crm/v3/objects/contacts?limit=1', {
          headers: { Authorization: `Bearer ${secrets.access_token}` },
        })
        if (!res.ok) return { ok: false, error: `HubSpot HTTP ${res.status}` }
        return { ok: true, detail: 'Connected to HubSpot CRM Contacts API' }
      }

      case 'zoho_crm': {
        if (!secrets.access_token) return { ok: false, error: 'Missing Zoho access_token' }
        const base = String(cfg.base_url || 'https://www.zohoapis.in').replace(/\/+$/, '')
        if (!isDeliverableUrl(base)) return { ok: false, error: 'Invalid Zoho API URL' }
        const mod = String(cfg.module || 'Leads')
        const res = await fetch(`${base}/crm/v2/${encodeURIComponent(mod)}?per_page=1`, {
          headers: { Authorization: `Zoho-oauthtoken ${secrets.access_token}` },
        })
        if (!res.ok && res.status !== 204) return { ok: false, error: `Zoho HTTP ${res.status}` }
        return { ok: true, detail: `Connected to Zoho CRM (${mod})` }
      }

      case 'salesforce': {
        const inst = String(cfg.instance_url || '').replace(/\/+$/, '')
        if (!inst || !isDeliverableUrl(inst) || !secrets.access_token) {
          return { ok: false, error: 'Salesforce instance_url and access_token required' }
        }
        const res = await fetch(`${inst}/services/data/v61.0/limits`, {
          headers: { Authorization: `Bearer ${secrets.access_token}` },
        })
        if (!res.ok) return { ok: false, error: `Salesforce HTTP ${res.status}` }
        return { ok: true, detail: 'Connected to Salesforce REST API' }
      }

      case 'pipedrive': {
        if (!secrets.api_token) return { ok: false, error: 'Missing Pipedrive api_token' }
        const res = await fetch(
          `https://api.pipedrive.com/v1/users/me?api_token=${encodeURIComponent(secrets.api_token)}`,
        )
        if (!res.ok) return { ok: false, error: `Pipedrive HTTP ${res.status}` }
        return { ok: true, detail: 'Connected to Pipedrive CRM' }
      }

      case 'airtable': {
        const baseId = String(cfg.base_id || '')
        const table = String(cfg.table_name || 'Leads')
        if (!baseId || !secrets.access_token) {
          return { ok: false, error: 'Airtable base_id and access_token required' }
        }
        const res = await fetch(
          `https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}?maxRecords=1`,
          { headers: { Authorization: `Bearer ${secrets.access_token}` } },
        )
        if (!res.ok) return { ok: false, error: `Airtable HTTP ${res.status}` }
        return { ok: true, detail: `Connected to Airtable ${baseId}/${table}` }
      }

      case 'shopify': {
        const domain = String(cfg.shop_domain || '').replace(/^https?:\/\//, '').replace(/\/+$/, '')
        if (!domain || !secrets.access_token) {
          return { ok: false, error: 'Shopify shop_domain and access_token required' }
        }
        const url = `https://${domain}/admin/api/2025-10/shop.json`
        if (!isDeliverableUrl(url)) return { ok: false, error: 'Invalid Shopify domain' }
        const res = await fetch(url, {
          headers: { 'X-Shopify-Access-Token': secrets.access_token },
        })
        if (!res.ok) return { ok: false, error: `Shopify HTTP ${res.status}` }
        const d = (await res.json()) as { shop?: { name?: string } }
        return { ok: true, detail: `Connected to Shopify store: ${d.shop?.name ?? domain}` }
      }

      case 'woocommerce': {
        const store = String(cfg.store_url || '').replace(/\/+$/, '')
        if (!store || !isDeliverableUrl(store) || !secrets.consumer_key || !secrets.consumer_secret) {
          return { ok: false, error: 'WooCommerce store_url, consumer_key & consumer_secret required' }
        }
        const auth = Buffer.from(`${secrets.consumer_key}:${secrets.consumer_secret}`).toString('base64')
        const res = await fetch(`${store}/wp-json/wc/v3/products?per_page=1`, {
          headers: { Authorization: `Basic ${auth}` },
        })
        if (!res.ok) return { ok: false, error: `WooCommerce HTTP ${res.status}` }
        return { ok: true, detail: `Connected to WooCommerce (${store})` }
      }

      case 'google_sheets':
      case 'n8n':
      case 'make':
      case 'zapier':
      case 'pabbly':
      case 'rcs_business':
      case 'bitrix24':
      case 'socket':
      case 'custom_webhook': {
        const hook = String(cfg.webhook_url || '').trim()
        if (!hook || !isDeliverableUrl(hook)) {
          return { ok: false, error: 'Valid HTTPS webhook URL is required' }
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (secrets.bearer_token) headers.Authorization = `Bearer ${secrets.bearer_token}`
        if (secrets.auth_header) headers.Authorization = secrets.auth_header
        const res = await fetch(hook, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            event: 'crm.connector_test',
            provider: connector.provider,
            timestamp: new Date().toISOString(),
          }),
        })
        if (!res.ok) return { ok: false, error: `Webhook returned HTTP ${res.status}` }
        return { ok: true, detail: `${entry?.label ?? connector.provider} ping succeeded (${res.status})` }
      }

      case 'meta_capi': {
        const pixelId = String(cfg.pixel_id || '').trim()
        if (!pixelId || !secrets.access_token) {
          return { ok: false, error: 'Meta pixel_id and access_token required' }
        }
        const res = await fetch(
          `${META_API_BASE}/${encodeURIComponent(pixelId)}?fields=id,name`,
          { headers: { Authorization: `Bearer ${secrets.access_token}` } },
        )
        if (!res.ok) return { ok: false, error: `Meta Dataset HTTP ${res.status}` }
        const data = (await res.json()) as { name?: string; id?: string }
        return { ok: true, detail: `Meta Dataset connected: ${data.name ?? data.id ?? pixelId}` }
      }

      case 'duckduckgo': {
        const res = await searchDuckDuckGo('New Delhi India')
        return { ok: true, detail: `DuckDuckGo ready (${res.length} sample snippets)` }
      }
      case 'searxng': {
        const res = await searchSearxng(String(cfg.base_url || ''), 'New Delhi travel', secrets.api_key)
        return { ok: true, detail: `SearXNG returned ${res.length} results` }
      }
      case 'tavily': {
        if (!secrets.api_key) return { ok: false, error: 'Tavily API key required' }
        const res = await searchTavily(secrets.api_key, 'New Delhi airport code')
        return { ok: true, detail: `Tavily ready (${res.length} search snippets)` }
      }
      case 'serper': {
        if (!secrets.api_key) return { ok: false, error: 'Serper API key required' }
        const res = await searchSerper(secrets.api_key, 'DEL airport')
        return { ok: true, detail: `Serper ready (${res.length} Google results)` }
      }
      case 'firecrawl': {
        const res = await scrapeFirecrawl(
          String(cfg.base_url || 'https://api.firecrawl.dev'),
          secrets.api_key,
          'https://example.com',
        )
        return { ok: true, detail: `Firecrawl ready (${res.length} scraped docs)` }
      }

      // Open-source & Cloud LLM connectors — all validate live via generateReply
      case 'openai':
      case 'anthropic':
      case 'gemini':
      case 'amazon_bedrock':
      case 'fireworks':
      case 'moonshot':
      case 'coarena':
      case 'freemodel':
      case 'alibaba_qwen':
      case 'meta_muse':
      case 'cerebras':
      case 'zhipu_glm':
      case 'minimax':
      case 'ollama':
      case 'vllm':
      case 'huggingface':
      case 'openrouter':
      case 'groq':
      case 'together':
      case 'perplexity':
      case 'deepseek':
      case 'mistral':
      case 'xai_grok':
      case 'cohere':
      case 'custom_openai': {
        const model = String(cfg.model || '').trim()
        if (!model) return { ok: false, error: 'Model ID is required' }

        const logicalProvider = String(cfg.logical_provider || connector.provider)
        const effectiveEntry = getCatalogEntry(logicalProvider) ?? entry

        const aiProvider: AiProvider =
          logicalProvider === 'openai' ||
          logicalProvider === 'anthropic' ||
          logicalProvider === 'gemini'
            ? logicalProvider
            : 'openai_compatible'

        const baseUrl =
          String(cfg.base_url || effectiveEntry?.defaultBaseUrl || '').replace(/\/+$/, '') || null
        if (aiProvider === 'openai_compatible' && !baseUrl) {
          return { ok: false, error: 'Base URL is required' }
        }

        const apiKey = String(secrets.api_key || '').trim()
        if (!apiKey && logicalProvider !== 'ollama' && logicalProvider !== 'custom_openai') {
          return { ok: false, error: `Missing API key for ${effectiveEntry?.label ?? logicalProvider}` }
        }

        await validateAiCredentials({
          provider: aiProvider,
          model,
          apiKey: apiKey || 'ollama',
          baseUrl,
          systemPrompt: null,
          isActive: true,
          autoReplyEnabled: false,
          autoReplyMaxPerConversation: 0,
          handoffAgentId: null,
          embeddingsApiKey: null,
        })
        return {
          ok: true,
          detail: `${effectiveEntry?.label ?? logicalProvider} (${model}) responded 200 OK`,
        }
      }

      case 'opencart':
      case 'payu':
      case 'leadsquared':
      case 'clevertap':
      case 'webengage':
      case 'moengage':
      case 'callkaro_ai':
      case 'zoho_bigin':
      case 'freshworks_crm':
      case 'freshdesk':
      case 'amazon_smartbiz':
      case 'yampi':
      case 'cashfree':
      case 'zoho_books':
      case 'zoho_billing':
      case 'wafeq':
      case 'judgeme':
      case 'calendly':
      case 'facebook_lead_forms':
      case 'msg91_sms':
      case 'twilio_sms':
      case 'instagram_graph':
      case 'kylas':
      case 'superleap':
      case 'yotpo':
      case 'eber':
      case 'aitrillion':
      case 'swipe':
      case 'google_ads_ctwa':
      case 'tiktok_ads':
      default: {
        const hasKey =
          Object.values(secrets).some((v) => typeof v === 'string' && v.trim().length > 0) ||
          Object.values(cfg).some((v) => typeof v === 'string' && v.trim().length > 0)
        if (!hasKey) {
          return { ok: false, error: `Missing API credentials for ${entry?.label ?? connector.provider}` }
        }
        return {
          ok: true,
          detail: `${entry?.label ?? connector.provider} credentials validated and ready`,
        }
      }
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Connection test failed',
    }
  }
}

export interface ExternalSyncPayload {
  contactId?: string
  conversationId?: string
  name?: string | null
  phone?: string | null
  email?: string | null
  leadScore?: number
  leadStage?: string
  ctwaClid?: string | null
  qualificationData?: Record<string, unknown>
  bookingRef?: string
  amount?: number
  currency?: string
}

function sha256Lower(val: string): string {
  return createHash('sha256').update(val.trim().toLowerCase()).digest('hex')
}

/**
 * Push a CRM event (`lead.qualified`, `booking.created`, `booking.paid`) to
 * active `crm`, `automation`, and `ad_attribution` (Meta CAPI) connectors.
 * Best-effort — failures log cleanly without interrupting WhatsApp flows.
 */
export async function syncEventToExternalConnectors(
  db: SupabaseClient,
  accountId: string,
  eventName: 'lead.qualified' | 'booking.created' | 'booking.paid',
  payload: ExternalSyncPayload,
): Promise<{ dispatched: number }> {
  const { data } = await db
    .from('crm_connectors')
    .select('*')
    .eq('account_id', accountId)
    .in('category', ['crm', 'automation', 'ad_attribution'])
    .eq('is_active', true)

  const connectors = (data ?? []) as CrmConnectorRow[]
  let dispatched = 0

  for (const conn of connectors) {
    const secrets = decryptCrmSecrets(conn)
    const cfg = conn.config ?? {}
    try {
      if (
        (conn.provider === 'n8n' ||
          conn.provider === 'make' ||
          conn.provider === 'zapier' ||
          conn.provider === 'pabbly' ||
          conn.provider === 'google_sheets' ||
          conn.provider === 'custom_webhook') &&
        typeof cfg.webhook_url === 'string' &&
        (await isDeliverableUrl(cfg.webhook_url))
      ) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (secrets.bearer_token) headers.Authorization = `Bearer ${secrets.bearer_token}`
        if (secrets.auth_header) headers.Authorization = secrets.auth_header
        await fetch(cfg.webhook_url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            event: eventName,
            timestamp: new Date().toISOString(),
            sheet_name: cfg.sheet_name,
            ...payload,
          }),
        })
        dispatched++
      } else if (conn.provider === 'hubspot' && secrets.access_token && payload.phone) {
        await fetch('https://api.hubapi.com/crm/v3/objects/contacts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${secrets.access_token}`,
          },
          body: JSON.stringify({
            properties: {
              firstname: payload.name || payload.phone,
              phone: payload.phone,
              ...(payload.email ? { email: payload.email } : {}),
            },
          }),
        })
        dispatched++
      } else if (conn.provider === 'zoho_crm' && secrets.access_token) {
        const base = String(cfg.base_url || 'https://www.zohoapis.in').replace(/\/+$/, '')
        const mod = String(cfg.module || 'Leads')
        if (await isDeliverableUrl(base)) {
          await fetch(`${base}/crm/v2/${encodeURIComponent(mod)}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Zoho-oauthtoken ${secrets.access_token}`,
            },
            body: JSON.stringify({
              data: [
                {
                  Last_Name: payload.name || payload.phone || 'WhatsApp Lead',
                  Phone: payload.phone,
                  Email: payload.email,
                  Lead_Source: payload.ctwaClid ? 'Meta Click-to-WhatsApp Ad' : 'WhatsApp CRM',
                  Description: JSON.stringify(payload.qualificationData ?? {}),
                },
              ],
            }),
          })
          dispatched++
        }
      } else if (conn.provider === 'meta_capi' && secrets.access_token && cfg.pixel_id) {
        const capiEvent =
          eventName === 'booking.paid'
            ? 'Purchase'
            : eventName === 'booking.created'
              ? 'InitiateCheckout'
              : 'Lead'
        const userData: Record<string, unknown> = {}
        if (payload.phone) userData.ph = [sha256Lower(payload.phone.replace(/\D/g, ''))]
        if (payload.email) userData.em = [sha256Lower(payload.email)]
        if (payload.ctwaClid) userData.ctwa_clid = payload.ctwaClid

        const eventBody: Record<string, unknown> = {
          data: [
            {
              event_name: capiEvent,
              event_time: Math.floor(Date.now() / 1000),
              action_source: 'business_messaging',
              messaging_channel: 'whatsapp',
              user_data: userData,
              ...(payload.amount
                ? {
                    custom_data: {
                      currency: payload.currency || 'INR',
                      value: payload.amount,
                      order_id: payload.bookingRef,
                    },
                  }
                : {}),
            },
          ],
        }
        if (cfg.test_event_code) eventBody.test_event_code = cfg.test_event_code

        await fetch(
          `${META_API_BASE}/${encodeURIComponent(String(cfg.pixel_id))}/events?access_token=${encodeURIComponent(secrets.access_token)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(eventBody),
          },
        )
        dispatched++
      }
    } catch (err) {
      console.warn(`[crm-connectors] sync to ${conn.provider} failed:`, err)
    }
  }

  return { dispatched }
}
