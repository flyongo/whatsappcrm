import { randomUUID } from 'node:crypto'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import { detectRouteScope } from './fare-rules'
import type {
  FlightOfferSummary,
  PassengerBreakdown,
  TravelConnector,
  TravelConnectorSecrets,
} from './types'

export const TRAVELOGY_PRODUCTION_BASE =
  'https://api.travelogy.online/Flight/AirAPIService.svc/JSONService'

export const TRAVELOGY_OPERATIONS = {
  search: 'Air_Search',
  fareRule: 'Air_FareRule',
  reprice: 'Air_Reprice',
  ticketing: 'Air_Ticketing',
  reprint: 'Air_Reprint',
  ssr: 'Air_GetSSR',
  seatMap: 'Air_GetSeatMap',
} as const

export interface TravelogyAuthHeader {
  UserId: string
  Password: string
  IP_Address: string
  Request_Id: string
  IMEI_Number: string
}

export function generateTravelogyRequestId(reference?: string): string {
  const cleanRef = (reference ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '')
  const suffix = `${Date.now()}${randomUUID().replace(/-/g, '').slice(0, 6)}`
  return cleanRef ? `${cleanRef}-${suffix}` : suffix
}

export function normalizeTravelogyEndpointUrl(
  rawUrl: unknown,
  baseUrl?: string,
  defaultOperation?: string,
): string {
  const raw = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (raw) {
    if (raw.startsWith('http://api.travelogy.online/')) {
      return `https://${raw.slice('http://'.length)}`
    }
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      return raw
    }
    if (baseUrl) {
      const cleanBase = baseUrl.trim().replace(/\/$/, '')
      return `${cleanBase}${raw.startsWith('/') ? '' : '/'}${raw}`
    }
    return raw
  }
  if (baseUrl && defaultOperation) {
    const cleanBase = baseUrl.trim().replace(/\/$/, '')
    return `${cleanBase}/${defaultOperation}`
  }
  return ''
}

export function buildTravelogyAuthHeader(
  connector: TravelConnector,
  secrets: TravelConnectorSecrets,
): TravelogyAuthHeader {
  const cfg = connector.config ?? {}
  const userId =
    secrets.username ||
    secrets.api_key ||
    (typeof cfg.user_id === 'string' ? cfg.user_id : '') ||
    ''
  const password = secrets.password || secrets.api_secret || ''
  const ipAddress =
    (typeof cfg.ip_address === 'string' && cfg.ip_address.trim()) ||
    '127.0.0.1'
  const imeiNumber =
    (typeof cfg.imei_number === 'string' && cfg.imei_number.trim()) ||
    (typeof cfg.imei === 'string' && cfg.imei.trim()) ||
    ''
  const requestIdRef =
    typeof cfg.request_id_ref === 'string' ? cfg.request_id_ref : ''

  return {
    UserId: userId,
    Password: password,
    IP_Address: ipAddress,
    Request_Id: generateTravelogyRequestId(requestIdRef),
    IMEI_Number: imeiNumber,
  }
}

/** Travelogy Air_Search expects MM/DD/YYYY. */
export function formatTravelogyDate(isoDate: string): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return isoDate
  const [, y, m, d] = match
  return `${m}/${d}/${y}`
}

export function mapCabinToTravelogyClass(cabinClass: string): string {
  switch (cabinClass.toLowerCase()) {
    case 'business':
      return '1'
    case 'first':
      return '2'
    case 'premium_economy':
      return '3'
    default:
      return '0'
  }
}

export function buildTravelogyAirSearchPayload(args: {
  authHeader: TravelogyAuthHeader
  origin: string
  destination: string
  departureDate: string
  returnDate?: string
  pax: PassengerBreakdown
  cabinClass: string
  airlineFilter?: string
  inventoryType?: number
  sourceType?: number
  srCitizen?: boolean
  studentFare?: boolean
  defenceFare?: boolean
}): Record<string, unknown> {
  const isDomestic =
    detectRouteScope(args.origin, args.destination) === 'domestic'
  const tripInfo: Array<Record<string, unknown>> = [
    {
      Origin: args.origin.toUpperCase(),
      Destination: args.destination.toUpperCase(),
      TravelDate: formatTravelogyDate(args.departureDate),
      Trip_Id: 0,
    },
  ]
  if (args.returnDate) {
    tripInfo.push({
      Origin: args.destination.toUpperCase(),
      Destination: args.origin.toUpperCase(),
      TravelDate: formatTravelogyDate(args.returnDate),
      Trip_Id: 1,
    })
  }

  return {
    Auth_Header: args.authHeader,
    Travel_Type: isDomestic ? 0 : 1,
    Booking_Type: args.returnDate ? 1 : 0,
    TripInfo: tripInfo,
    Adult_Count: String(args.pax.adults),
    Child_Count: String(args.pax.children),
    Infant_Count: String(args.pax.infants),
    Class_Of_Travel: mapCabinToTravelogyClass(args.cabinClass),
    InventoryType: args.inventoryType ?? 0,
    Source_Type: args.sourceType ?? 0,
    SrCitizen_Search: Boolean(args.srCitizen),
    StudentFare_Search: Boolean(args.studentFare),
    DefenceFare_Search: Boolean(args.defenceFare),
    Filtered_Airline: [{ Airline_Code: args.airlineFilter ?? '' }],
  }
}

function asArray<T>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[]
  if (val && typeof val === 'object') return [val as T]
  return []
}

function parseFareDetailsTotals(
  fareObj: Record<string, unknown>,
  pax: PassengerBreakdown,
): { published: number; net: number; currency: string } {
  const details = asArray<Record<string, unknown>>(fareObj.FareDetails)
  if (details.length === 0) {
    const pub =
      Number(
        fareObj.PublishedFare ??
          fareObj.Total_Amount ??
          fareObj.TotalFare ??
          0,
      ) || 0
    const net =
      Number(
        fareObj.OfferedFare ??
          fareObj.NetFare ??
          fareObj.Total_Amount ??
          pub,
      ) || pub
    return {
      published: pub,
      net,
      currency: String(fareObj.Currency_Code ?? fareObj.Currency ?? 'INR'),
    }
  }

  let totalPublished = 0
  let totalNet = 0
  let currency = 'INR'

  for (const d of details) {
    if (typeof d.Currency_Code === 'string' && d.Currency_Code.trim()) {
      currency = d.Currency_Code.trim()
    }
    const paxType = Number(d.PAX_Type ?? 0)
    const count =
      paxType === 1
        ? pax.children
        : paxType === 2
          ? pax.infants
          : pax.adults
    if (count <= 0) continue

    const unitTotal = Number(d.Total_Amount ?? 0) || 0
    const netCommission = Number(d.Net_Commission ?? 0) || 0
    const promoDiscount = Number(d.Promo_Discount ?? 0) || 0
    const unitNet = Math.max(0, unitTotal - netCommission - promoDiscount)

    totalPublished += unitTotal * count
    totalNet += unitNet * count
  }

  // Fallback if PAX_Type rows didn't match counts (e.g. single aggregate row)
  if (totalPublished === 0 && details[0]) {
    const d = details[0]
    const unitTotal = Number(d.Total_Amount ?? 0) || 0
    const netCommission = Number(d.Net_Commission ?? 0) || 0
    const promoDiscount = Number(d.Promo_Discount ?? 0) || 0
    totalPublished = unitTotal
    totalNet = Math.max(0, unitTotal - netCommission - promoDiscount)
  }

  return {
    published: Math.round(totalPublished * 100) / 100,
    net: Math.round(totalNet * 100) / 100,
    currency,
  }
}

export function parseTravelogyAirSearchResponse(args: {
  json: Record<string, unknown>
  origin: string
  destination: string
  departureDate: string
  cabinClass: string
  currency: string
  fareMode: 'quoted' | 'net'
  pax: PassengerBreakdown
}): FlightOfferSummary[] {
  const { json, pax, fareMode } = args
  const searchKey =
    typeof json.Search_Key === 'string' ? json.Search_Key : undefined

  const tripDetails = asArray<Record<string, unknown>>(json.TripDetails)
  const offers: FlightOfferSummary[] = []

  for (const trip of tripDetails) {
    const flights = asArray<Record<string, unknown>>(trip.Flights)
    for (let fIdx = 0; fIdx < flights.length; fIdx += 1) {
      const flt = flights[fIdx]
      const segments = asArray<Record<string, unknown>>(flt.Segments)
      const firstSeg = segments[0] ?? {}
      const lastSeg = segments[segments.length - 1] ?? firstSeg

      const carrierCode = String(
        flt.Airline_Code ?? firstSeg.Airline_Code ?? '',
      ).toUpperCase()
      const airlineName = String(
        firstSeg.Airline_Name ?? carrierCode ?? 'Travelogy',
      )
      const rawFlightNo = String(
        firstSeg.Flight_Number ?? flt.Flight_Number ?? '',
      ).trim()
      const flightNumber = rawFlightNo
        ? rawFlightNo.toUpperCase().startsWith(carrierCode)
          ? rawFlightNo.toUpperCase()
          : `${carrierCode}${rawFlightNo}`
        : `${carrierCode || 'TRV'}-${fIdx + 1}`

      const faresList = asArray<Record<string, unknown>>(flt.Fares)
      const faresToEmit = faresList.length > 0 ? faresList : [flt]

      for (let fareIdx = 0; fareIdx < faresToEmit.length; fareIdx += 1) {
        const fareObj = faresToEmit[fareIdx]
        const totals = parseFareDetailsTotals(fareObj, pax)
        if (totals.published <= 0 && totals.net <= 0) continue

        const productClass =
          typeof fareObj.ProductClass === 'string' && fareObj.ProductClass.trim()
            ? fareObj.ProductClass.trim()
            : undefined
        const fareId =
          typeof fareObj.Fare_Id === 'string' ? fareObj.Fare_Id : undefined
        const flightKey =
          typeof flt.Flight_Key === 'string' ? flt.Flight_Key : undefined

        offers.push({
          id: `${String(flt.Flight_Id ?? flt.ResultIndex ?? fIdx)}_${fareId ?? fareIdx}`,
          provider: 'travelogy',
          airline: productClass ? `${airlineName} (${productClass})` : airlineName,
          airline_code: carrierCode || undefined,
          flight_number: flightNumber,
          origin: String(
            firstSeg.Origin ?? flt.Origin ?? args.origin,
          ).toUpperCase(),
          destination: String(
            lastSeg.Destination ?? flt.Destination ?? args.destination,
          ).toUpperCase(),
          departure_at: String(
            firstSeg.Departure_DateTime ?? args.departureDate,
          ),
          arrival_at: String(
            lastSeg.Arrival_DateTime ?? args.departureDate,
          ),
          duration:
            typeof firstSeg.Duration === 'string'
              ? firstSeg.Duration
              : undefined,
          stops: Math.max(0, segments.length - 1),
          base_price: fareMode === 'net' ? totals.net : totals.published,
          published_price: totals.published,
          net_price: totals.net,
          total_price: fareMode === 'net' ? totals.net : totals.published,
          currency: totals.currency || args.currency,
          cabin_class: args.cabinClass,
          raw_offer: {
            Search_Key: searchKey,
            Flight_Key: flightKey,
            Flight_Id: flt.Flight_Id,
            Fare_Id: fareId,
            ProductClass: productClass,
            Refundable: fareObj.Refundable,
            Seats_Available: fareObj.Seats_Available,
            FareDetails: fareObj.FareDetails,
          },
        })
      }
    }
  }

  return offers
}

export async function postTravelogyOperation(args: {
  connector: TravelConnector
  secrets: TravelConnectorSecrets
  endpointConfigKey:
    | 'search_url'
    | 'fare_rule_url'
    | 'reprice_url'
    | 'ticketing_url'
    | 'reprint_url'
    | 'ssr_url'
    | 'seatmap_url'
  defaultOperation: string
  body: Record<string, unknown>
  timeoutMs?: number
}): Promise<Record<string, unknown>> {
  const cfg = args.connector.config ?? {}
  const baseUrl =
    typeof cfg.base_url === 'string' && cfg.base_url.trim()
      ? cfg.base_url.trim()
      : TRAVELOGY_PRODUCTION_BASE
  const rawEndpoint =
    cfg[args.endpointConfigKey] ??
    (args.endpointConfigKey === 'search_url' ? cfg.search_endpoint : undefined)

  const url = normalizeTravelogyEndpointUrl(
    rawEndpoint,
    baseUrl,
    args.defaultOperation,
  )

  if (!url || !(await isDeliverableUrl(url))) {
    throw new Error(
      `Travelogy ${args.defaultOperation} URL is missing or blocked by SSRF policy`,
    )
  }

  const authHeader = buildTravelogyAuthHeader(args.connector, args.secrets)
  const payload = {
    Auth_Header: authHeader,
    ...args.body,
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    redirect: 'manual',
    signal: AbortSignal.timeout(args.timeoutMs ?? 15_000),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(
      `Travelogy ${args.defaultOperation} failed (${res.status}): ${errText.slice(0, 180)}`,
    )
  }

  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  const respHeader = json.Response_Header as Record<string, unknown> | undefined
  if (respHeader?.Error_Code && String(respHeader.Error_Code) !== '0000') {
    throw new Error(
      `Travelogy ${args.defaultOperation} error ${String(respHeader.Error_Code)}: ${String(respHeader.Error_Desc ?? 'Unknown error')}`,
    )
  }
  return json
}

export type TravelogyDetailAction = 'fare_rule' | 'reprice' | 'ssr' | 'seatmap'

export async function fetchTravelogyFlightDetails(args: {
  connector: TravelConnector
  secrets: TravelConnectorSecrets
  action: TravelogyDetailAction
  searchKey: string
  flightKey: string
  fareId?: string
}): Promise<Record<string, unknown>> {
  const { connector, secrets, action, searchKey, flightKey, fareId } = args

  if (action === 'fare_rule') {
    return postTravelogyOperation({
      connector,
      secrets,
      endpointConfigKey: 'fare_rule_url',
      defaultOperation: TRAVELOGY_OPERATIONS.fareRule,
      body: {
        Search_Key: searchKey,
        Flight_Key: flightKey,
        ...(fareId ? { Fare_Id: fareId } : {}),
      },
    })
  }

  if (action === 'reprice') {
    return postTravelogyOperation({
      connector,
      secrets,
      endpointConfigKey: 'reprice_url',
      defaultOperation: TRAVELOGY_OPERATIONS.reprice,
      body: {
        Search_Key: searchKey,
        AirRepriceRequests: [
          {
            Flight_Key: flightKey,
            ...(fareId ? { Fare_Id: fareId } : {}),
          },
        ],
      },
    })
  }

  if (action === 'ssr') {
    return postTravelogyOperation({
      connector,
      secrets,
      endpointConfigKey: 'ssr_url',
      defaultOperation: TRAVELOGY_OPERATIONS.ssr,
      body: {
        Search_Key: searchKey,
        AirSSRRequestDetails: [
          {
            Flight_Key: flightKey,
            ...(fareId ? { Fare_Id: fareId } : {}),
          },
        ],
      },
    })
  }

  return postTravelogyOperation({
    connector,
    secrets,
    endpointConfigKey: 'seatmap_url',
    defaultOperation: TRAVELOGY_OPERATIONS.seatMap,
    body: {
      Search_Key: searchKey,
      Flight_Keys: [flightKey],
    },
  })
}
