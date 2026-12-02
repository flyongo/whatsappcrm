import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { negotiateBestNetFare } from '@/lib/travel/flight-providers'
import type { FlightOfferSummary } from '@/lib/travel/types'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      quoted_offer?: FlightOfferSummary
      departure_date?: string
      return_date?: string
      passengers?: number
      cabin_class?: 'economy' | 'premium_economy' | 'business' | 'first'
      currency?: string
    } | null

    if (!body?.quoted_offer || !body.departure_date) {
      return NextResponse.json(
        { error: 'quoted_offer and departure_date are required' },
        { status: 400 },
      )
    }

    const result = await negotiateBestNetFare(supabase, accountId, {
      quotedOffer: body.quoted_offer,
      departure_date: body.departure_date,
      return_date: body.return_date,
      passengers: body.passengers,
      cabin_class: body.cabin_class,
      currency: body.currency,
    })

    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
