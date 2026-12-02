import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  generateAndAttachPaymentLink,
  issueBookingTicket,
  markBookingPaid,
  verifyOrRejectPaymentProof,
} from '@/lib/travel/bookings'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const action = typeof body.action === 'string' ? body.action : null

    if (action === 'send_payment_link') {
      const booking = await generateAndAttachPaymentLink(
        supabase,
        accountId,
        id,
        {
          connectorId:
            typeof body.connector_id === 'string' ? body.connector_id : undefined,
          sendWhatsApp: body.send_whatsapp !== false,
          senderId: userId,
        },
      )
      return NextResponse.json({ booking })
    }

    if (action === 'verify_payment_proof') {
      const decision = body.decision === 'reject' ? 'reject' : 'approve'
      const booking = await verifyOrRejectPaymentProof(
        supabase,
        accountId,
        userId,
        id,
        {
          decision,
          paymentReference:
            typeof body.payment_reference === 'string'
              ? body.payment_reference
              : null,
          rejectionReason:
            typeof body.rejection_reason === 'string'
              ? body.rejection_reason
              : null,
          sendWhatsApp: body.send_whatsapp !== false,
        },
      )
      return NextResponse.json({ booking })
    }

    if (action === 'mark_paid') {
      const { booking } = await markBookingPaid(supabase, accountId, {
        bookingId: id,
        paymentReference:
          typeof body.payment_reference === 'string'
            ? body.payment_reference
            : null,
        paymentProvider:
          typeof body.payment_provider === 'string'
            ? body.payment_provider
            : 'manual',
        actorUserId: userId,
        sendWhatsAppConfirmation: body.send_whatsapp !== false,
      })
      return NextResponse.json({ booking })
    }

    if (action === 'issue_ticket') {
      const booking = await issueBookingTicket(supabase, accountId, userId, id, {
        pnr: typeof body.pnr === 'string' ? body.pnr : null,
        ticket_number:
          typeof body.ticket_number === 'string' ? body.ticket_number : null,
        supplier_ref:
          typeof body.supplier_ref === 'string' ? body.supplier_ref : null,
        voucher_url:
          typeof body.voucher_url === 'string' ? body.voucher_url : null,
        agent_notes:
          typeof body.agent_notes === 'string' ? body.agent_notes : undefined,
        send_whatsapp: body.send_whatsapp !== false,
      })
      return NextResponse.json({ booking })
    }

    // Standard field update (quote amount, notes, status)
    const patch: Record<string, unknown> = {}
    if (body.total_amount !== undefined) {
      patch.total_amount = Math.max(0, Number(body.total_amount) || 0)
    }
    if (typeof body.currency === 'string' && body.currency.trim()) {
      patch.currency = body.currency.trim().toUpperCase()
    }
    if (typeof body.agent_notes === 'string') {
      patch.agent_notes = body.agent_notes
    }
    if (typeof body.status === 'string') {
      patch.status = body.status
    }
    if (typeof body.assigned_agent_id === 'string' || body.assigned_agent_id === null) {
      patch.assigned_agent_id = body.assigned_agent_id
    }

    const { data, error } = await supabase
      .from('travel_bookings')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .maybeSingle()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    if (!data) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    }
    return NextResponse.json({ booking: data })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Request failed'
    if (
      message === 'Booking not found' ||
      message.includes('No active Payment Gateway') ||
      message.includes('Set a booking amount')
    ) {
      return NextResponse.json(
        { error: message },
        { status: message === 'Booking not found' ? 404 : 400 },
      )
    }
    return toErrorResponse(err)
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('agent')
    const { error } = await supabase
      .from('travel_bookings')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ deleted: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
