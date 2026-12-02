import { createHmac, timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import { decryptConnectorSecrets, loadDefaultConnector } from './connectors'
import type {
  PaymentGatewayProvider,
  PaymentLinkInput,
  PaymentLinkResult,
  TravelConnector,
} from './types'

export async function createPaymentLink(
  db: SupabaseClient,
  accountId: string,
  input: PaymentLinkInput,
): Promise<PaymentLinkResult | null> {
  const connector = await loadDefaultConnector(
    db,
    accountId,
    'payment_gateway',
    input.connector_id,
  )
  if (!connector) return null

  if (connector.provider === 'razorpay') {
    return createRazorpayPaymentLink(connector, input)
  }
  if (connector.provider === 'stripe') {
    return createStripeCheckoutLink(connector, input)
  }
  if (connector.provider === 'bank_upi') {
    return createBankUpiPaymentLink(connector, input)
  }
  if (connector.provider === 'custom_payment') {
    return createCustomPaymentLink(connector, input)
  }
  return null
}

export function createBankUpiPaymentLink(
  connector: TravelConnector,
  input: PaymentLinkInput,
): PaymentLinkResult {
  const cfg = connector.config ?? {}
  const upiId = typeof cfg.upi_id === 'string' ? cfg.upi_id.trim() : ''
  const payeeName =
    typeof cfg.payee_name === 'string' && cfg.payee_name.trim()
      ? cfg.payee_name.trim()
      : 'Travel Desk'
  const bankName = typeof cfg.bank_name === 'string' ? cfg.bank_name.trim() : ''
  const accountNo =
    typeof cfg.account_number === 'string' ? cfg.account_number.trim() : ''
  const ifsc = typeof cfg.ifsc_code === 'string' ? cfg.ifsc_code.trim() : ''
  const instructions =
    typeof cfg.instructions === 'string' ? cfg.instructions.trim() : ''

  const amountStr = Number(input.amount || 0).toFixed(2)
  const currency = (input.currency || 'INR').toUpperCase()
  const upiIntentUrl = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${amountStr}&cu=${currency}&tn=${encodeURIComponent(input.booking_ref)}`
    : ''

  const lines: string[] = []
  if (upiId) {
    lines.push(`UPI ID: ${upiId} (${payeeName})`)
    lines.push(`UPI Pay Link: ${upiIntentUrl}`)
  }
  if (accountNo && ifsc) {
    lines.push(
      `Bank Transfer: ${payeeName}${bankName ? ` · ${bankName}` : ''} | A/C: ${accountNo} | IFSC: ${ifsc}`,
    )
  }
  if (instructions) lines.push(instructions)
  lines.push(
    `After paying, please send your payment screenshot here on WhatsApp for quick verification.`,
  )

  return {
    connector_id: connector.id,
    provider: 'bank_upi',
    payment_link_id: input.booking_ref,
    payment_link_url: upiIntentUrl || `upi-bank:${input.booking_ref}`,
    bank_instructions: lines.join('\n'),
  }
}

async function createRazorpayPaymentLink(
  connector: TravelConnector,
  input: PaymentLinkInput,
): Promise<PaymentLinkResult> {
  const secrets = decryptConnectorSecrets(connector)
  if (!secrets.api_key || !secrets.api_secret) {
    throw new Error('Razorpay connector is missing Key ID or Key Secret')
  }
  const amountMinor = Math.max(100, Math.round(input.amount * 100))
  const auth = Buffer.from(`${secrets.api_key}:${secrets.api_secret}`).toString(
    'base64',
  )
  const customer: Record<string, string> = {}
  if (input.customer_name) customer.name = input.customer_name
  if (input.customer_phone) customer.contact = input.customer_phone
  if (input.customer_email) customer.email = input.customer_email

  const body: Record<string, unknown> = {
    amount: amountMinor,
    currency: (input.currency || 'INR').toUpperCase(),
    accept_partial: false,
    reference_id: input.booking_ref,
    description: input.description.slice(0, 200),
    notify: { sms: false, email: false },
    reminder_enable: true,
    notes: {
      booking_id: input.booking_id,
      booking_ref: input.booking_ref,
      account_id: connector.account_id,
    },
  }
  if (Object.keys(customer).length > 0) body.customer = customer
  if (input.success_url) {
    body.callback_url = input.success_url
    body.callback_method = 'get'
  }

  const res = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Razorpay link failed (${res.status}): ${errText.slice(0, 200)}`)
  }
  const json = (await res.json()) as { id?: string; short_url?: string }
  if (!json.id || !json.short_url) {
    throw new Error('Razorpay response missing id or short_url')
  }
  return {
    connector_id: connector.id,
    provider: 'razorpay',
    payment_link_id: json.id,
    payment_link_url: json.short_url,
  }
}

async function createStripeCheckoutLink(
  connector: TravelConnector,
  input: PaymentLinkInput,
): Promise<PaymentLinkResult> {
  const secrets = decryptConnectorSecrets(connector)
  const secretKey = secrets.api_key || secrets.bearer_token
  if (!secretKey) {
    throw new Error('Stripe connector is missing Secret Key')
  }
  const cfg = connector.config ?? {}
  const appUrl =
    typeof cfg.callback_url_override === 'string' && cfg.callback_url_override.trim()
      ? cfg.callback_url_override.trim().replace(/\/$/, '')
      : process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ||
        'https://example.com'

  const form = new URLSearchParams({
    mode: 'payment',
    client_reference_id: input.booking_id,
    success_url: input.success_url || `${appUrl}/travel?paid=${input.booking_ref}`,
    cancel_url: input.cancel_url || `${appUrl}/travel?cancelled=${input.booking_ref}`,
    'line_items[0][price_data][currency]': (input.currency || 'USD').toLowerCase(),
    'line_items[0][price_data][product_data][name]': input.description.slice(0, 120),
    'line_items[0][price_data][unit_amount]': String(
      Math.max(50, Math.round(input.amount * 100)),
    ),
    'line_items[0][quantity]': '1',
    'metadata[booking_id]': input.booking_id,
    'metadata[booking_ref]': input.booking_ref,
    'metadata[account_id]': connector.account_id,
  })
  if (input.customer_email) {
    form.set('customer_email', input.customer_email)
  }

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
    signal: AbortSignal.timeout(12_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Stripe checkout failed (${res.status}): ${errText.slice(0, 200)}`)
  }
  const json = (await res.json()) as { id?: string; url?: string }
  if (!json.id || !json.url) {
    throw new Error('Stripe response missing session id or url')
  }
  return {
    connector_id: connector.id,
    provider: 'stripe',
    payment_link_id: json.id,
    payment_link_url: json.url,
  }
}

async function createCustomPaymentLink(
  connector: TravelConnector,
  input: PaymentLinkInput,
): Promise<PaymentLinkResult> {
  const cfg = connector.config ?? {}
  const secrets = decryptConnectorSecrets(connector)
  const endpoint =
    typeof cfg.payment_link_url === 'string' ? cfg.payment_link_url.trim() : ''

  if (endpoint) {
    if (!(await isDeliverableUrl(endpoint))) {
      throw new Error('Custom payment endpoint blocked by SSRF policy')
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }
    if (secrets.bearer_token) {
      headers.Authorization = `Bearer ${secrets.bearer_token}`
    } else if (secrets.api_key) {
      headers['X-API-Key'] = secrets.api_key
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        booking_id: input.booking_id,
        booking_ref: input.booking_ref,
        amount: input.amount,
        currency: input.currency,
        description: input.description,
        customer_name: input.customer_name,
        customer_phone: input.customer_phone,
        customer_email: input.customer_email,
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(
        `Custom payment link failed (${res.status}): ${errText.slice(0, 200)}`,
      )
    }
    const json = (await res.json()) as {
      id?: string
      payment_link_id?: string
      url?: string
      short_url?: string
      payment_url?: string
    }
    const linkUrl = json.url || json.short_url || json.payment_url
    if (!linkUrl) {
      throw new Error('Custom payment API response missing url')
    }
    return {
      connector_id: connector.id,
      provider: 'custom_payment',
      payment_link_id: json.payment_link_id || json.id || input.booking_ref,
      payment_link_url: linkUrl,
    }
  }

  const templateUrl =
    typeof cfg.template_payment_url === 'string'
      ? cfg.template_payment_url.trim()
      : ''
  if (!templateUrl) {
    throw new Error('Custom payment connector has no endpoint or URL template')
  }
  const rendered = templateUrl
    .replace(/\{\{booking_id\}\}/g, encodeURIComponent(input.booking_id))
    .replace(/\{\{booking_ref\}\}/g, encodeURIComponent(input.booking_ref))
    .replace(/\{\{amount\}\}/g, encodeURIComponent(String(input.amount)))
    .replace(/\{\{currency\}\}/g, encodeURIComponent(input.currency))
  return {
    connector_id: connector.id,
    provider: 'custom_payment',
    payment_link_id: input.booking_ref,
    payment_link_url: rendered,
  }
}

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
  } catch {
    return false
  }
}

export function verifyPaymentWebhookSignature(args: {
  provider: PaymentGatewayProvider
  rawBody: string
  headers: Headers
  webhookSecret: string
}): boolean {
  const { provider, rawBody, headers, webhookSecret } = args
  if (!webhookSecret) return false

  if (provider === 'razorpay') {
    const sig = headers.get('x-razorpay-signature')?.trim() ?? ''
    const expected = createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex')
    return safeEqualHex(sig, expected)
  }

  if (provider === 'stripe') {
    const header = headers.get('stripe-signature') ?? ''
    const parts = Object.fromEntries(
      header.split(',').map((kv) => {
        const idx = kv.indexOf('=')
        return idx === -1 ? [kv.trim(), ''] : [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()]
      }),
    )
    const timestamp = parts.t
    const sig = parts.v1
    if (!timestamp || !sig) return false
    const expected = createHmac('sha256', webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex')
    return safeEqualHex(sig, expected)
  }

  if (provider === 'custom_payment') {
    const sig = headers.get('x-wacrm-payment-signature')?.trim() ?? ''
    if (sig) {
      const clean = sig.startsWith('sha256=') ? sig.slice(7) : sig
      const expected = createHmac('sha256', webhookSecret)
        .update(rawBody)
        .digest('hex')
      return safeEqualHex(clean, expected)
    }
    const auth = headers.get('authorization')?.trim() ?? ''
    if (auth.startsWith('Bearer ')) {
      const token = auth.slice(7).trim()
      if (token.length !== webhookSecret.length) return false
      return timingSafeEqual(Buffer.from(token), Buffer.from(webhookSecret))
    }
    return false
  }

  return false
}

export interface ParsedPaymentWebhookEvent {
  externalEventId: string
  eventType: string
  isPaid: boolean
  bookingId?: string
  bookingRef?: string
  paymentLinkId?: string
  paymentReference?: string
  amount?: number
  currency?: string
}

export function parsePaymentWebhookPayload(
  provider: PaymentGatewayProvider,
  rawPayload: Record<string, unknown>,
): ParsedPaymentWebhookEvent | null {
  if (provider === 'razorpay') {
    const eventType = String(rawPayload.event ?? '')
    const payloadObj = (rawPayload.payload as Record<string, unknown>) ?? {}
    const plink =
      ((payloadObj.payment_link as Record<string, unknown>)?.entity as Record<
        string,
        unknown
      >) ?? {}
    const payment =
      ((payloadObj.payment as Record<string, unknown>)?.entity as Record<
        string,
        unknown
      >) ?? {}
    const notes =
      (plink.notes as Record<string, unknown>) ??
      (payment.notes as Record<string, unknown>) ??
      {}
    const isPaid =
      eventType === 'payment_link.paid' ||
      eventType === 'payment.captured' ||
      plink.status === 'paid'
    const externalId = String(
      payment.id ?? plink.id ?? rawPayload.created_at ?? Date.now(),
    )
    const rawAmount = Number(plink.amount ?? payment.amount ?? 0)
    return {
      externalEventId: `${eventType}:${externalId}`,
      eventType,
      isPaid,
      bookingId: typeof notes.booking_id === 'string' ? notes.booking_id : undefined,
      bookingRef:
        typeof notes.booking_ref === 'string'
          ? notes.booking_ref
          : typeof plink.reference_id === 'string'
            ? plink.reference_id
            : undefined,
      paymentLinkId: typeof plink.id === 'string' ? plink.id : undefined,
      paymentReference: typeof payment.id === 'string' ? payment.id : undefined,
      amount: Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount / 100 : undefined,
      currency:
        typeof (plink.currency ?? payment.currency) === 'string'
          ? String(plink.currency ?? payment.currency).toUpperCase()
          : undefined,
    }
  }

  if (provider === 'stripe') {
    const eventType = String(rawPayload.type ?? '')
    const dataObj =
      ((rawPayload.data as Record<string, unknown>)?.object as Record<
        string,
        unknown
      >) ?? {}
    const metadata = (dataObj.metadata as Record<string, unknown>) ?? {}
    const isPaid =
      eventType === 'checkout.session.completed' &&
      (dataObj.payment_status === 'paid' || dataObj.status === 'complete')
    const externalId = String(rawPayload.id ?? dataObj.id ?? Date.now())
    const rawAmount = Number(dataObj.amount_total ?? 0)
    return {
      externalEventId: externalId,
      eventType,
      isPaid,
      bookingId:
        typeof metadata.booking_id === 'string'
          ? metadata.booking_id
          : typeof dataObj.client_reference_id === 'string'
            ? dataObj.client_reference_id
            : undefined,
      bookingRef:
        typeof metadata.booking_ref === 'string' ? metadata.booking_ref : undefined,
      paymentLinkId: typeof dataObj.id === 'string' ? dataObj.id : undefined,
      paymentReference:
        typeof dataObj.payment_intent === 'string'
          ? dataObj.payment_intent
          : typeof dataObj.id === 'string'
            ? dataObj.id
            : undefined,
      amount: Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount / 100 : undefined,
      currency:
        typeof dataObj.currency === 'string'
          ? dataObj.currency.toUpperCase()
          : undefined,
    }
  }

  // custom_payment
  const eventType = String(rawPayload.event ?? rawPayload.event_type ?? 'payment.paid')
  const status = String(rawPayload.status ?? '').toLowerCase()
  const isPaid =
    status === 'paid' ||
    status === 'succeeded' ||
    status === 'success' ||
    eventType === 'payment.paid'
  const externalId = String(
    rawPayload.event_id ??
      rawPayload.payment_reference ??
      rawPayload.id ??
      Date.now(),
  )
  const rawAmount = Number(rawPayload.amount ?? 0)
  return {
    externalEventId: externalId,
    eventType,
    isPaid,
    bookingId:
      typeof rawPayload.booking_id === 'string' ? rawPayload.booking_id : undefined,
    bookingRef:
      typeof rawPayload.booking_ref === 'string' ? rawPayload.booking_ref : undefined,
    paymentLinkId:
      typeof rawPayload.payment_link_id === 'string'
        ? rawPayload.payment_link_id
        : undefined,
    paymentReference:
      typeof rawPayload.payment_reference === 'string'
        ? rawPayload.payment_reference
        : undefined,
    amount: Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : undefined,
    currency:
      typeof rawPayload.currency === 'string'
        ? rawPayload.currency.toUpperCase()
        : undefined,
  }
}
