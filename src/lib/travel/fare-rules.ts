import type { SupabaseClient } from '@supabase/supabase-js'
import type { FlightOfferSummary, TravelFareRule } from './types'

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

  const code = (airlineCode ?? '').trim().toUpperCase()
  for (const rule of active) {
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

export function computeQuotedFare(args: {
  basePublishedPrice: number
  rule: TravelFareRule | null
  connectorConfig?: Record<string, unknown>
}): number {
  const { basePublishedPrice, rule, connectorConfig } = args
  if (rule) {
    const pct = Number(rule.quoted_markup_percent) || 0
    const fixed = Number(rule.quoted_markup_fixed) || 0
    return roundMoney(basePublishedPrice * (1 + pct / 100) + fixed)
  }
  const pct = Number(connectorConfig?.default_markup_percent ?? 0) || 0
  const fixed = Number(connectorConfig?.fixed_markup_amount ?? 0) || 0
  return roundMoney(basePublishedPrice * (1 + pct / 100) + fixed)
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
}

export function computeNegotiatedFare(args: {
  quotedOffer: FlightOfferSummary
  netOffers: FlightOfferSummary[]
  rule: TravelFareRule | null
}): NegotiatedFareOutcome | null {
  const { quotedOffer, netOffers, rule } = args
  const mode = rule?.negotiation_mode ?? 'lowest_net_across_apis'

  const candidates =
    mode === 'travelogy_net_only'
      ? netOffers.filter((o) => o.provider === 'travelogy')
      : netOffers

  // Prefer same flight_number first, then same route
  const sameFlight = candidates.filter(
    (o) =>
      o.flight_number.toUpperCase() === quotedOffer.flight_number.toUpperCase() &&
      o.origin.toUpperCase() === quotedOffer.origin.toUpperCase() &&
      o.destination.toUpperCase() === quotedOffer.destination.toUpperCase(),
  )
  const pool =
    sameFlight.length > 0
      ? sameFlight
      : candidates.filter(
          (o) =>
            o.origin.toUpperCase() === quotedOffer.origin.toUpperCase() &&
            o.destination.toUpperCase() === quotedOffer.destination.toUpperCase(),
        )

  const list = pool.length > 0 ? pool : candidates
  if (list.length === 0 && mode !== 'discount_from_quote') {
    return null
  }

  let bestNetOffer = quotedOffer
  let netCost = quotedOffer.net_price ?? quotedOffer.base_price

  if (list.length > 0) {
    bestNetOffer = [...list].sort(
      (a, b) =>
        (a.net_price ?? a.base_price) - (b.net_price ?? b.base_price),
    )[0]
    netCost = bestNetOffer.net_price ?? bestNetOffer.base_price
  }

  const negPct = rule ? Number(rule.negotiated_markup_percent) || 0 : 2
  const negFixed = rule ? Number(rule.negotiated_markup_fixed) || 0 : 150
  const minFloor = rule ? Number(rule.min_profit_floor) || 0 : 100

  let negotiatedPrice: number
  if (mode === 'discount_from_quote') {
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
    },
    netCost: roundMoney(netCost),
    quotedPrice: roundMoney(quotedPrice),
    negotiatedPrice,
    savings,
    supplierProvider: bestNetOffer.provider,
    supplierConnectorId: bestNetOffer.connector_id,
    supplierConnectorName: bestNetOffer.connector_name,
    ruleName: rule?.name,
  }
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
