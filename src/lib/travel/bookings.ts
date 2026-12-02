import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'
import { createPaymentLink } from './payment-providers'
import type {
  BookingSource,
  BookingType,
  FlightOfferSummary,
  TourPackage,
  TravelBooking,
} from './types'

export function generateBookingRef(bookingType: BookingType): string {
  const prefix = bookingType === 'flight' ? 'FLT' : 'TUR'
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const rand = randomBytes(2).toString('hex').toUpperCase()
  return `${prefix}-${datePart}-${rand}`
}

export interface CreateTravelBookingInput {
  booking_type: BookingType
  source?: BookingSource
  created_by?: string | null
  contact_id?: string | null
  conversation_id?: string | null
  assigned_agent_id?: string | null
  tour_package_id?: string | null
  customer_name?: string | null
  customer_phone?: string | null
  customer_email?: string | null
  origin?: string | null
  destination?: string | null
  departure_date?: string | null
  return_date?: string | null
  trip_type?: 'one_way' | 'round_trip' | 'multi_city' | null
  passengers_count?: number
  cabin_class?: string | null
  flight_offer?: FlightOfferSummary | Record<string, unknown> | null
  travel_start_date?: string | null
  travelers_count?: number
  tour_snapshot?: Record<string, unknown> | null
  total_amount: number
  currency?: string
  agent_notes?: string | null
  passenger_details?: Array<Record<string, unknown>>
  create_payment_link?: boolean
  payment_connector_id?: string
  create_deal?: boolean
  quoted_price?: number | null
  net_cost_price?: number | null
  negotiated_price?: number | null
  supplier_provider?: string | null
  supplier_connector_id?: string | null
}

async function notifyAccountAgents(
  db: SupabaseClient,
  args: {
    accountId: string
    type:
      | 'booking_paid_manual_action'
      | 'booking_created'
      | 'booking_payment_proof_received'
    title: string
    body: string
    conversationId?: string | null
    contactId?: string | null
    assignedAgentId?: string | null
    actorUserId?: string | null
  },
): Promise<void> {
  let targetUserIds: string[] = []
  if (args.assignedAgentId) {
    targetUserIds = [args.assignedAgentId]
  } else {
    const { data: members } = await db
      .from('account_members')
      .select('user_id, role')
      .eq('account_id', args.accountId)
      .in('role', ['owner', 'admin', 'agent'])
    targetUserIds = ((members ?? []) as Array<{ user_id: string }>).map(
      (m) => m.user_id,
    )
  }

  if (targetUserIds.length === 0) return

  const rows = targetUserIds.map((uid) => ({
    account_id: args.accountId,
    user_id: uid,
    type: args.type,
    conversation_id: args.conversationId ?? null,
    contact_id: args.contactId ?? null,
    actor_user_id: args.actorUserId ?? null,
    title: args.title,
    body: args.body,
  }))
  await db.from('notifications').insert(rows)
}

function buildBookingAutomationContext(booking: TravelBooking) {
  return {
    conversation_id: booking.conversation_id ?? undefined,
    vars: {
      booking_id: booking.id,
      booking_ref: booking.booking_ref,
      booking_type: booking.booking_type,
      booking_status: booking.status,
      total_amount: String(booking.total_amount),
      currency: booking.currency,
      payment_status: booking.payment_status,
      payment_link_url: booking.payment_link_url ?? '',
      pnr: booking.pnr ?? '',
      ticket_number: booking.ticket_number ?? '',
      origin: booking.origin ?? '',
      destination: booking.destination ?? '',
      departure_date: booking.departure_date ?? '',
    },
  }
}

export async function createTravelBooking(
  db: SupabaseClient,
  accountId: string,
  input: CreateTravelBookingInput,
): Promise<TravelBooking> {
  const bookingRef = generateBookingRef(input.booking_type)
  const currency = (input.currency || 'INR').toUpperCase()
  const totalAmount = Math.max(0, Number(input.total_amount) || 0)

  // Fill contact details if contact_id is given and fields are blank
  let customerName = input.customer_name ?? null
  let customerPhone = input.customer_phone ?? null
  let customerEmail = input.customer_email ?? null
  if (input.contact_id && (!customerName || !customerPhone || !customerEmail)) {
    const { data: contact } = await db
      .from('contacts')
      .select('name, phone, email')
      .eq('id', input.contact_id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (contact) {
      const c = contact as { name?: string; phone?: string; email?: string }
      customerName = customerName || c.name || null
      customerPhone = customerPhone || c.phone || null
      customerEmail = customerEmail || c.email || null
    }
  }

  // Snapshot tour package if linked
  let tourSnapshot = input.tour_snapshot ?? null
  let destination = input.destination ?? null
  let resolvedAmount = totalAmount
  let resolvedCurrency = currency
  if (input.tour_package_id && !tourSnapshot) {
    const { data: pkg } = await db
      .from('tour_packages')
      .select('*')
      .eq('id', input.tour_package_id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (pkg) {
      const tour = pkg as TourPackage
      tourSnapshot = {
        id: tour.id,
        title: tour.title,
        destination: tour.destination,
        duration_days: tour.duration_days,
        duration_nights: tour.duration_nights,
        inclusions: tour.inclusions,
      }
      destination = destination || tour.destination
      if (resolvedAmount === 0 && tour.price_amount > 0) {
        const count = Math.max(1, input.travelers_count ?? 1)
        resolvedAmount = Math.round(Number(tour.price_amount) * count * 100) / 100
        resolvedCurrency = tour.currency || resolvedCurrency
      }
    }
  }

  // Optionally create a CRM deal in the account's first pipeline
  let dealId: string | null = null
  if (input.create_deal) {
    const { data: pipeline } = await db
      .from('pipelines')
      .select('id')
      .eq('account_id', accountId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (pipeline) {
      const { data: stage } = await db
        .from('pipeline_stages')
        .select('id')
        .eq('pipeline_id', (pipeline as { id: string }).id)
        .order('position', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (stage) {
        const title =
          input.booking_type === 'flight'
            ? `Flight ${input.origin ?? ''} -> ${destination ?? ''} (${bookingRef})`
            : `Tour ${String((tourSnapshot as { title?: string } | null)?.title ?? destination ?? '')} (${bookingRef})`
        const { data: deal } = await db
          .from('deals')
          .insert({
            account_id: accountId,
            user_id: input.created_by ?? accountId,
            pipeline_id: (pipeline as { id: string }).id,
            stage_id: (stage as { id: string }).id,
            contact_id: input.contact_id ?? null,
            conversation_id: input.conversation_id ?? null,
            assigned_to: input.assigned_agent_id ?? null,
            title: title.trim(),
            value: resolvedAmount,
            currency: resolvedCurrency,
            status: 'open',
          })
          .select('id')
          .maybeSingle()
        dealId = (deal as { id: string } | null)?.id ?? null
      }
    }
  }

  const initialStatus = resolvedAmount > 0 ? 'quoted' : 'inquiry'
  const { data: inserted, error } = await db
    .from('travel_bookings')
    .insert({
      account_id: accountId,
      created_by: input.created_by ?? null,
      booking_ref: bookingRef,
      booking_type: input.booking_type,
      source: input.source ?? 'manual',
      status: initialStatus,
      contact_id: input.contact_id ?? null,
      conversation_id: input.conversation_id ?? null,
      assigned_agent_id: input.assigned_agent_id ?? null,
      deal_id: dealId,
      tour_package_id: input.tour_package_id ?? null,
      customer_name: customerName,
      customer_phone: customerPhone,
      customer_email: customerEmail,
      origin: input.origin ?? null,
      destination,
      departure_date: input.departure_date || null,
      return_date: input.return_date || null,
      trip_type: input.trip_type ?? 'one_way',
      passengers_count: Math.max(1, input.passengers_count ?? 1),
      cabin_class: input.cabin_class ?? 'economy',
      flight_offer: input.flight_offer ?? null,
      travel_start_date: input.travel_start_date || null,
      travelers_count: Math.max(1, input.travelers_count ?? 1),
      tour_snapshot: tourSnapshot,
      total_amount: resolvedAmount,
      currency: resolvedCurrency,
      payment_status: 'unpaid',
      agent_notes: input.agent_notes ?? null,
      passenger_details: input.passenger_details ?? [],
      quoted_price: input.quoted_price ?? null,
      net_cost_price: input.net_cost_price ?? null,
      negotiated_price: input.negotiated_price ?? null,
      supplier_provider: input.supplier_provider ?? null,
      supplier_connector_id: input.supplier_connector_id ?? null,
    })
    .select('*')
    .single()

  if (error || !inserted) {
    throw new Error(error?.message || 'Failed to create booking')
  }

  let booking = inserted as TravelBooking

  if (input.create_payment_link && resolvedAmount > 0) {
    const desc =
      booking.booking_type === 'flight'
        ? `Flight ${booking.origin ?? ''}-${booking.destination ?? ''} (${booking.booking_ref})`
        : `Tour Package (${booking.booking_ref})`
    const link = await createPaymentLink(db, accountId, {
      booking_id: booking.id,
      booking_ref: booking.booking_ref,
      amount: resolvedAmount,
      currency: resolvedCurrency,
      description: desc,
      customer_name: customerName,
      customer_phone: customerPhone,
      customer_email: customerEmail,
      connector_id: input.payment_connector_id,
    }).catch((err) => {
      console.warn('[travel] payment link creation failed:', err)
      return null
    })

    if (link) {
      const { data: updated } = await db
        .from('travel_bookings')
        .update({
          status: 'awaiting_payment',
          payment_status: 'link_sent',
          payment_provider: link.provider,
          payment_connector_id: link.connector_id,
          payment_link_id: link.payment_link_id,
          payment_link_url: link.payment_link_url,
        })
        .eq('id', booking.id)
        .eq('account_id', accountId)
        .select('*')
        .single()
      if (updated) booking = updated as TravelBooking
    }
  }

  await notifyAccountAgents(db, {
    accountId,
    type: 'booking_created',
    title: `New ${booking.booking_type} booking ${booking.booking_ref}`,
    body: `${customerName || customerPhone || 'Customer'} · ${booking.origin ? `${booking.origin} → ` : ''}${booking.destination || 'Trip'} · ${booking.currency} ${booking.total_amount}`,
    conversationId: booking.conversation_id,
    contactId: booking.contact_id,
    assignedAgentId: booking.assigned_agent_id,
    actorUserId: input.created_by,
  }).catch(() => {})

  void dispatchWebhookEvent(db, accountId, 'booking.created', {
    booking,
  }).catch(() => {})

  const { runAutomationsForTrigger } = await import('@/lib/automations/engine')
  void runAutomationsForTrigger({
    accountId,
    triggerType: 'booking_created',
    contactId: booking.contact_id,
    context: buildBookingAutomationContext(booking),
  }).catch(() => {})

  return booking
}

export async function generateAndAttachPaymentLink(
  db: SupabaseClient,
  accountId: string,
  bookingId: string,
  options?: { connectorId?: string; sendWhatsApp?: boolean; senderId?: string | null },
): Promise<TravelBooking> {
  const { data: row, error } = await db
    .from('travel_bookings')
    .select('*')
    .eq('id', bookingId)
    .eq('account_id', accountId)
    .single()
  if (error || !row) throw new Error('Booking not found')

  const booking = row as TravelBooking
  if (booking.total_amount <= 0) {
    throw new Error('Set a booking amount above 0 before generating a payment link')
  }

  const desc =
    booking.booking_type === 'flight'
      ? `Flight ${booking.origin ?? ''}-${booking.destination ?? ''} (${booking.booking_ref})`
      : `Tour Package (${booking.booking_ref})`

  const link = await createPaymentLink(db, accountId, {
    booking_id: booking.id,
    booking_ref: booking.booking_ref,
    amount: Number(booking.total_amount),
    currency: booking.currency,
    description: desc,
    customer_name: booking.customer_name,
    customer_phone: booking.customer_phone,
    customer_email: booking.customer_email,
    connector_id: options?.connectorId,
  })

  if (!link) {
    throw new Error(
      'No active Payment Gateway connector found. Configure Razorpay, Stripe, or Custom Payment in Settings → Connectors.',
    )
  }

  const { data: updated, error: updErr } = await db
    .from('travel_bookings')
    .update({
      status:
        booking.status === 'paid_pending_booking' || booking.status === 'ticketed'
          ? booking.status
          : 'awaiting_payment',
      payment_status:
        booking.payment_status === 'paid' ? 'paid' : 'link_sent',
      payment_provider: link.provider,
      payment_connector_id: link.connector_id,
      payment_link_id: link.payment_link_id,
      payment_link_url: link.payment_link_url,
    })
    .eq('id', booking.id)
    .eq('account_id', accountId)
    .select('*')
    .single()

  if (updErr || !updated) {
    throw new Error(updErr?.message || 'Failed to save payment link')
  }

  const result = updated as TravelBooking

  if (options?.sendWhatsApp && result.conversation_id) {
    const routeLine =
      result.booking_type === 'flight' && result.origin && result.destination
        ? `\nRoute: ${result.origin} → ${result.destination}${result.departure_date ? ` (${result.departure_date})` : ''}`
        : result.destination
          ? `\nDestination: ${result.destination}`
          : ''
    const paymentSection = link.bank_instructions
      ? `\n${link.bank_instructions}`
      : `\nPay here: ${result.payment_link_url}\n\nOnce payment is completed, our team will book and issue your ${result.booking_type === 'flight' ? 'flight ticket (PNR)' : 'tour voucher'} shortly.`
    const text =
      `Payment Details for Booking ${result.booking_ref}${routeLine}\n` +
      `Total: ${result.currency} ${result.total_amount}` +
      paymentSection
    await sendMessageToConversation(db, accountId, {
      conversationId: result.conversation_id,
      messageType: 'text',
      contentText: text,
      senderId: options.senderId ?? null,
    }).catch((err) => {
      console.warn('[travel] failed to send WhatsApp payment link:', err)
    })
  }

  return result
}

export async function markBookingPaid(
  db: SupabaseClient,
  accountId: string,
  params: {
    bookingId: string
    paymentReference?: string | null
    paymentProvider?: string | null
    actorUserId?: string | null
    sendWhatsAppConfirmation?: boolean
  },
): Promise<{ booking: TravelBooking; alreadyPaid: boolean }> {
  const { data: existing, error } = await db
    .from('travel_bookings')
    .select('*')
    .eq('id', params.bookingId)
    .eq('account_id', accountId)
    .single()
  if (error || !existing) throw new Error('Booking not found')

  const cur = existing as TravelBooking
  if (cur.payment_status === 'paid') {
    return { booking: cur, alreadyPaid: true }
  }

  const nextStatus =
    cur.status === 'ticketed' ? 'ticketed' : 'paid_pending_booking'

  const { data: updated, error: updErr } = await db
    .from('travel_bookings')
    .update({
      status: nextStatus,
      payment_status: 'paid',
      payment_reference: params.paymentReference ?? cur.payment_reference,
      payment_provider: params.paymentProvider ?? cur.payment_provider,
      paid_at: new Date().toISOString(),
    })
    .eq('id', cur.id)
    .eq('account_id', accountId)
    .select('*')
    .single()

  if (updErr || !updated) {
    throw new Error(updErr?.message || 'Failed to mark booking paid')
  }

  const booking = updated as TravelBooking

  // Urgent notification for agent to manually issue flight ticket / tour booking
  await notifyAccountAgents(db, {
    accountId,
    type: 'booking_paid_manual_action',
    title: `Payment received: ${booking.booking_ref} — Manual booking needed`,
    body: `${booking.customer_name || booking.customer_phone || 'Customer'} paid ${booking.currency} ${booking.total_amount}. Book manually and enter PNR/voucher.`,
    conversationId: booking.conversation_id,
    contactId: booking.contact_id,
    assignedAgentId: booking.assigned_agent_id,
    actorUserId: params.actorUserId ?? null,
  }).catch(() => {})

  if (params.sendWhatsAppConfirmation !== false && booking.conversation_id) {
    const text =
      `Payment received for Booking ${booking.booking_ref} (${booking.currency} ${booking.total_amount}).\n` +
      `Our travel desk is now manually finalizing your ${booking.booking_type === 'flight' ? 'flight ticket' : 'tour reservation'} and will send your confirmation & ${booking.booking_type === 'flight' ? 'PNR' : 'voucher'} shortly.`
    await sendMessageToConversation(db, accountId, {
      conversationId: booking.conversation_id,
      messageType: 'text',
      contentText: text,
      senderId: params.actorUserId ?? null,
    }).catch((err) => {
      console.warn('[travel] failed to send WhatsApp payment receipt:', err)
    })
  }

  void dispatchWebhookEvent(db, accountId, 'booking.paid', {
    booking,
  }).catch(() => {})

  const { runAutomationsForTrigger } = await import('@/lib/automations/engine')
  void runAutomationsForTrigger({
    accountId,
    triggerType: 'booking_paid',
    contactId: booking.contact_id,
    context: buildBookingAutomationContext(booking),
  }).catch(() => {})

  return { booking, alreadyPaid: false }
}

export async function issueBookingTicket(
  db: SupabaseClient,
  accountId: string,
  actorUserId: string,
  bookingId: string,
  input: {
    pnr?: string | null
    ticket_number?: string | null
    supplier_ref?: string | null
    voucher_url?: string | null
    agent_notes?: string | null
    send_whatsapp?: boolean
  },
): Promise<TravelBooking> {
  const { data: existing, error } = await db
    .from('travel_bookings')
    .select('*')
    .eq('id', bookingId)
    .eq('account_id', accountId)
    .single()
  if (error || !existing) throw new Error('Booking not found')

  const cur = existing as TravelBooking
  const { data: updated, error: updErr } = await db
    .from('travel_bookings')
    .update({
      status: 'ticketed',
      pnr: input.pnr?.trim() || cur.pnr,
      ticket_number: input.ticket_number?.trim() || cur.ticket_number,
      supplier_ref: input.supplier_ref?.trim() || cur.supplier_ref,
      voucher_url: input.voucher_url?.trim() || cur.voucher_url,
      agent_notes: input.agent_notes !== undefined ? input.agent_notes : cur.agent_notes,
      ticketed_at: new Date().toISOString(),
      ticketed_by: actorUserId,
    })
    .eq('id', bookingId)
    .eq('account_id', accountId)
    .select('*')
    .single()

  if (updErr || !updated) {
    throw new Error(updErr?.message || 'Failed to update booking ticket')
  }

  const booking = updated as TravelBooking

  // Sync linked CRM deal to won if present
  if (booking.deal_id) {
    await db
      .from('deals')
      .update({ status: 'won' })
      .eq('id', booking.deal_id)
      .eq('account_id', accountId)
  }

  if (input.send_whatsapp !== false && booking.conversation_id) {
    const lines = [
      `Your ${booking.booking_type === 'flight' ? 'Flight Booking' : 'Tour Package'} is confirmed!`,
      `Booking Ref: ${booking.booking_ref}`,
    ]
    if (booking.origin && booking.destination) {
      lines.push(
        `Route: ${booking.origin} → ${booking.destination}${booking.departure_date ? ` (${booking.departure_date})` : ''}`,
      )
    } else if (booking.destination) {
      lines.push(`Destination: ${booking.destination}`)
    }
    if (booking.pnr) lines.push(`PNR: ${booking.pnr}`)
    if (booking.ticket_number) lines.push(`Ticket No: ${booking.ticket_number}`)
    if (booking.voucher_url) lines.push(`Voucher / E-Ticket: ${booking.voucher_url}`)
    lines.push(`Thank you for booking with us!`)

    await sendMessageToConversation(db, accountId, {
      conversationId: booking.conversation_id,
      messageType: 'text',
      contentText: lines.join('\n'),
      senderId: actorUserId,
    }).catch((err) => {
      console.warn('[travel] failed to send WhatsApp ticket confirmation:', err)
    })
  }

  void dispatchWebhookEvent(db, accountId, 'booking.ticketed', {
    booking,
  }).catch(() => {})

  const { runAutomationsForTrigger } = await import('@/lib/automations/engine')
  void runAutomationsForTrigger({
    accountId,
    triggerType: 'booking_ticketed',
    contactId: booking.contact_id,
    context: buildBookingAutomationContext(booking),
  }).catch(() => {})

  return booking
}

export async function attachPaymentScreenshotProof(
  db: SupabaseClient,
  accountId: string,
  params: {
    contactId: string
    conversationId: string
    mediaUrl: string
    messageId: string
  },
): Promise<TravelBooking | null> {
  const { data: rows } = await db
    .from('travel_bookings')
    .select('*')
    .eq('account_id', accountId)
    .eq('contact_id', params.contactId)
    .in('status', ['quoted', 'awaiting_payment'])
    .in('payment_status', ['unpaid', 'link_sent', 'proof_submitted'])
    .order('created_at', { ascending: false })
    .limit(1)

  const target = ((rows ?? []) as TravelBooking[])[0]
  if (!target) return null

  const { data: updated, error } = await db
    .from('travel_bookings')
    .update({
      payment_status: 'proof_submitted',
      payment_screenshot_url: params.mediaUrl,
      payment_proof_message_id: params.messageId,
      payment_proof_received_at: new Date().toISOString(),
      payment_rejection_reason: null,
    })
    .eq('id', target.id)
    .eq('account_id', accountId)
    .select('*')
    .single()

  if (error || !updated) return null
  const booking = updated as TravelBooking

  await notifyAccountAgents(db, {
    accountId,
    type: 'booking_payment_proof_received',
    title: `UPI / Bank screenshot received: ${booking.booking_ref}`,
    body: `${booking.customer_name || booking.customer_phone || 'Customer'} sent a payment screenshot for ${booking.currency} ${booking.total_amount}. Open Travel Desk to verify manually.`,
    conversationId: params.conversationId,
    contactId: params.contactId,
    assignedAgentId: booking.assigned_agent_id,
  }).catch(() => {})

  await sendMessageToConversation(db, accountId, {
    conversationId: params.conversationId,
    messageType: 'text',
    contentText:
      `Thank you! We received your payment screenshot for Booking ${booking.booking_ref} (${booking.currency} ${booking.total_amount}).\n` +
      `Our travel desk is verifying the payment manually and will confirm your booking shortly.`,
  }).catch(() => {})

  void dispatchWebhookEvent(db, accountId, 'booking.payment_proof_submitted', {
    booking,
  }).catch(() => {})

  const { runAutomationsForTrigger } = await import('@/lib/automations/engine')
  void runAutomationsForTrigger({
    accountId,
    triggerType: 'booking_payment_proof',
    contactId: params.contactId,
    context: buildBookingAutomationContext(booking),
  }).catch(() => {})

  return booking
}

export async function verifyOrRejectPaymentProof(
  db: SupabaseClient,
  accountId: string,
  actorUserId: string,
  bookingId: string,
  input: {
    decision: 'approve' | 'reject'
    paymentReference?: string | null
    rejectionReason?: string | null
    sendWhatsApp?: boolean
  },
): Promise<TravelBooking> {
  if (input.decision === 'approve') {
    const { booking } = await markBookingPaid(db, accountId, {
      bookingId,
      paymentReference: input.paymentReference ?? null,
      paymentProvider: 'bank_upi',
      actorUserId,
      sendWhatsAppConfirmation: input.sendWhatsApp !== false,
    })
    await db
      .from('travel_bookings')
      .update({ payment_verified_by: actorUserId })
      .eq('id', bookingId)
      .eq('account_id', accountId)
    return { ...booking, payment_verified_by: actorUserId }
  }

  const { data: updated, error } = await db
    .from('travel_bookings')
    .update({
      payment_status: 'link_sent',
      payment_verified_by: actorUserId,
      payment_rejection_reason:
        input.rejectionReason?.trim() || 'Could not verify payment screenshot',
    })
    .eq('id', bookingId)
    .eq('account_id', accountId)
    .select('*')
    .single()

  if (error || !updated) {
    throw new Error(error?.message || 'Booking not found')
  }
  const booking = updated as TravelBooking

  if (input.sendWhatsApp !== false && booking.conversation_id) {
    const reasonText = booking.payment_rejection_reason
      ? ` (${booking.payment_rejection_reason})`
      : ''
    await sendMessageToConversation(db, accountId, {
      conversationId: booking.conversation_id,
      messageType: 'text',
      contentText:
        `We could not verify your payment screenshot for Booking ${booking.booking_ref}${reasonText}.\n` +
        `Please share a clear screenshot showing the UTR / transaction reference number so our team can proceed.`,
      senderId: actorUserId,
    }).catch(() => {})
  }

  return booking
}
