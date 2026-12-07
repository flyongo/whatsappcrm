import type { SupabaseClient } from '@supabase/supabase-js'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import {
  decryptConnectorSecrets,
  loadActiveFlightConnectors,
  loadDefaultConnector,
} from './connectors'
import {
  computeAllNegotiatedFares,
  computeQuotedFareBreakdown,
  loadAccountFareRules,
  normalizePassengerBreakdown,
  selectMatchingFareRule,
  type NegotiatedFareOutcome,
} from './fare-rules'
import {
  buildTravelogyAirSearchPayload,
  parseTravelogyAirSearchResponse,
  postTravelogyOperation,
} from './travelogy-client'
import type {
  FareTier,
  FlightOfferSummary,
  FlightSearchInput,
  PassengerBreakdown,
  PlatformFeeOverride,
  TravelConnector,
} from './types'

export function normalizeIataCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase()
  const codeMatch = cleaned.match(/\b([A-Z]{3})\b/)
  return codeMatch ? codeMatch[1] : cleaned.slice(0, 3)
}

export function normalizeTravelDate(raw: string): string | null {
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (dmy) {
    const [, d, m, y] = dmy
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  return null
}

export function applyMarkup(basePrice: number, markupPercent: unknown): number {
  const pct =
    typeof markupPercent === 'number' && Number.isFinite(markupPercent)
      ? markupPercent
      : typeof markupPercent === 'string' && markupPercent.trim()
        ? Number(markupPercent)
        : 0
  if (!Number.isFinite(pct) || pct <= 0) return Math.round(basePrice * 100) / 100
  return Math.round(basePrice * (1 + pct / 100) * 100) / 100
}

/** Read a dot-separated path like `data.offers.0.price` from an object. */
export function readJsonPath(obj: unknown, path: string): unknown {
  if (!path) return obj
  const parts = path.split('.').filter(Boolean)
  let cur: unknown = obj
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined
    }
    if (Array.isArray(cur)) {
      const idx = Number(part)
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined
      cur = cur[idx]
    } else {
      cur = (cur as Record<string, unknown>)[part]
    }
  }
  return cur
}

export function formatFlightListTitle(offer: FlightOfferSummary): string {
  const priceStr = `${offer.currency} ${Math.round(offer.total_price)}`
  const carrier = offer.flight_number || offer.airline || 'Flight'
  const raw = `${carrier} · ${priceStr}`
  return raw.length <= 24 ? raw : raw.slice(0, 24)
}

export function formatFlightListDescription(offer: FlightOfferSummary): string {
  const depTime = offer.departure_at.includes('T')
    ? offer.departure_at.split('T')[1].slice(0, 5)
    : offer.departure_at.slice(0, 16)
  const arrTime = offer.arrival_at.includes('T')
    ? offer.arrival_at.split('T')[1].slice(0, 5)
    : offer.arrival_at.slice(0, 16)
  const stopLabel =
    offer.stops === 0 ? 'Non-stop' : `${offer.stops} stop${offer.stops > 1 ? 's' : ''}`
  const raw = `${offer.origin}-${offer.destination} ${depTime}-${arrTime} · ${stopLabel}${offer.duration ? ` · ${offer.duration}` : ''}`
  return raw.length <= 72 ? raw : raw.slice(0, 72)
}

export async function searchFlights(
  db: SupabaseClient,
  accountId: string,
  input: FlightSearchInput & { fare_mode?: 'quoted' | 'net' },
): Promise<{
  offers: FlightOfferSummary[]
  connector: TravelConnector | null
  mode: 'live_api' | 'offline'
  error?: string
}> {
  const fareMode = input.fare_mode ?? 'quoted'
  const connectors = input.connector_id
    ? (() => loadDefaultConnector(db, accountId, 'flight_api', input.connector_id))()
    : null

  const activeConnectors = input.connector_id
    ? await connectors!.then((c) => (c ? [c] : []))
    : await loadActiveFlightConnectors(
        db,
        accountId,
        fareMode === 'net' ? 'net' : 'regular',
      )

  if (activeConnectors.length === 0) {
    return { offers: [], connector: null, mode: 'offline' }
  }
  const primaryConnector = activeConnectors[0]

  const origin = normalizeIataCode(input.origin)
  const destination = normalizeIataCode(input.destination)
  const departureDate = normalizeTravelDate(input.departure_date)
  if (!origin || origin.length !== 3 || !destination || destination.length !== 3) {
    return {
      offers: [],
      connector: primaryConnector,
      mode: 'live_api',
      error: 'Origin and destination must be 3-letter IATA airport codes (e.g. DEL, BOM).',
    }
  }
  if (!departureDate) {
    return {
      offers: [],
      connector: primaryConnector,
      mode: 'live_api',
      error: 'Departure date must be YYYY-MM-DD (or DD/MM/YYYY).',
    }
  }

  const returnDate = input.return_date
    ? normalizeTravelDate(input.return_date) ?? undefined
    : undefined
  const pax = normalizePassengerBreakdown(input)
  const passengers = Math.max(1, Math.min(9, pax.adults + pax.children + pax.infants))
  const currency = (
    input.currency ||
    (typeof primaryConnector.config?.currency === 'string' &&
      primaryConnector.config.currency) ||
    'INR'
  ).toUpperCase()
  const cabinClass = input.cabin_class || 'economy'

  const rules = await loadAccountFareRules(db, accountId)

  const settled = await Promise.allSettled(
    activeConnectors.map((conn) =>
      searchSingleConnector(conn, {
        origin,
        destination,
        departure_date: departureDate,
        return_date: returnDate,
        passengers,
        pax,
        cabin_class: cabinClass,
        currency,
        fareMode,
      }),
    ),
  )

  const allOffers: FlightOfferSummary[] = []
  const errors: string[] = []
  for (let i = 0; i < settled.length; i += 1) {
    const res = settled[i]
    const conn = activeConnectors[i]
    if (res.status === 'fulfilled') {
      const connTier =
        (conn.config?.fare_tier as FareTier | undefined) || 'both'
      for (const rawOffer of res.value) {
        const rule = selectMatchingFareRule(
          rules,
          rawOffer.origin,
          rawOffer.destination,
          rawOffer.airline_code,
        )
        const published = rawOffer.published_price ?? rawOffer.base_price
        const net = rawOffer.net_price ?? rawOffer.base_price
        const breakdown = computeQuotedFareBreakdown({
          basePublishedPrice: published,
          rule,
          connectorConfig: conn.config,
          origin: rawOffer.origin,
          destination: rawOffer.destination,
          pax,
        })
        allOffers.push({
          ...rawOffer,
          connector_id: conn.id,
          connector_name: conn.name,
          fare_tier: connTier,
          published_price: published,
          net_price: net,
          total_price: fareMode === 'net' ? net : breakdown.final_total,
          fare_breakdown: fareMode === 'net' ? undefined : breakdown,
        })
      }
    } else {
      errors.push(
        res.reason instanceof Error ? res.reason.message : 'Flight search failed',
      )
    }
  }

  allOffers.sort((a, b) => a.total_price - b.total_price)
  return {
    offers: allOffers.slice(0, 8),
    connector: primaryConnector,
    mode: 'live_api',
    error: allOffers.length === 0 ? errors[0] : undefined,
  }
}

export async function negotiateBestNetFare(
  db: SupabaseClient,
  accountId: string,
  input: {
    quotedOffer: FlightOfferSummary
    departure_date: string
    return_date?: string
    passengers?: number
    adults?: number
    children?: number
    infants?: number
    cabin_class?: 'economy' | 'premium_economy' | 'business' | 'first'
    currency?: string
    platform_fee_override?: PlatformFeeOverride
  },
): Promise<{
  outcome: NegotiatedFareOutcome | null
  outcomes: NegotiatedFareOutcome[]
  checked_connectors: number
  error?: string
}> {
  const netConnectors = await loadActiveFlightConnectors(db, accountId, 'net')
  const rules = await loadAccountFareRules(db, accountId)
  const matchingRule = selectMatchingFareRule(
    rules,
    input.quotedOffer.origin,
    input.quotedOffer.destination,
    input.quotedOffer.airline_code,
  )

  const pax = normalizePassengerBreakdown(
    input.adults !== undefined || input.children !== undefined || input.infants !== undefined
      ? input
      : input.quotedOffer.fare_breakdown?.passengers ?? { passengers: input.passengers },
  )
  const passengers = Math.max(1, Math.min(9, pax.adults + pax.children + pax.infants))
  const cabinClass =
    input.cabin_class ||
    (input.quotedOffer.cabin_class as
      | 'economy'
      | 'premium_economy'
      | 'business'
      | 'first') ||
    'economy'
  const currency = (
    input.currency ||
    input.quotedOffer.currency ||
    'INR'
  ).toUpperCase()

  const settled = await Promise.allSettled(
    netConnectors.map((conn) =>
      searchSingleConnector(conn, {
        origin: input.quotedOffer.origin,
        destination: input.quotedOffer.destination,
        departure_date: input.departure_date,
        return_date: input.return_date,
        passengers,
        pax,
        cabin_class: cabinClass,
        currency,
        fareMode: 'net',
      }).then((offers) =>
        offers.map((o) => ({
          ...o,
          connector_id: conn.id,
          connector_name: conn.name,
        })),
      ),
    ),
  )

  const netOffers: FlightOfferSummary[] = []
  for (const r of settled) {
    if (r.status === 'fulfilled') netOffers.push(...r.value)
  }

  const outcomes = computeAllNegotiatedFares({
    quotedOffer: input.quotedOffer,
    netOffers,
    rule: matchingRule,
    pax,
    includePlatformFee: true,
    platformFeeOverride: input.platform_fee_override,
  })
  const outcome = outcomes[0] ?? null

  return {
    outcome,
    outcomes,
    checked_connectors: netConnectors.length,
    error:
      outcome === null
        ? 'No lower net fare returned by active net-fare connectors.'
        : undefined,
  }
}

async function searchSingleConnector(
  connector: TravelConnector,
  params: {
    origin: string
    destination: string
    departure_date: string
    return_date?: string
    passengers: number
    pax?: PassengerBreakdown
    cabin_class: 'economy' | 'premium_economy' | 'business' | 'first'
    currency: string
    fareMode: 'quoted' | 'net'
  },
): Promise<FlightOfferSummary[]> {
  if (connector.provider === 'amadeus') return searchAmadeus(connector, params)
  if (connector.provider === 'duffel') return searchDuffel(connector, params)
  if (connector.provider === 'travelogy') {
    return searchTravelogy(connector, params)
  }
  if (connector.provider === 'custom_rest') {
    return searchCustomRest(connector, params)
  }
  return []
}

async function searchAmadeus(
  connector: TravelConnector,
  params: {
    origin: string
    destination: string
    departure_date: string
    return_date?: string
    passengers: number
    cabin_class: string
    currency: string
  },
): Promise<FlightOfferSummary[]> {
  const secrets = decryptConnectorSecrets(connector)
  if (!secrets.api_key || !secrets.api_secret) {
    throw new Error('Amadeus connector is missing API Key or API Secret')
  }
  const cfg = connector.config ?? {}
  const env = cfg.environment === 'live' ? 'live' : 'test'
  const baseUrl =
    typeof cfg.base_url === 'string' && cfg.base_url.trim()
      ? cfg.base_url.trim().replace(/\/$/, '')
      : env === 'live'
        ? 'https://api.amadeus.com'
        : 'https://test.api.amadeus.com'

  if (!(await isDeliverableUrl(baseUrl))) {
    throw new Error('Amadeus base URL blocked by SSRF policy')
  }

  const tokenRes = await fetch(`${baseUrl}/v1/security/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: secrets.api_key,
      client_secret: secrets.api_secret,
    }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!tokenRes.ok) {
    throw new Error(`Amadeus auth failed (${tokenRes.status})`)
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string }
  if (!tokenJson.access_token) {
    throw new Error('Amadeus auth did not return access_token')
  }

  const query = new URLSearchParams({
    originLocationCode: params.origin,
    destinationLocationCode: params.destination,
    departureDate: params.departure_date,
    adults: String(params.passengers),
    currencyCode: params.currency,
    travelClass: params.cabin_class.toUpperCase(),
    max: '8',
  })
  if (params.return_date) {
    query.set('returnDate', params.return_date)
  }

  const res = await fetch(`${baseUrl}/v2/shopping/flight-offers?${query.toString()}`, {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Amadeus search failed (${res.status}): ${errText.slice(0, 180)}`)
  }

  const payload = (await res.json()) as {
    data?: Array<Record<string, unknown>>
    dictionaries?: { carriers?: Record<string, string> }
  }
  const carriers = payload.dictionaries?.carriers ?? {}
  const offers = Array.isArray(payload.data) ? payload.data : []

  return offers.slice(0, 8).map((raw, idx) => {
    const itineraries = (raw.itineraries as Array<Record<string, unknown>>) ?? []
    const firstItin = itineraries[0] ?? {}
    const segments = (firstItin.segments as Array<Record<string, unknown>>) ?? []
    const firstSeg = segments[0] ?? {}
    const lastSeg = segments[segments.length - 1] ?? firstSeg
    const dep = (firstSeg.departure as Record<string, unknown>) ?? {}
    const arr = (lastSeg.arrival as Record<string, unknown>) ?? {}
    const carrierCode = String(firstSeg.carrierCode ?? '')
    const flightNo = `${carrierCode}${String(firstSeg.number ?? '')}`.trim()
    const priceObj = (raw.price as Record<string, unknown>) ?? {}
    const basePrice = Number(priceObj.total ?? 0) || 0
    const offerCurrency = String(priceObj.currency ?? params.currency)

    return {
      id: String(raw.id ?? `amadeus_${idx}`),
      provider: 'amadeus',
      airline: carriers[carrierCode] || carrierCode || 'Airline',
      flight_number: flightNo || carrierCode || `FLT-${idx + 1}`,
      origin: String(dep.iataCode ?? params.origin),
      destination: String(arr.iataCode ?? params.destination),
      departure_at: String(dep.at ?? params.departure_date),
      arrival_at: String(arr.at ?? params.departure_date),
      duration:
        typeof firstItin.duration === 'string'
          ? firstItin.duration.replace(/^PT/, '').toLowerCase()
          : undefined,
      stops: Math.max(0, segments.length - 1),
      base_price: basePrice,
      total_price: applyMarkup(basePrice, cfg.default_markup_percent),
      currency: offerCurrency,
      cabin_class: params.cabin_class,
      raw_offer: raw,
    }
  })
}

async function searchDuffel(
  connector: TravelConnector,
  params: {
    origin: string
    destination: string
    departure_date: string
    return_date?: string
    passengers: number
    cabin_class: string
    currency: string
  },
): Promise<FlightOfferSummary[]> {
  const secrets = decryptConnectorSecrets(connector)
  const token = secrets.bearer_token || secrets.api_key
  if (!token) {
    throw new Error('Duffel connector is missing API Token')
  }
  const cfg = connector.config ?? {}
  const slices: Array<Record<string, string>> = [
    {
      origin: params.origin,
      destination: params.destination,
      departure_date: params.departure_date,
    },
  ]
  if (params.return_date) {
    slices.push({
      origin: params.destination,
      destination: params.origin,
      departure_date: params.return_date,
    })
  }

  const res = await fetch(
    'https://api.duffel.com/air/offer_requests?return_offers=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Duffel-Version': 'v2',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        data: {
          slices,
          passengers: Array.from({ length: params.passengers }, () => ({
            type: 'adult',
          })),
          cabin_class: params.cabin_class,
        },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  )
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Duffel search failed (${res.status}): ${errText.slice(0, 180)}`)
  }
  const json = (await res.json()) as {
    data?: { offers?: Array<Record<string, unknown>> }
  }
  const offers = Array.isArray(json.data?.offers) ? json.data.offers : []
  return offers.slice(0, 8).map((raw, idx) => {
    const slicesList = (raw.slices as Array<Record<string, unknown>>) ?? []
    const firstSlice = slicesList[0] ?? {}
    const segments = (firstSlice.segments as Array<Record<string, unknown>>) ?? []
    const firstSeg = segments[0] ?? {}
    const lastSeg = segments[segments.length - 1] ?? firstSeg
    const carrier = (firstSeg.marketing_carrier as Record<string, unknown>) ?? {}
    const carrierCode = String(carrier.iata_code ?? '')
    const flightNo = `${carrierCode}${String(firstSeg.marketing_carrier_flight_number ?? '')}`.trim()
    const basePrice = Number(raw.total_amount ?? 0) || 0

    return {
      id: String(raw.id ?? `duffel_${idx}`),
      provider: 'duffel',
      airline: String(carrier.name ?? (carrierCode || 'Airline')),
      flight_number: flightNo || carrierCode || `FLT-${idx + 1}`,
      origin: String(
        (firstSeg.origin as Record<string, unknown> | undefined)?.iata_code ??
          params.origin,
      ),
      destination: String(
        (lastSeg.destination as Record<string, unknown> | undefined)?.iata_code ??
          params.destination,
      ),
      departure_at: String(firstSeg.departing_at ?? params.departure_date),
      arrival_at: String(lastSeg.arriving_at ?? params.departure_date),
      duration:
        typeof firstSlice.duration === 'string'
          ? firstSlice.duration.replace(/^PT/, '').toLowerCase()
          : undefined,
      stops: Math.max(0, segments.length - 1),
      base_price: basePrice,
      total_price: applyMarkup(basePrice, cfg.default_markup_percent),
      currency: String(raw.total_currency ?? params.currency),
      cabin_class: params.cabin_class,
      raw_offer: raw,
    }
  })
}

async function searchCustomRest(
  connector: TravelConnector,
  params: {
    origin: string
    destination: string
    departure_date: string
    return_date?: string
    passengers: number
    cabin_class: string
    currency: string
  },
): Promise<FlightOfferSummary[]> {
  const cfg = connector.config ?? {}
  const secrets = decryptConnectorSecrets(connector)
  const rawUrl =
    typeof cfg.flight_search_url === 'string' ? cfg.flight_search_url.trim() : ''
  if (!rawUrl) {
    throw new Error('Custom flight connector has no flight_search_url configured')
  }
  const method = cfg.search_method === 'POST' ? 'POST' : 'GET'

  const urlObj = new URL(rawUrl)
  if (method === 'GET') {
    urlObj.searchParams.set('origin', params.origin)
    urlObj.searchParams.set('destination', params.destination)
    urlObj.searchParams.set('departure_date', params.departure_date)
    if (params.return_date) urlObj.searchParams.set('return_date', params.return_date)
    urlObj.searchParams.set('passengers', String(params.passengers))
    urlObj.searchParams.set('cabin_class', params.cabin_class)
    urlObj.searchParams.set('currency', params.currency)
  }

  const finalUrl = urlObj.toString()
  if (!(await isDeliverableUrl(finalUrl))) {
    throw new Error('Custom flight endpoint URL is blocked by SSRF policy')
  }

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (secrets.bearer_token) {
    headers.Authorization = `Bearer ${secrets.bearer_token}`
  } else if (secrets.api_key) {
    headers['X-API-Key'] = secrets.api_key
  }
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(finalUrl, {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(params) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(
      `Custom flight API failed (${res.status}): ${errText.slice(0, 180)}`,
    )
  }
  const json = (await res.json()) as unknown
  const responsePath =
    typeof cfg.response_path === 'string' && cfg.response_path.trim()
      ? cfg.response_path.trim()
      : 'offers'
  const candidate =
    readJsonPath(json, responsePath) ??
    (Array.isArray(json) ? json : readJsonPath(json, 'data'))
  const rows = Array.isArray(candidate)
    ? (candidate as Array<Record<string, unknown>>)
    : []

  return rows.slice(0, 8).map((row, idx) => {
    const basePrice =
      Number(row.price ?? row.total_price ?? row.amount ?? 0) || 0
    return {
      id: String(row.id ?? `custom_${idx}`),
      provider: 'custom_rest',
      airline: String(row.airline ?? row.carrier ?? 'Airline'),
      flight_number: String(row.flight_number ?? row.code ?? `FLT-${idx + 1}`),
      origin: String(row.origin ?? params.origin),
      destination: String(row.destination ?? params.destination),
      departure_at: String(row.departure_at ?? row.departure ?? params.departure_date),
      arrival_at: String(row.arrival_at ?? row.arrival ?? params.departure_date),
      duration: typeof row.duration === 'string' ? row.duration : undefined,
      stops: Number(row.stops ?? 0) || 0,
      base_price: basePrice,
      published_price: basePrice,
      net_price: Number(row.net_price ?? row.offered_fare ?? basePrice) || basePrice,
      total_price: applyMarkup(basePrice, cfg.default_markup_percent),
      currency: String(row.currency ?? params.currency),
      cabin_class: String(row.cabin_class ?? params.cabin_class),
      raw_offer: row,
    }
  })
}

async function searchTravelogy(
  connector: TravelConnector,
  params: {
    origin: string
    destination: string
    departure_date: string
    return_date?: string
    passengers: number
    pax?: PassengerBreakdown
    cabin_class: string
    currency: string
    fareMode: 'quoted' | 'net'
  },
): Promise<FlightOfferSummary[]> {
  const cfg = connector.config ?? {}
  const secrets = decryptConnectorSecrets(connector)
  const pax = params.pax ?? { adults: params.passengers, children: 0, infants: 0 }

  // Client 2.0 Air (Auth_Header + Air_Search -> TripDetails.Flights)
  if (cfg.auth_mode !== 'token_handshake') {
    const authHeader = {
      UserId:
        secrets.username ||
        secrets.api_key ||
        (typeof cfg.user_id === 'string' ? cfg.user_id : '') ||
        '',
      Password: secrets.password || secrets.api_secret || '',
      IP_Address:
        (typeof cfg.ip_address === 'string' && cfg.ip_address.trim()) ||
        '127.0.0.1',
      Request_Id: `${typeof cfg.request_id_ref === 'string' && cfg.request_id_ref.trim() ? cfg.request_id_ref.trim() : 'FLY'}-${Date.now()}`,
      IMEI_Number:
        (typeof cfg.imei_number === 'string' && cfg.imei_number.trim()) ||
        (typeof cfg.imei === 'string' && cfg.imei.trim()) ||
        '',
    }
    const payload = buildTravelogyAirSearchPayload({
      authHeader,
      origin: params.origin,
      destination: params.destination,
      departureDate: params.departure_date,
      returnDate: params.return_date,
      pax,
      cabinClass: params.cabin_class,
      inventoryType:
        typeof cfg.inventory_type === 'number' ? cfg.inventory_type : 0,
      sourceType: typeof cfg.source_type === 'number' ? cfg.source_type : 0,
      srCitizen: Boolean(cfg.sr_citizen_search),
      studentFare: Boolean(cfg.student_fare_search),
      defenceFare: Boolean(cfg.defence_fare_search),
    })
    const json = await postTravelogyOperation({
      connector,
      secrets,
      endpointConfigKey: 'search_url',
      defaultOperation: 'Air_Search',
      body: payload,
    })
    return parseTravelogyAirSearchResponse({
      json,
      origin: params.origin,
      destination: params.destination,
      departureDate: params.departure_date,
      cabinClass: params.cabin_class,
      currency: params.currency,
      fareMode: params.fareMode,
      pax,
    })
  }

  const baseUrl =
    typeof cfg.base_url === 'string' ? cfg.base_url.trim().replace(/\/$/, '') : ''
  const searchEp =
    typeof cfg.search_endpoint === 'string' && cfg.search_endpoint.trim()
      ? cfg.search_endpoint.trim()
      : '/Search'
  const searchUrl = searchEp.startsWith('http')
    ? searchEp
    : `${baseUrl}${searchEp.startsWith('/') ? '' : '/'}${searchEp}`

  if (!searchUrl || !(await isDeliverableUrl(searchUrl))) {
    throw new Error('Travelogy search URL is missing or blocked by SSRF policy')
  }

  let token = secrets.bearer_token || ''
  if (cfg.auth_mode === 'token_handshake' && cfg.auth_endpoint) {
    const authEp = String(cfg.auth_endpoint).trim()
    const authUrl = authEp.startsWith('http')
      ? authEp
      : `${baseUrl}${authEp.startsWith('/') ? '' : '/'}${authEp}`
    if (!(await isDeliverableUrl(authUrl))) {
      throw new Error('Travelogy auth URL blocked by SSRF policy')
    }
    const authRes = await fetch(authUrl, {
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
    if (!authRes.ok) {
      throw new Error(`Travelogy auth failed (${authRes.status})`)
    }
    const authJson = (await authRes.json().catch(() => ({}))) as Record<
      string,
      unknown
    >
    token = String(
      authJson.TokenId ??
        authJson.token ??
        authJson.access_token ??
        (authJson.Response as Record<string, unknown> | undefined)?.TokenId ??
        token,
    )
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  if (secrets.api_key) headers['X-API-Key'] = secrets.api_key

  const res = await fetch(searchUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      TokenId: token || undefined,
      Origin: params.origin,
      Destination: params.destination,
      DepartureDate: params.departure_date,
      ReturnDate: params.return_date,
      AdultCount: params.passengers,
      CabinClass: params.cabin_class.toUpperCase(),
      Currency: params.currency,
      FareType: params.fareMode === 'net' ? 'NET' : 'REGULAR',
      Segments: [
        {
          Origin: params.origin,
          Destination: params.destination,
          PreferredDepartureTime: `${params.departure_date}T00:00:00`,
        },
      ],
    }),
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(
      `Travelogy search failed (${res.status}): ${errText.slice(0, 180)}`,
    )
  }

  const json = (await res.json().catch(() => ({}))) as unknown
  const responsePath =
    typeof cfg.response_path === 'string' && cfg.response_path.trim()
      ? cfg.response_path.trim()
      : ''

  const candidate =
    (responsePath ? readJsonPath(json, responsePath) : undefined) ??
    readJsonPath(json, 'Response.Results.0') ??
    readJsonPath(json, 'Response.Results') ??
    readJsonPath(json, 'Results.0') ??
    readJsonPath(json, 'Results') ??
    readJsonPath(json, 'data.offers') ??
    readJsonPath(json, 'offers') ??
    (Array.isArray(json) ? json : [])

  const rows = Array.isArray(candidate)
    ? (candidate as Array<Record<string, unknown>>)
    : []

  return rows.slice(0, 8).map((row, idx) => {
    const fare = (row.Fare as Record<string, unknown> | undefined) ?? row
    const segmentsRoot = Array.isArray(row.Segments)
      ? Array.isArray(row.Segments[0])
        ? (row.Segments[0] as Array<Record<string, unknown>>)
        : (row.Segments as Array<Record<string, unknown>>)
      : []
    const firstSeg = segmentsRoot[0] ?? {}
    const lastSeg = segmentsRoot[segmentsRoot.length - 1] ?? firstSeg
    const airlineObj =
      (firstSeg.Airline as Record<string, unknown> | undefined) ?? {}

    const publishedFare =
      Number(
        fare.PublishedFare ??
          fare.published_fare ??
          fare.TotalFare ??
          row.price ??
          0,
      ) || 0
    const offeredNetFare =
      Number(
        fare.OfferedFare ??
          fare.NetFare ??
          fare.net_fare ??
          fare.offered_fare ??
          publishedFare,
      ) || publishedFare

    const carrierCode = String(
      airlineObj.AirlineCode ??
        firstSeg.AirlineCode ??
        row.airline_code ??
        '',
    ).toUpperCase()
    const flightNo = String(
      airlineObj.FlightNumber
        ? `${carrierCode}${airlineObj.FlightNumber}`
        : row.flight_number ?? `${carrierCode || 'TRV'}-${idx + 1}`,
    )

    const origObj = (firstSeg.Origin as Record<string, unknown> | undefined) ?? {}
    const destObj = (lastSeg.Destination as Record<string, unknown> | undefined) ?? {}
    const origAirport =
      (origObj.Airport as Record<string, unknown> | undefined) ?? origObj
    const destAirport =
      (destObj.Airport as Record<string, unknown> | undefined) ?? destObj

    return {
      id: String(row.ResultIndex ?? row.id ?? `travelogy_${idx}`),
      provider: 'travelogy',
      airline: String(
        airlineObj.AirlineName ??
          row.airline ??
          carrierCode ??
          'Travelogy',
      ),
      airline_code: carrierCode || undefined,
      flight_number: flightNo,
      origin: String(
        origAirport.AirportCode ?? row.origin ?? params.origin,
      ).toUpperCase(),
      destination: String(
        destAirport.AirportCode ?? row.destination ?? params.destination,
      ).toUpperCase(),
      departure_at: String(
        origObj.DepTime ?? row.departure_at ?? params.departure_date,
      ),
      arrival_at: String(
        destObj.ArrTime ?? row.arrival_at ?? params.departure_date,
      ),
      duration:
        typeof firstSeg.Duration === 'number'
          ? `${Math.floor(firstSeg.Duration / 60)}h${firstSeg.Duration % 60}m`
          : typeof row.duration === 'string'
            ? row.duration
            : undefined,
      stops: Math.max(0, segmentsRoot.length - 1),
      base_price: params.fareMode === 'net' ? offeredNetFare : publishedFare,
      published_price: publishedFare,
      net_price: offeredNetFare,
      total_price: params.fareMode === 'net' ? offeredNetFare : publishedFare,
      currency: String(fare.Currency ?? row.currency ?? params.currency),
      cabin_class: params.cabin_class,
      raw_offer: row,
    }
  })
}
