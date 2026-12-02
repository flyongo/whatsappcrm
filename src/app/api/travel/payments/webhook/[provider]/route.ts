import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { decryptConnectorSecrets } from '@/lib/travel/connectors'
import {
  parsePaymentWebhookPayload,
  verifyPaymentWebhookSignature,
} from '@/lib/travel/payment-providers'
import { markBookingPaid } from '@/lib/travel/bookings'
import type { PaymentGatewayProvider, TravelConnector } from '@/lib/travel/types'

const SUPPORTED_PROVIDERS: readonly PaymentGatewayProvider[] = [
  'razorpay',
  'stripe',
  'custom_payment',
]

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params
  if (!(SUPPORTED_PROVIDERS as readonly string[]).includes(provider)) {
    return NextResponse.json({ error: 'Unsupported payment provider' }, { status: 404 })
  }
  const typedProvider = provider as PaymentGatewayProvider

  const rawBody = await readCappedBody(request, 1024 * 1024)
  if (rawBody === null) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 })
  }

  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = parsePaymentWebhookPayload(typedProvider, payload)
  if (!parsed) {
    return NextResponse.json({ error: 'Unrecognized event payload' }, { status: 400 })
  }

  const url = new URL(request.url)
  const connectorIdParam = url.searchParams.get('connector_id')
  const accountIdParam = url.searchParams.get('account_id')

  const db = supabaseAdmin()

  // Resolve the connector (required so we verify against this account's webhook_secret)
  let connectors: TravelConnector[] = []
  if (connectorIdParam) {
    const { data } = await db
      .from('travel_connectors')
      .select('*')
      .eq('id', connectorIdParam)
      .eq('provider', typedProvider)
      .eq('is_active', true)
      .limit(1)
    connectors = (data as TravelConnector[] | null) ?? []
  } else {
    let q = db
      .from('travel_connectors')
      .select('*')
      .eq('provider', typedProvider)
      .eq('is_active', true)
    if (accountIdParam) q = q.eq('account_id', accountIdParam)
    const { data } = await q.limit(20)
    connectors = (data as TravelConnector[] | null) ?? []
  }

  const verifiedConnector = connectors.find((c) => {
    const secrets = decryptConnectorSecrets(c)
    return verifyPaymentWebhookSignature({
      provider: typedProvider,
      rawBody,
      headers: request.headers,
      webhookSecret: secrets.webhook_secret || '',
    })
  })

  if (!verifiedConnector) {
    return NextResponse.json(
      { error: 'Invalid or missing webhook signature' },
      { status: 401 },
    )
  }

  const accountId = verifiedConnector.account_id

  // Resolve the booking scoped strictly to this connector's account_id
  let bookingId: string | null = null
  if (parsed.bookingId) {
    const { data: byId } = await db
      .from('travel_bookings')
      .select('id')
      .eq('id', parsed.bookingId)
      .eq('account_id', accountId)
      .maybeSingle()
    bookingId = (byId as { id: string } | null)?.id ?? null
  }
  if (!bookingId && parsed.paymentLinkId) {
    const { data: byLink } = await db
      .from('travel_bookings')
      .select('id')
      .eq('payment_link_id', parsed.paymentLinkId)
      .eq('account_id', accountId)
      .maybeSingle()
    bookingId = (byLink as { id: string } | null)?.id ?? null
  }
  if (!bookingId && parsed.bookingRef) {
    const { data: byRef } = await db
      .from('travel_bookings')
      .select('id')
      .eq('booking_ref', parsed.bookingRef)
      .eq('account_id', accountId)
      .maybeSingle()
    bookingId = (byRef as { id: string } | null)?.id ?? null
  }

  // Idempotency guard — duplicate provider events return 200 without re-running
  const { error: eventErr } = await db.from('travel_payment_events').insert({
    account_id: accountId,
    booking_id: bookingId,
    connector_id: verifiedConnector.id,
    provider: typedProvider,
    external_event_id: parsed.externalEventId,
    event_type: parsed.eventType,
    status: parsed.isPaid ? 'paid' : 'ignored',
    amount: parsed.amount ?? null,
    currency: parsed.currency ?? null,
    payload,
  })

  if (eventErr) {
    if (eventErr.code === '23505') {
      return NextResponse.json({ ok: true, duplicate: true })
    }
    return NextResponse.json({ error: eventErr.message }, { status: 500 })
  }

  if (parsed.isPaid && bookingId) {
    await markBookingPaid(db, accountId, {
      bookingId,
      paymentReference: parsed.paymentReference ?? parsed.paymentLinkId ?? null,
      paymentProvider: typedProvider,
      sendWhatsAppConfirmation: true,
    })
  }

  return NextResponse.json({ ok: true, booking_id: bookingId, paid: parsed.isPaid })
}
