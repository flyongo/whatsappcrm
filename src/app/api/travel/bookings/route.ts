import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  createTravelBooking,
  generateAndAttachPaymentLink,
} from '@/lib/travel/bookings'
import type { CreateTravelBookingInput } from '@/lib/travel/bookings'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const url = new URL(request.url)
    const status = url.searchParams.get('status')
    const type = url.searchParams.get('type')

    let q = supabase
      .from('travel_bookings')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(200)

    if (status && status !== 'all') q = q.eq('status', status)
    if (type && type !== 'all') q = q.eq('booking_type', type)

    const { data, error } = await q
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ bookings: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as
      | (CreateTravelBookingInput & { send_whatsapp_link?: boolean })
      | null

    if (!body || (body.booking_type !== 'flight' && body.booking_type !== 'tour')) {
      return NextResponse.json(
        { error: 'booking_type must be flight or tour' },
        { status: 400 },
      )
    }

    let booking = await createTravelBooking(supabase, accountId, {
      ...body,
      created_by: userId,
      create_payment_link:
        body.send_whatsapp_link ? false : Boolean(body.create_payment_link),
    })

    if (body.send_whatsapp_link && booking.total_amount > 0) {
      booking = await generateAndAttachPaymentLink(
        supabase,
        accountId,
        booking.id,
        {
          connectorId: body.payment_connector_id,
          sendWhatsApp: true,
          senderId: userId,
        },
      )
    }

    return NextResponse.json({ booking }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
