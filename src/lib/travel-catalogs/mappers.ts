import type {
  DestinationInventoryInput,
  FlightInventoryInput,
  HotelInventoryInput,
  TravelCatalogVertical,
} from './types'

const SUPPORTED_CURRENCIES = new Set(['INR', 'USD', 'AED', 'EUR', 'GBP', 'SGD', 'THB'])

export interface FreshnessValidationResult {
  valid: boolean
  errors: string[]
}

export function validateInventoryFreshnessAndPolicy(params: {
  vertical: TravelCatalogVertical
  price_amount?: number | null
  currency?: string | null
  available?: boolean
  valid_until?: string | null
  last_price_verified_at?: string | null
  booking_url?: string | null
  freshnessLimitHours?: number
  departure_date?: string | null
}): FreshnessValidationResult {
  const errors: string[] = []
  const now = Date.now()
  const freshnessHours = params.freshnessLimitHours ?? 24

  if (params.available === false) {
    errors.push('Inventory item is marked unavailable.')
  }
  if (typeof params.price_amount !== 'number' || !Number.isFinite(params.price_amount) || params.price_amount <= 0) {
    errors.push('Price must be a positive number.')
  }
  const cur = (params.currency || '').toUpperCase().trim()
  if (!SUPPORTED_CURRENCIES.has(cur)) {
    errors.push(`Unsupported currency "${params.currency || ''}".`)
  }

  try {
    const u = new URL((params.booking_url || '').trim())
    if (u.protocol !== 'https:') {
      errors.push('Booking URL must use https://.')
    }
  } catch {
    errors.push('Booking URL is missing or invalid.')
  }

  if (params.valid_until) {
    const exp = Date.parse(params.valid_until)
    if (Number.isNaN(exp) || exp <= now) {
      errors.push('Offer valid_until timestamp has expired.')
    }
  }

  if (!params.last_price_verified_at) {
    errors.push('Price has not been verified (last_price_verified_at missing).')
  } else {
    const verifiedMs = Date.parse(params.last_price_verified_at)
    if (Number.isNaN(verifiedMs) || now - verifiedMs > freshnessHours * 3600_000) {
      errors.push(`Price verification is older than ${freshnessHours}h freshness limit.`)
    }
  }

  if (params.vertical === 'flights' && params.departure_date) {
    const depMs = Date.parse(params.departure_date)
    if (Number.isNaN(depMs) || depMs < now - 12 * 3600_000) {
      errors.push('Flight departure_date is in the past or invalid.')
    }
  }

  return { valid: errors.length === 0, errors }
}

export function mapFlightToMetaPayload(
  item: FlightInventoryInput,
): Record<string, unknown> {
  return {
    flight_id: item.external_item_id,
    orig_airport: item.orig_airport.toUpperCase().slice(0, 3),
    dest_airport: item.dest_airport.toUpperCase().slice(0, 3),
    ...(item.airline_code ? { airline_code: item.airline_code.toUpperCase() } : {}),
    ...(item.cabin_class ? { cabin_class: item.cabin_class } : {}),
    price: `${item.price_amount.toFixed(2)} ${item.currency.toUpperCase()}`,
    url: item.booking_url,
    ...(item.image_url ? { image: [{ url: item.image_url }] } : {}),
  }
}

export function mapDestinationToMetaPayload(
  item: DestinationInventoryInput,
): Record<string, unknown> {
  return {
    destination_id: item.external_item_id,
    name: item.name,
    ...(item.description ? { description: item.description } : {}),
    ...(item.region ? { region: item.region } : {}),
    country: item.country,
    price: `${item.price_amount.toFixed(2)} ${item.currency.toUpperCase()}`,
    url: item.booking_url,
    image: [{ url: item.image_url }],
  }
}

export function mapHotelToMetaPayload(
  item: HotelInventoryInput,
): Record<string, unknown> {
  return {
    hotel_id: item.external_item_id,
    name: item.name,
    address: {
      addr1: item.addr1,
      city: item.city,
      ...(item.region ? { region: item.region } : {}),
      country: item.country,
      ...(item.postal_code ? { postal_code: item.postal_code } : {}),
    },
    ...(typeof item.star_rating === 'number' ? { star_rating: item.star_rating } : {}),
    base_price: `${item.price_amount.toFixed(2)} ${item.currency.toUpperCase()}`,
    url: item.booking_url,
    image: [{ url: item.image_url }],
  }
}
