import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import type {
  FlightApiProvider,
  PaymentGatewayProvider,
  TravelConnector,
  TravelConnectorCategory,
  TravelConnectorProvider,
  TravelConnectorPublic,
  TravelConnectorSecrets,
} from './types'

const FLIGHT_PROVIDERS: readonly FlightApiProvider[] = [
  'amadeus',
  'duffel',
  'travelogy',
  'custom_rest',
]
const PAYMENT_PROVIDERS: readonly PaymentGatewayProvider[] = [
  'razorpay',
  'stripe',
  'bank_upi',
  'custom_payment',
]

export function isValidConnectorCategory(
  value: unknown,
): value is TravelConnectorCategory {
  return value === 'flight_api' || value === 'payment_gateway'
}

export function isValidProviderForCategory(
  category: TravelConnectorCategory,
  provider: unknown,
): provider is TravelConnectorProvider {
  if (typeof provider !== 'string') return false
  if (category === 'flight_api') {
    return (FLIGHT_PROVIDERS as readonly string[]).includes(provider)
  }
  return (PAYMENT_PROVIDERS as readonly string[]).includes(provider)
}

export function encryptConnectorSecrets(
  secrets: TravelConnectorSecrets | undefined | null,
): string | null {
  if (!secrets) return null
  const cleaned: Record<string, string> = {}
  for (const [k, v] of Object.entries(secrets)) {
    if (typeof v === 'string' && v.trim()) {
      cleaned[k] = v.trim()
    }
  }
  if (Object.keys(cleaned).length === 0) return null
  return encrypt(JSON.stringify(cleaned))
}

export function decryptConnectorSecrets(
  connector: Pick<TravelConnector, 'secrets_encrypted'>,
): TravelConnectorSecrets {
  if (!connector.secrets_encrypted) return {}
  try {
    const raw = decrypt(connector.secrets_encrypted)
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as TravelConnectorSecrets
  } catch {
    return {}
  }
}

export function sanitizeConnectorForClient(
  connector: TravelConnector,
): TravelConnectorPublic {
  const secrets = decryptConnectorSecrets(connector)
  const keys = Object.entries(secrets)
    .filter(([, v]) => typeof v === 'string' && v.length > 0)
    .map(([k]) => k)
  return {
    id: connector.id,
    account_id: connector.account_id,
    category: connector.category,
    provider: connector.provider,
    name: connector.name,
    is_active: connector.is_active,
    is_default: connector.is_default,
    config: connector.config ?? {},
    has_secrets: keys.length > 0,
    configured_secret_keys: keys,
    last_tested_at: connector.last_tested_at,
    last_test_status: connector.last_test_status,
    last_test_error: connector.last_test_error,
    created_at: connector.created_at,
    updated_at: connector.updated_at,
  }
}

export async function loadConnectorById(
  db: SupabaseClient,
  accountId: string,
  connectorId: string,
): Promise<TravelConnector | null> {
  const { data, error } = await db
    .from('travel_connectors')
    .select('*')
    .eq('id', connectorId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (error || !data) return null
  return data as TravelConnector
}

export async function loadDefaultConnector(
  db: SupabaseClient,
  accountId: string,
  category: TravelConnectorCategory,
  explicitConnectorId?: string,
): Promise<TravelConnector | null> {
  if (explicitConnectorId) {
    const chosen = await loadConnectorById(db, accountId, explicitConnectorId)
    if (chosen && chosen.category === category && chosen.is_active) {
      return chosen
    }
  }

  const { data: defRow } = await db
    .from('travel_connectors')
    .select('*')
    .eq('account_id', accountId)
    .eq('category', category)
    .eq('is_active', true)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(1)

  const rows = (defRow as TravelConnector[] | null) ?? []
  return rows[0] ?? null
}

export async function loadActiveFlightConnectors(
  db: SupabaseClient,
  accountId: string,
  tierFilter?: 'regular' | 'net',
): Promise<TravelConnector[]> {
  const { data } = await db
    .from('travel_connectors')
    .select('*')
    .eq('account_id', accountId)
    .eq('category', 'flight_api')
    .eq('is_active', true)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true })

  const all = (data as TravelConnector[] | null) ?? []
  const sorted = [...all].sort((a, b) => {
    const pa = Number(a.config?.priority ?? 100) || 100
    const pb = Number(b.config?.priority ?? 100) || 100
    return pa - pb
  })
  if (!tierFilter) return sorted

  const filtered = sorted.filter((c) => {
    const tier = (c.config?.fare_tier as string | undefined) || 'both'
    return tier === 'both' || tier === tierFilter
  })
  return filtered.length > 0 ? filtered : sorted
}

export async function testConnectorConnection(
  connector: TravelConnector,
): Promise<{ ok: boolean; message: string }> {
  const secrets = decryptConnectorSecrets(connector)
  const cfg = connector.config ?? {}

  if (connector.provider === 'amadeus') {
    const clientId = secrets.api_key
    const clientSecret = secrets.api_secret
    if (!clientId || !clientSecret) {
      return { ok: false, message: 'Amadeus API Key and API Secret are required.' }
    }
    const env = cfg.environment === 'live' ? 'live' : 'test'
    const baseUrl =
      typeof cfg.base_url === 'string' && cfg.base_url.trim()
        ? cfg.base_url.trim().replace(/\/$/, '')
        : env === 'live'
          ? 'https://api.amadeus.com'
          : 'https://test.api.amadeus.com'
    if (!(await isDeliverableUrl(baseUrl))) {
      return { ok: false, message: 'Base URL is blocked by SSRF policy.' }
    }
    const res = await fetch(`${baseUrl}/v1/security/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      return {
        ok: false,
        message: `Amadeus OAuth failed (${res.status}): ${detail.slice(0, 200)}`,
      }
    }
    return { ok: true, message: `Amadeus (${env}) OAuth token verified.` }
  }

  if (connector.provider === 'duffel') {
    const token = secrets.bearer_token || secrets.api_key
    if (!token) {
      return { ok: false, message: 'Duffel API Access Token is required.' }
    }
    const res = await fetch('https://api.duffel.com/air/airlines?limit=1', {
      headers: {
        Authorization: `Bearer ${token}`,
        'Duffel-Version': 'v2',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      return {
        ok: false,
        message: `Duffel API failed (${res.status}): ${detail.slice(0, 200)}`,
      }
    }
    return { ok: true, message: 'Duffel API connection verified.' }
  }

  if (connector.provider === 'travelogy') {
    const rawSearchUrl =
      typeof cfg.search_url === 'string' ? cfg.search_url.trim() : ''
    const baseUrl =
      typeof cfg.base_url === 'string' ? cfg.base_url.trim().replace(/\/$/, '') : ''
    const searchEndpoint =
      typeof cfg.search_endpoint === 'string' ? cfg.search_endpoint.trim() : ''
    if (!rawSearchUrl && !baseUrl && !searchEndpoint) {
      return {
        ok: false,
        message: 'Travelogy Search_Url (or Base URL) is required.',
      }
    }
    const rawCheckUrl = rawSearchUrl || baseUrl || searchEndpoint
    const checkUrl = rawCheckUrl.startsWith('http://api.travelogy.online/')
      ? `https://${rawCheckUrl.slice('http://'.length)}`
      : rawCheckUrl
    if (!(await isDeliverableUrl(checkUrl))) {
      return { ok: false, message: 'Travelogy URL is blocked by SSRF policy.' }
    }
    const authEndpoint =
      typeof cfg.auth_endpoint === 'string' ? cfg.auth_endpoint.trim() : ''
    if (cfg.auth_mode === 'token_handshake' && authEndpoint) {
      const authUrl = authEndpoint.startsWith('http')
        ? authEndpoint
        : `${baseUrl}${authEndpoint.startsWith('/') ? '' : '/'}${authEndpoint}`
      if (!(await isDeliverableUrl(authUrl))) {
        return { ok: false, message: 'Travelogy Auth URL blocked by SSRF policy.' }
      }
      const res = await fetch(authUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          ClientId: secrets.api_key || secrets.username || '',
          UserName: secrets.username || secrets.api_key || '',
          Password: secrets.password || secrets.api_secret || '',
          ApiKey: secrets.api_key || '',
          ApiSecret: secrets.api_secret || '',
        }),
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) {
        const detail = await res.text().catch(() => '')
        return {
          ok: false,
          message: `Travelogy handshake failed (${res.status}): ${detail.slice(0, 180)}`,
        }
      }
      return { ok: true, message: 'Travelogy authentication handshake verified.' }
    }
    if (!secrets.username && !secrets.api_key && !secrets.bearer_token) {
      return {
        ok: false,
        message: 'Add Travelogy UserId & Password (or API Key / Token).',
      }
    }
    if (
      cfg.auth_mode !== 'token_handshake' &&
      (!cfg.ip_address || !cfg.imei_number)
    ) {
      return {
        ok: false,
        message:
          'Travelogy Client 2.0 Air requires IP_Address and IMEI_Number in connector settings.',
      }
    }
    return {
      ok: true,
      message: 'Travelogy Client 2.0 Air endpoints & Auth_Header passed validation.',
    }
  }

  if (connector.provider === 'bank_upi') {
    const upiId = typeof cfg.upi_id === 'string' ? cfg.upi_id.trim() : ''
    const accountNo =
      typeof cfg.account_number === 'string' ? cfg.account_number.trim() : ''
    const ifsc = typeof cfg.ifsc_code === 'string' ? cfg.ifsc_code.trim() : ''
    if (!upiId && (!accountNo || !ifsc)) {
      return {
        ok: false,
        message: 'Enter either a UPI ID or Bank Account Number + IFSC Code.',
      }
    }
    if (upiId && !/^[\w.\-]+@[\w.\-]+$/.test(upiId)) {
      return {
        ok: false,
        message: 'UPI ID format looks invalid (expected e.g. name@okicici).',
      }
    }
    return {
      ok: true,
      message: 'Bank / UPI details are valid for customer payments.',
    }
  }

  if (connector.provider === 'custom_rest') {
    const searchUrl =
      typeof cfg.flight_search_url === 'string' ? cfg.flight_search_url.trim() : ''
    if (!searchUrl) {
      return { ok: false, message: 'Flight Search URL is required.' }
    }
    if (!(await isDeliverableUrl(searchUrl))) {
      return {
        ok: false,
        message: 'Flight Search URL must be a public HTTPS/HTTP endpoint.',
      }
    }
    return {
      ok: true,
      message: 'Custom REST flight endpoint passed URL & SSRF validation.',
    }
  }

  if (connector.provider === 'razorpay') {
    const keyId = secrets.api_key
    const keySecret = secrets.api_secret
    if (!keyId || !keySecret) {
      return { ok: false, message: 'Razorpay Key ID and Key Secret are required.' }
    }
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64')
    const res = await fetch('https://api.razorpay.com/v1/payment_links?count=1', {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      return {
        ok: false,
        message: `Razorpay check failed (${res.status}): ${detail.slice(0, 200)}`,
      }
    }
    return { ok: true, message: 'Razorpay Payment Links API verified.' }
  }

  if (connector.provider === 'stripe') {
    const secretKey = secrets.api_key || secrets.bearer_token
    if (!secretKey) {
      return { ok: false, message: 'Stripe Secret Key is required.' }
    }
    const res = await fetch('https://api.stripe.com/v1/balance', {
      headers: { Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      return {
        ok: false,
        message: `Stripe check failed (${res.status}): ${detail.slice(0, 200)}`,
      }
    }
    return { ok: true, message: 'Stripe API connection verified.' }
  }

  if (connector.provider === 'custom_payment') {
    const endpoint =
      typeof cfg.payment_link_url === 'string' ? cfg.payment_link_url.trim() : ''
    const templateUrl =
      typeof cfg.template_payment_url === 'string'
        ? cfg.template_payment_url.trim()
        : ''
    if (!endpoint && !templateUrl) {
      return {
        ok: false,
        message:
          'Provide either a Payment Link API Endpoint or a Payment URL Template.',
      }
    }
    const target = endpoint || templateUrl.replace(/\{\{[^}]+\}\}/g, 'test')
    if (!(await isDeliverableUrl(target))) {
      return { ok: false, message: 'Payment URL is blocked by SSRF policy.' }
    }
    return { ok: true, message: 'Custom payment connector configuration valid.' }
  }

  return { ok: false, message: 'Unsupported connector provider.' }
}
