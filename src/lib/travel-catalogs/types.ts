export type TravelCatalogVertical = 'flights' | 'destinations' | 'hotels'

export type CatalogConnectivityStatus =
  | 'connected'
  | 'read_verified'
  | 'write_verified'
  | 'empty_inventory'
  | 'sync_active'
  | 'permission_denied'
  | 'config_error'
  | 'policy_restricted'
  | 'unknown'

export const LEGACY_CONFLICT_CATALOG_ID = '643257817184779'

export const VERIFIED_META_TRAVEL_CATALOGS: Array<{
  catalog_id: string
  name: string
  vertical: TravelCatalogVertical
  business_id: string
  app_id: string
}> = [
  {
    catalog_id: '1436591104894273',
    name: 'FLYONGO Flights',
    vertical: 'flights',
    business_id: '1054383163296505',
    app_id: '1696046812108402',
  },
  {
    catalog_id: '1159414086477789',
    name: 'FLYONGO Destinations',
    vertical: 'destinations',
    business_id: '1054383163296505',
    app_id: '1696046812108402',
  },
  {
    catalog_id: '1138599052372304',
    name: 'FLYONGO Hotels',
    vertical: 'hotels',
    business_id: '1054383163296505',
    app_id: '1696046812108402',
  },
]

export interface FlightInventoryInput {
  external_item_id: string
  orig_airport: string
  dest_airport: string
  airline_code?: string
  airline_name?: string
  flight_number?: string
  departure_date: string
  arrival_date?: string
  cabin_class?: 'economy' | 'premium_economy' | 'business' | 'first'
  price_amount: number
  currency: string
  available: boolean
  valid_until?: string
  last_price_verified_at?: string
  booking_url: string
  supplier_ref?: string
  image_url?: string
}

export interface DestinationInventoryInput {
  external_item_id: string
  name: string
  city?: string
  region?: string
  country: string
  duration_days?: number
  description?: string
  inclusions?: string[]
  exclusions?: string[]
  price_amount: number
  currency: string
  available: boolean
  valid_until?: string
  last_price_verified_at?: string
  booking_url: string
  image_url: string
}

export interface HotelInventoryInput {
  external_item_id: string
  name: string
  addr1: string
  city: string
  region?: string
  country: string
  postal_code?: string
  star_rating?: number
  amenities?: string[]
  price_amount: number
  currency: string
  available: boolean
  valid_until?: string
  last_price_verified_at?: string
  booking_url: string
  image_url: string
}

export interface MetaCatalogVerificationResult {
  catalog_id: string
  vertical: TravelCatalogVertical
  connectivity_status: CatalogConnectivityStatus
  read_verified: boolean
  write_verified: boolean
  inventory_count: number
  feed_count: number
  name?: string
  error?: string | null
  checked_at: string
}
