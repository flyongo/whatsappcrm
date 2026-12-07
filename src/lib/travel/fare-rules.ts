import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  FareBreakdown,
  FlightOfferSummary,
  PassengerBreakdown,
  PlatformFeeMode,
  PlatformFeeOverride,
  TravelFareRule,
} from './types'

export const DEFAULT_PLATFORM_FEES = {
  domestic: { adult: 599, child: 599, infant: 199 },
  international: { adult: 799, child: 799, infant: 799 },
} as const

/** Major Indian domestic & international IATA airport codes for Domestic vs International detection. */
const INDIAN_AIRPORT_CODES = new Set([
  'DEL', 'BOM', 'BLR', 'MAA', 'CCU', 'HYD', 'AMD', 'PNQ', 'GOI', 'GOX',
  'COK', 'TRV', 'CCJ', 'CNN', 'IXC', 'ATQ', 'LKO', 'VNS', 'PAT', 'GAY',
  'IXR', 'BBI', 'IXB', 'GAU', 'IMF', 'IXA', 'DIB', 'JRH', 'TEZ', 'SHL',
  'AJL', 'DMU', 'IXS', 'JAI', 'UDR', 'JDH', 'BKB', 'KQH', 'AGR', 'KNU',
  'GWL', 'BHO', 'IDR', 'JLR', 'RPR', 'NAG', 'IXU', 'SXR', 'IXL', 'IXJ',
  'DHM', 'KUU', 'SLV', 'DED', 'PGV', 'STV', 'BDQ', 'BHU', 'IXK', 'IXZ',
  'VTZ', 'VGA', 'RJA', 'TIR', 'CDP', 'HBX', 'IXE', 'IXG', 'MYQ', 'IXM',
  'TRZ', 'TCR', 'CJB', 'SXV', 'HDO', 'DXN', 'IXD', 'GKP', 'BUP', 'LUH',
  'IXP', 'PNY', 'AIP', 'IXW', 'JSA', 'IXH', 'IXQ', 'IXT', 'IXV', 'ZER',
  'RQY', 'SAG', 'KLH', 'IXY', 'PBD', 'RAJ', 'JGA', 'DIU', 'BHJ', 'NMB',
  'DBR', 'IXN', 'PYB', 'HJR', 'TNI', 'BEK', 'KJB', 'NDC', 'AKD', 'SSE',
  'VDY',
])

export function detectRouteScope(
  origin: string,
  destination: string,
): 'domestic' | 'international' {
  const orig = origin.trim().toUpperCase()
  const dest = destination.trim().toUpperCase()
  if (INDIAN_AIRPORT_CODES.has(orig) && INDIAN_AIRPORT_CODES.has(dest)) {
    return 'domestic'
  }
  return 'international'
}

export function normalizePassengerBreakdown(input?: {
  passengers?: number
  adults?: number
  children?: number
  infants?: number
}): PassengerBreakdown {
  const hasSplit =
    input?.adults !== undefined ||
    input?.children !== undefined ||
    input?.infants !== undefined
  const rawAdults = hasSplit ? (input?.adults ?? 1) : (input?.passengers ?? 1)
  const adults = Math.max(1, Math.min(9, Math.floor(Number(rawAdults) || 1)))
  const children = Math.max(0, Math.min(8, Math.floor(Number(input?.children) || 0)))
  const infants = Math.max(0, Math.min(4, Math.floor(Number(input?.infants) || 0)))
  return { adults, children, infants }
}

export function matchesRoutePattern(
  pattern: string,
  origin: string,
  destination: string,
): boolean {
  const p = pattern.trim().toUpperCase()
  if (!p || p === '*' || p === '*-*') return true
  const orig = origin.trim().toUpperCase()
  const dest = destination.trim().toUpperCase()
  if (p === `${orig}-${dest}`) return true
  const [pOrig, pDest] = p.split('-')
  if (!pDest) return p === orig || p === dest
  const origMatch = pOrig === '*' || pOrig === orig
  const destMatch = pDest === '*' || pDest === dest
  return origMatch && destMatch
}

export function selectMatchingFareRule(
  rules: TravelFareRule[],
  origin: string,
  destination: string,
  airlineCode?: string,
): TravelFareRule | null {
  const active = rules
    .filter((r) => r.is_active)
    .sort((a, b) => a.priority - b.priority)

  const routeScope = detectRouteScope(origin, destination)
  const code = (airlineCode ?? '').trim().toUpperCase()

  for (const rule of active) {
    if (
      rule.route_scope &&
      rule.route_scope !== 'all' &&
      rule.route_scope !== routeScope
    ) {
      continue
    }
    if (!matchesRoutePattern(rule.route_pattern, origin, destination)) continue
    if (rule.airline_codes && rule.airline_codes.length > 0) {
      const normalized = rule.airline_codes.map((c) => c.trim().toUpperCase())
      if (!code || !normalized.includes(code)) continue
    }
    return rule
  }
  return null
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100
}

export function resolveFixedPlatformFees(
  routeScope: 'domestic' | 'international',
  rule: TravelFareRule | null,
): { adult: number; child: number; infant: number } {
  const defaults = DEFAULT_PLATFORM_FEES[routeScope]
  if (!rule) return { ...defaults }

  if (routeScope === 'domestic') {
    return {
      adult:
        rule.domestic_adult_platform_fee !== undefined
          ? Math.max(0, Number(rule.domestic_adult_platform_fee) || 0)
          : defaults.adult,
      child:
        rule.domestic_child_platform_fee !== undefined
          ? Math.max(0, Number(rule.domestic_child_platform_fee) || 0)
          : defaults.child,
      infant:
        rule.domestic_infant_platform_fee !== undefined
          ? Math.max(0, Number(rule.domestic_infant_platform_fee) || 0)
          : defaults.infant,
    }
  }

  return {
    adult:
      rule.international_adult_platform_fee !== undefined
        ? Math.max(0, Number(rule.international_adult_platform_fee) || 0)
        : defaults.adult,
    child:
      rule.international_child_platform_fee !== undefined
        ? Math.max(0, Number(rule.international_child_platform_fee) || 0)
        : defaults.child,
    infant:
      rule.international_infant_platform_fee !== undefined
        ? Math.max(0, Number(rule.international_infant_platform_fee) || 0)
        : defaults.infant,
  }
}

export function computePlatformFeeBreakdown(args: {
  routeScope: 'domestic' | 'international'
  pax: PassengerBreakdown
  rule: TravelFareRule | null
  override?: PlatformFeeOverride
  forceFull?: boolean
}): {
  mode: PlatformFeeMode
  percent: number
  adultUnit: number
  childUnit: number
  infantUnit: number
  total: number
} {
  const { routeScope, pax, rule, override, forceFull } = args
  const fixed = resolveFixedPlatformFees(routeScope, rule)

  const mode: PlatformFeeMode = forceFull
    ? 'full'
    : override?.mode ?? rule?.platform_fee_mode ?? 'full'

  let percent = 100
  let adultUnit = fixed.adult
  let childUnit = fixed.child
  let infantUnit = fixed.infant

  if (mode === 'waive') {
    percent = 0
    adultUnit = 0
    childUnit = 0
    infantUnit = 0
  } else if (mode === 'percentage') {
    const rawPct =
      override?.percent ??
      (rule?.platform_fee_percent !== undefined ? Number(rule.platform_fee_percent) : 100)
    percent = Math.max(0, Math.min(200, Number.isFinite(rawPct) ? rawPct : 100))
    adultUnit = roundMoney(fixed.adult * (percent / 100))
    childUnit = roundMoney(fixed.child * (percent / 100))
    infantUnit = roundMoney(fixed.infant * (percent / 100))
  } else if (mode === 'custom_amount') {
    percent = 100
    adultUnit = Math.max(
      0,
      Number(override?.custom_adult ?? rule?.custom_adult_platform_fee ?? fixed.adult) || 0,
    )
    childUnit = Math.max(
      0,
      Number(override?.custom_child ?? rule?.custom_child_platform_fee ?? fixed.child) || 0,
    )
    infantUnit = Math.max(
      0,
      Number(override?.custom_infant ?? rule?.custom_infant_platform_fee ?? fixed.infant) || 0,
    )
  }

  const total = roundMoney(
    pax.adults * adultUnit + pax.children * childUnit + pax.infants * infantUnit,
  )

  return { mode, percent, adultUnit, childUnit, infantUnit, total }
}

export function computeQuotedFare(args: {
  basePublishedPrice: number
  rule: TravelFareRule | null
  connectorConfig?: Record<string, unknown>
  origin?: string
  destination?: string
  pax?: PassengerBreakdown
  includePlatformFee?: boolean
}): number {
  const {
    basePublishedPrice,
    rule,
    connectorConfig,
    origin,
    destination,
    pax,
    includePlatformFee,
  } = args

  let baseWithMarkup: number
  if (rule) {
    const pct = Number(rule.quoted_markup_percent) || 0
    const fixed = Number(rule.quoted_markup_fixed) || 0
    baseWithMarkup = roundMoney(basePublishedPrice * (1 + pct / 100) + fixed)
  } else {
    const pct = Number(connectorConfig?.default_markup_percent ?? 0) || 0
    const fixed = Number(connectorConfig?.fixed_markup_amount ?? 0) || 0
    baseWithMarkup = roundMoney(basePublishedPrice * (1 + pct / 100) + fixed)
  }

  if (!includePlatformFee || !origin || !destination) {
    return baseWithMarkup
  }

  const routeScope = detectRouteScope(origin, destination)
  const resolvedPax = pax ?? { adults: 1, children: 0, infants: 0 }
  const fee = computePlatformFeeBreakdown({
    routeScope,
    pax: resolvedPax,
    rule,
    forceFull: true,
  })
  return roundMoney(baseWithMarkup + fee.total)
}

export function computeQuotedFareBreakdown(args: {
  basePublishedPrice: number
  rule: TravelFareRule | null
  connectorConfig?: Record<string, unknown>
  origin: string
  destination: string
  pax: PassengerBreakdown
}): FareBreakdown {
  const { basePublishedPrice, rule, connectorConfig, origin, destination, pax } = args
  const routeScope = detectRouteScope(origin, destination)

  const pct = rule
    ? Number(rule.quoted_markup_percent) || 0
    : Number(connectorConfig?.default_markup_percent ?? 0) || 0
  const fixed = rule
    ? Number(rule.quoted_markup_fixed) || 0
    : Number(connectorConfig?.fixed_markup_amount ?? 0) || 0

  const serviceFee = roundMoney(basePublishedPrice * (pct / 100) + fixed)
  const fee = computePlatformFeeBreakdown({
    routeScope,
    pax,
    rule,
    forceFull: true,
  })
  const finalTotal = roundMoney(basePublishedPrice + serviceFee + fee.total)

  return {
    route_scope: routeScope,
    passengers: pax,
    base_fare: roundMoney(basePublishedPrice),
    flyongo_service_fee: serviceFee,
    platform_fee_mode: 'full',
    platform_fee_percent: 100,
    platform_fee_adult_unit: fee.adultUnit,
    platform_fee_child_unit: fee.childUnit,
    platform_fee_infant_unit: fee.infantUnit,
    platform_fee_total: fee.total,
    final_total: finalTotal,
  }
}

export interface NegotiatedFareOutcome {
  bestNetOffer: FlightOfferSummary
  netCost: number
  quotedPrice: number
  negotiatedPrice: number
  savings: number
  supplierProvider: string
  supplierConnectorId?: string
  supplierConnectorName?: string
  ruleName?: string
  breakdown?: FareBreakdown
}

function buildSingleNegotiatedOutcome(args: {
  quotedOffer: FlightOfferSummary
  bestNetOffer: FlightOfferSummary
  rule: TravelFareRule | null
  pax?: PassengerBreakdown
  includePlatformFee?: boolean
  platformFeeOverride?: PlatformFeeOverride
}): NegotiatedFareOutcome {
  const {
    quotedOffer,
    bestNetOffer,
    rule,
    pax,
    includePlatformFee,
    platformFeeOverride,
  } = args
  const mode = rule?.negotiation_mode ?? 'lowest_net_across_apis'
  const netCost = bestNetOffer.net_price ?? bestNetOffer.base_price

  const negPct = rule ? Number(rule.negotiated_markup_percent) || 0 : 2
  const negFixed = rule ? Number(rule.negotiated_markup_fixed) || 0 : 150
  const minFloor = rule ? Number(rule.min_profit_floor) || 0 : 100

  let negotiatedPrice: number
  let breakdown: FareBreakdown | undefined

  if (includePlatformFee || platformFeeOverride || rule?.platform_fee_mode) {
    const routeScope = detectRouteScope(quotedOffer.origin, quotedOffer.destination)
    const resolvedPax = pax ?? quotedOffer.fare_breakdown?.passengers ?? {
      adults: 1,
      children: 0,
      infants: 0,
    }
    const fee = computePlatformFeeBreakdown({
      routeScope,
      pax: resolvedPax,
      rule,
      override: platformFeeOverride,
    })

    if (mode === 'discount_from_quote') {
      const discounted = roundMoney(quotedOffer.total_price * (1 - negPct / 100))
      const withFee = roundMoney(discounted + fee.total)
      negotiatedPrice = Math.max(roundMoney(netCost + minFloor), withFee)
      const serviceFee = Math.max(0, roundMoney(negotiatedPrice - netCost - fee.total))
      breakdown = {
        route_scope: routeScope,
        passengers: resolvedPax,
        base_fare: roundMoney(netCost),
        flyongo_service_fee: serviceFee,
        platform_fee_mode: fee.mode,
        platform_fee_percent: fee.percent,
        platform_fee_adult_unit: fee.adultUnit,
        platform_fee_child_unit: fee.childUnit,
        platform_fee_infant_unit: fee.infantUnit,
        platform_fee_total: fee.total,
        final_total: negotiatedPrice,
      }
    } else {
      const rawServiceFee = roundMoney(netCost * (negPct / 100) + negFixed)
      const rawTotal = roundMoney(netCost + rawServiceFee + fee.total)
      negotiatedPrice = Math.max(roundMoney(netCost + minFloor), rawTotal)
      const appliedServiceFee = Math.max(
        rawServiceFee,
        roundMoney(negotiatedPrice - netCost - fee.total),
      )
      breakdown = {
        route_scope: routeScope,
        passengers: resolvedPax,
        base_fare: roundMoney(netCost),
        flyongo_service_fee: appliedServiceFee,
        platform_fee_mode: fee.mode,
        platform_fee_percent: fee.percent,
        platform_fee_adult_unit: fee.adultUnit,
        platform_fee_child_unit: fee.childUnit,
        platform_fee_infant_unit: fee.infantUnit,
        platform_fee_total: fee.total,
        final_total: negotiatedPrice,
      }
    }
  } else if (mode === 'discount_from_quote') {
    const discounted = roundMoney(quotedOffer.total_price * (1 - negPct / 100))
    negotiatedPrice = Math.max(roundMoney(netCost + minFloor), discounted)
  } else {
    const withMargin = roundMoney(netCost * (1 + negPct / 100) + negFixed)
    negotiatedPrice = Math.max(roundMoney(netCost + minFloor), withMargin)
  }

  const quotedPrice = quotedOffer.total_price
  const savings = Math.max(0, roundMoney(quotedPrice - negotiatedPrice))

  return {
    bestNetOffer: {
      ...bestNetOffer,
      total_price: negotiatedPrice,
      net_price: netCost,
      published_price: quotedOffer.published_price ?? quotedOffer.base_price,
      fare_breakdown: breakdown,
    },
    netCost: roundMoney(netCost),
    quotedPrice: roundMoney(quotedPrice),
    negotiatedPrice,
    savings,
    supplierProvider: bestNetOffer.provider,
    supplierConnectorId: bestNetOffer.connector_id,
    supplierConnectorName: bestNetOffer.connector_name,
    ruleName: rule?.name,
    breakdown,
  }
}

function selectNetCandidatePool(args: {
  quotedOffer: FlightOfferSummary
  netOffers: FlightOfferSummary[]
  mode: string
}): FlightOfferSummary[] {
  const { quotedOffer, netOffers, mode } = args
  const candidates =
    mode === 'travelogy_net_only'
      ? netOffers.filter((o) => o.provider === 'travelogy')
      : netOffers

  const sameFlight = candidates.filter(
    (o) =>
      o.flight_number.toUpperCase() === quotedOffer.flight_number.toUpperCase() &&
      o.origin.toUpperCase() === quotedOffer.origin.toUpperCase() &&
      o.destination.toUpperCase() === quotedOffer.destination.toUpperCase(),
  )
  const sameRoute = candidates.filter(
    (o) =>
      o.origin.toUpperCase() === quotedOffer.origin.toUpperCase() &&
      o.destination.toUpperCase() === quotedOffer.destination.toUpperCase(),
  )

  if (sameFlight.length > 0) return sameFlight
  if (sameRoute.length > 0) return sameRoute
  return candidates
}

export function computeAllNegotiatedFares(args: {
  quotedOffer: FlightOfferSummary
  netOffers: FlightOfferSummary[]
  rule: TravelFareRule | null
  pax?: PassengerBreakdown
  includePlatformFee?: boolean
  platformFeeOverride?: PlatformFeeOverride
}): NegotiatedFareOutcome[] {
  const {
    quotedOffer,
    netOffers,
    rule,
    pax,
    includePlatformFee,
    platformFeeOverride,
  } = args
  const mode = rule?.negotiation_mode ?? 'lowest_net_across_apis'
  const list = selectNetCandidatePool({ quotedOffer, netOffers, mode })

  if (list.length === 0) {
    if (mode === 'discount_from_quote') {
      return [
        buildSingleNegotiatedOutcome({
          quotedOffer,
          bestNetOffer: quotedOffer,
          rule,
          pax,
          includePlatformFee,
          platformFeeOverride,
        }),
      ]
    }
    return []
  }

  return [...list]
    .sort(
      (a, b) =>
        (a.net_price ?? a.base_price) - (b.net_price ?? b.base_price),
    )
    .map((offer) =>
      buildSingleNegotiatedOutcome({
        quotedOffer,
        bestNetOffer: offer,
        rule,
        pax,
        includePlatformFee,
        platformFeeOverride,
      }),
    )
    .sort((a, b) => a.negotiatedPrice - b.negotiatedPrice)
}

export function computeNegotiatedFare(args: {
  quotedOffer: FlightOfferSummary
  netOffers: FlightOfferSummary[]
  rule: TravelFareRule | null
  pax?: PassengerBreakdown
  includePlatformFee?: boolean
  platformFeeOverride?: PlatformFeeOverride
}): NegotiatedFareOutcome | null {
  const all = computeAllNegotiatedFares(args)
  return all[0] ?? null
}

export async function loadAccountFareRules(
  db: SupabaseClient,
  accountId: string,
): Promise<TravelFareRule[]> {
  const { data, error } = await db
    .from('travel_fare_rules')
    .select('*')
    .eq('account_id', accountId)
    .eq('is_active', true)
    .order('priority', { ascending: true })
  if (error || !data) return []
  return data as TravelFareRule[]
}
