import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { searchFlights } from '@/lib/travel/flight-providers'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      origin?: string
      destination?: string
      departure_date?: string
      return_date?: string
      passengers?: number
      adults?: number
      children?: number
      infants?: number
      cabin_class?: 'economy' | 'premium_economy' | 'business' | 'first'
      currency?: string
      connector_id?: string
    } | null

    if (!body?.origin || !body?.destination || !body?.departure_date) {
      return NextResponse.json(
        { error: 'origin, destination, and departure_date are required' },
        { status: 400 },
      )
    }

    const result = await searchFlights(supabase, accountId, {
      origin: body.origin,
      destination: body.destination,
      departure_date: body.departure_date,
      return_date: body.return_date,
      passengers: body.passengers,
      adults: body.adults,
      children: body.children,
      infants: body.infants,
      cabin_class: body.cabin_class,
      currency: body.currency,
      connector_id: body.connector_id,
    })

    return NextResponse.json({
      mode: result.mode,
      offers: result.offers,
      connector_name: result.connector?.name ?? null,
      provider: result.connector?.provider ?? null,
      error: result.error ?? null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
