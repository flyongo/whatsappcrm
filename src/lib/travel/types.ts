export type TravelConnectorCategory = 'flight_api' | 'payment_gateway'

export type FlightApiProvider = 'amadeus' | 'duffel' | 'travelogy' | 'custom_rest'
export type PaymentGatewayProvider = 'razorpay' | 'stripe' | 'bank_upi' | 'custom_payment'
export type TravelConnectorProvider = FlightApiProvider | PaymentGatewayProvider

export type FareTier = 'regular' | 'net' | 'both'
export type RouteScope = 'all' | 'domestic' | 'international'
export type PlatformFeeMode = 'full' | 'percentage' | 'custom_amount' | 'waive'
export type NegotiationMode =
  | 'lowest_net_across_apis'
  | 'travelogy_net_only'
  | 'discount_from_quote'

export interface PassengerBreakdown {
  adults: number
  children: number
  infants: number
}

export interface PlatformFeeOverride {
  mode: PlatformFeeMode
  percent?: number
  custom_adult?: number
  custom_child?: number
  custom_infant?: number
}

export interface FareBreakdown {
  route_scope: 'domestic' | 'international'
  passengers: PassengerBreakdown
  base_fare: number
  flyongo_service_fee: number
  platform_fee_mode: PlatformFeeMode
  platform_fee_percent: number
  platform_fee_adult_unit: number
  platform_fee_child_unit: number
  platform_fee_infant_unit: number
  platform_fee_total: number
  final_total: number
}

export interface TravelConnectorSecrets {
  api_key?: string
  api_secret?: string
  bearer_token?: string
  webhook_secret?: string
  username?: string
  password?: string
}

export interface TravelConnector {
  id: string
  account_id: string
  created_by: string
  category: TravelConnectorCategory
  provider: TravelConnectorProvider
  name: string
  is_active: boolean
  is_default: boolean
  config: Record<string, unknown>
  secrets_encrypted: string | null
  last_tested_at: string | null
  last_test_status: string | null
  last_test_error: string | null
  created_at: string
  updated_at: string
}

/** Safe client-side view of a connector — never exposes raw secrets. */
export interface TravelConnectorPublic {
  id: string
  account_id: string
  category: TravelConnectorCategory
  provider: TravelConnectorProvider
  name: string
  is_active: boolean
  is_default: boolean
  config: Record<string, unknown>
  has_secrets: boolean
  configured_secret_keys: string[]
  last_tested_at: string | null
  last_test_status: string | null
  last_test_error: string | null
  created_at: string
  updated_at: string
}

export interface FlightSearchInput {
  origin: string
  destination: string
  departure_date: string
  return_date?: string
  passengers?: number
  adults?: number
  children?: number
  infants?: number
  cabin_class?: 'economy' | 'premium_economy' | 'business' | 'first'
  currency?: string
  connector_id?: string
}

export interface FlightOfferSummary {
  id: string
  provider: FlightApiProvider
  connector_id?: string
  connector_name?: string
  airline: string
  airline_code?: string
  flight_number: string
  origin: string
  destination: string
  departure_at: string
  arrival_at: string
  duration?: string
  stops: number
  base_price: number
  published_price?: number
  net_price?: number
  total_price: number
  currency: string
  cabin_class: string
  fare_tier?: FareTier
  fare_breakdown?: FareBreakdown
  raw_offer?: Record<string, unknown>
}

export interface TravelFareRule {
  id: string
  account_id: string
  created_by: string
  name: string
  is_active: boolean
  priority: number
  route_pattern: string
  route_scope?: RouteScope
  airline_codes: string[]
  quoted_markup_percent: number
  quoted_markup_fixed: number
  negotiated_markup_percent: number
  negotiated_markup_fixed: number
  min_profit_floor: number
  negotiation_mode: NegotiationMode
  domestic_adult_platform_fee?: number
  domestic_child_platform_fee?: number
  domestic_infant_platform_fee?: number
  international_adult_platform_fee?: number
  international_child_platform_fee?: number
  international_infant_platform_fee?: number
  platform_fee_mode?: PlatformFeeMode
  platform_fee_percent?: number
  custom_adult_platform_fee?: number
  custom_child_platform_fee?: number
  custom_infant_platform_fee?: number
  created_at: string
  updated_at: string
}

export interface TourItineraryDay {
  day: number
  title: string
  details?: string
}

export interface TourPackage {
  id: string
  account_id: string
  created_by: string
  slug: string
  title: string
  destination: string
  duration_days: number
  duration_nights: number
  price_amount: number
  currency: string
  short_description: string | null
  inclusions: string | null
  itinerary: TourItineraryDay[]
  highlights: string[]
  is_active: boolean
  created_at: string
  updated_at: string
}

export type BookingType = 'flight' | 'tour'
export type BookingSource = 'manual' | 'live_api' | 'whatsapp_flow'
export type BookingStatus =
  | 'inquiry'
  | 'quoted'
  | 'awaiting_payment'
  | 'paid_pending_booking'
  | 'ticketed'
  | 'cancelled'
  | 'refunded'

export type PaymentStatus =
  | 'unpaid'
  | 'link_sent'
  | 'proof_submitted'
  | 'paid'
  | 'failed'
  | 'refunded'

export interface TravelBooking {
  id: string
  account_id: string
  created_by: string | null
  booking_ref: string
  booking_type: BookingType
  source: BookingSource
  status: BookingStatus
  contact_id: string | null
  conversation_id: string | null
  assigned_agent_id: string | null
  deal_id: string | null
  tour_package_id: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  origin: string | null
  destination: string | null
  departure_date: string | null
  return_date: string | null
  trip_type: 'one_way' | 'round_trip' | 'multi_city' | null
  passengers_count: number
  cabin_class: string | null
  flight_offer: FlightOfferSummary | Record<string, unknown> | null
  travel_start_date: string | null
  travelers_count: number
  tour_snapshot: Record<string, unknown> | null
  total_amount: number
  currency: string
  payment_status: PaymentStatus
  payment_provider: string | null
  payment_connector_id: string | null
  payment_link_id: string | null
  payment_link_url: string | null
  payment_reference: string | null
  paid_at: string | null
  payment_screenshot_url?: string | null
  payment_proof_message_id?: string | null
  payment_proof_received_at?: string | null
  payment_verified_by?: string | null
  payment_rejection_reason?: string | null
  quoted_price?: number | null
  net_cost_price?: number | null
  negotiated_price?: number | null
  supplier_provider?: string | null
  supplier_connector_id?: string | null
  pnr: string | null
  ticket_number: string | null
  supplier_ref: string | null
  voucher_url: string | null
  ticketed_at: string | null
  ticketed_by: string | null
  agent_notes: string | null
  passenger_details: Array<Record<string, unknown>>
  created_at: string
  updated_at: string
}

export interface PaymentLinkInput {
  booking_id: string
  booking_ref: string
  amount: number
  currency: string
  description: string
  customer_name?: string | null
  customer_phone?: string | null
  customer_email?: string | null
  connector_id?: string
  success_url?: string
  cancel_url?: string
}

export interface PaymentLinkResult {
  connector_id: string
  provider: PaymentGatewayProvider
  payment_link_id: string
  payment_link_url: string
  bank_instructions?: string
}
