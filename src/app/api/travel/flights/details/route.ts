import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  decryptConnectorSecrets,
  loadDefaultConnector,
} from '@/lib/travel/connectors'
import {
  fetchTravelogyFlightDetails,
  type TravelogyDetailAction,
} from '@/lib/travel/travelogy-client'

const VALID_ACTIONS = new Set<TravelogyDetailAction>([
  'fare_rule',
  'reprice',
  'ssr',
  'seatmap',
])

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      connector_id?: string
      action?: TravelogyDetailAction
      search_key?: string
      flight_key?: string
      fare_id?: string
    } | null

    if (
      !body?.connector_id ||
      !body?.action ||
      !VALID_ACTIONS.has(body.action) ||
      !body.search_key ||
      !body.flight_key
    ) {
      return NextResponse.json(
        {
          error:
            'connector_id, valid action (fare_rule|reprice|ssr|seatmap), search_key, and flight_key are required',
        },
        { status: 400 },
      )
    }

    const connector = await loadDefaultConnector(
      supabase,
      accountId,
      'flight_api',
      body.connector_id,
    )
    if (!connector) {
      return NextResponse.json(
        { error: 'Flight connector not found or inactive' },
        { status: 404 },
      )
    }

    if (connector.provider !== 'travelogy') {
      return NextResponse.json(
        { error: 'Live FareRule / Reprice / SSR / SeatMap is currently supported for Travelogy connectors' },
        { status: 400 },
      )
    }

    const secrets = decryptConnectorSecrets(connector)
    const data = await fetchTravelogyFlightDetails({
      connector,
      secrets,
      action: body.action,
      searchKey: body.search_key,
      flightKey: body.flight_key,
      fareId: body.fare_id,
    })

    return NextResponse.json({
      action: body.action,
      connector_name: connector.name,
      data,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
