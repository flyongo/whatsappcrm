import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/whatsapp/send-message', () => ({
  sendMessageToConversation: vi.fn(),
}))
import {
  applyMarkup,
  formatFlightListDescription,
  formatFlightListTitle,
  normalizeIataCode,
  normalizeTravelDate,
  readJsonPath,
} from './flight-providers'
import {
  createBankUpiPaymentLink,
  parsePaymentWebhookPayload,
  verifyPaymentWebhookSignature,
} from './payment-providers'
import {
  computeAllNegotiatedFares,
  computeNegotiatedFare,
  computeQuotedFare,
  computeQuotedFareBreakdown,
  detectRouteScope,
  matchesRoutePattern,
  selectMatchingFareRule,
} from './fare-rules'
import {
  buildTravelogyAirSearchPayload,
  normalizeTravelogyEndpointUrl,
  parseTravelogyAirSearchResponse,
} from './travelogy-client'
import type { FlightOfferSummary, TravelFareRule } from './types'
import {
  decryptConnectorSecrets,
  encryptConnectorSecrets,
  isValidConnectorCategory,
  isValidProviderForCategory,
  sanitizeConnectorForClient,
} from './connectors'
import { generateBookingRef } from './bookings'

describe('flight-providers pure helpers', () => {
  it('normalizes airport codes and travel dates', () => {
    expect(normalizeIataCode(' del ')).toBe('DEL')
    expect(normalizeIataCode('Delhi (DEL)')).toBe('DEL')
    expect(normalizeTravelDate('2026-12-15')).toBe('2026-12-15')
    expect(normalizeTravelDate('15/12/2026')).toBe('2026-12-15')
    expect(normalizeTravelDate('invalid')).toBeNull()
  })

  it('applies percentage markup cleanly', () => {
    expect(applyMarkup(10000, 5)).toBe(10500)
    expect(applyMarkup(10000, '0')).toBe(10000)
    expect(applyMarkup(10000, undefined)).toBe(10000)
  })

  it('reads nested JSON paths safely', () => {
    const obj = { data: { offers: [{ price: 4500 }] } }
    expect(readJsonPath(obj, 'data.offers.0.price')).toBe(4500)
    expect(readJsonPath(obj, 'data.missing.price')).toBeUndefined()
  })

  it('caps WhatsApp list row titles at 24 chars and descriptions at 72 chars', () => {
    const offer = {
      id: '1',
      provider: 'amadeus' as const,
      airline: 'Very Long Airline Name International',
      flight_number: 'AI999999',
      origin: 'DEL',
      destination: 'DXB',
      departure_at: '2026-12-15T10:30:00',
      arrival_at: '2026-12-15T13:15:00',
      duration: '3h45m',
      stops: 0,
      base_price: 15000,
      total_price: 16500,
      currency: 'INR',
      cabin_class: 'economy',
    }
    expect(formatFlightListTitle(offer).length).toBeLessThanOrEqual(24)
    expect(formatFlightListDescription(offer).length).toBeLessThanOrEqual(72)
  })
})

describe('travel connectors encryption & sanitization', () => {
  it('validates categories and providers', () => {
    expect(isValidConnectorCategory('flight_api')).toBe(true)
    expect(isValidConnectorCategory('payment_gateway')).toBe(true)
    expect(isValidConnectorCategory('other')).toBe(false)
    expect(isValidProviderForCategory('flight_api', 'amadeus')).toBe(true)
    expect(isValidProviderForCategory('flight_api', 'razorpay')).toBe(false)
    expect(isValidProviderForCategory('payment_gateway', 'razorpay')).toBe(true)
  })

  it('encrypts secrets and strips them from client payloads', () => {
    const encrypted = encryptConnectorSecrets({
      api_key: 'rzp_test_123',
      api_secret: 'secret_abc',
      webhook_secret: 'whsec_xyz',
    })
    expect(encrypted).toBeTruthy()
    expect(encrypted).not.toContain('rzp_test_123')

    const connector = {
      id: 'c1',
      account_id: 'a1',
      created_by: 'u1',
      category: 'payment_gateway' as const,
      provider: 'razorpay' as const,
      name: 'Razorpay Main',
      is_active: true,
      is_default: true,
      config: { currency: 'INR' },
      secrets_encrypted: encrypted,
      last_tested_at: null,
      last_test_status: null,
      last_test_error: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    }

    const decrypted = decryptConnectorSecrets(connector)
    expect(decrypted.api_key).toBe('rzp_test_123')
    expect(decrypted.webhook_secret).toBe('whsec_xyz')

    const pub = sanitizeConnectorForClient(connector)
    expect(pub.has_secrets).toBe(true)
    expect(pub.configured_secret_keys).toEqual([
      'api_key',
      'api_secret',
      'webhook_secret',
    ])
    expect(JSON.stringify(pub)).not.toContain('rzp_test_123')
  })
})

describe('payment webhook signature verification & parsing', () => {
  it('verifies Razorpay HMAC signature and parses payment_link.paid', () => {
    const secret = 'rzp_wh_secret_123'
    const payload = {
      event: 'payment_link.paid',
      payload: {
        payment_link: {
          entity: {
            id: 'plink_123',
            reference_id: 'FLT-20261202-ABCD',
            amount: 1250000,
            currency: 'INR',
            status: 'paid',
            notes: { booking_id: 'b-1', booking_ref: 'FLT-20261202-ABCD' },
          },
        },
        payment: { entity: { id: 'pay_456', amount: 1250000, currency: 'INR' } },
      },
    }
    const rawBody = JSON.stringify(payload)
    const sig = createHmac('sha256', secret).update(rawBody).digest('hex')
    const headers = new Headers({ 'x-razorpay-signature': sig })

    expect(
      verifyPaymentWebhookSignature({
        provider: 'razorpay',
        rawBody,
        headers,
        webhookSecret: secret,
      }),
    ).toBe(true)
    expect(
      verifyPaymentWebhookSignature({
        provider: 'razorpay',
        rawBody,
        headers: new Headers({ 'x-razorpay-signature': '0000' }),
        webhookSecret: secret,
      }),
    ).toBe(false)

    const parsed = parsePaymentWebhookPayload('razorpay', payload)
    expect(parsed).toMatchObject({
      isPaid: true,
      bookingId: 'b-1',
      bookingRef: 'FLT-20261202-ABCD',
      paymentLinkId: 'plink_123',
      paymentReference: 'pay_456',
      amount: 12500,
      currency: 'INR',
    })
  })

  it('verifies Stripe signature and parses checkout.session.completed', () => {
    const secret = 'whsec_stripe_test'
    const ts = '1700000000'
    const payload = {
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          client_reference_id: 'b-2',
          payment_status: 'paid',
          payment_intent: 'pi_1',
          amount_total: 25000,
          currency: 'usd',
          metadata: { booking_id: 'b-2', booking_ref: 'TUR-20261202-1122' },
        },
      },
    }
    const rawBody = JSON.stringify(payload)
    const v1 = createHmac('sha256', secret)
      .update(`${ts}.${rawBody}`)
      .digest('hex')
    const headers = new Headers({ 'stripe-signature': `t=${ts},v1=${v1}` })

    expect(
      verifyPaymentWebhookSignature({
        provider: 'stripe',
        rawBody,
        headers,
        webhookSecret: secret,
      }),
    ).toBe(true)

    const parsed = parsePaymentWebhookPayload('stripe', payload)
    expect(parsed).toMatchObject({
      isPaid: true,
      bookingId: 'b-2',
      bookingRef: 'TUR-20261202-1122',
      paymentReference: 'pi_1',
      amount: 250,
      currency: 'USD',
    })
  })

  it('generates prefixed booking refs', () => {
    expect(generateBookingRef('flight')).toMatch(/^FLT-\d{8}-[0-9A-F]{4}$/)
    expect(generateBookingRef('tour')).toMatch(/^TUR-\d{8}-[0-9A-F]{4}$/)
  })
})

describe('fare rules, Travelogy net negotiation & bank UPI link', () => {
  const sampleRules: TravelFareRule[] = [
    {
      id: 'rule-global',
      account_id: 'a1',
      created_by: 'u1',
      name: 'Global Default',
      is_active: true,
      priority: 100,
      route_pattern: '*-*',
      airline_codes: [],
      quoted_markup_percent: 10,
      quoted_markup_fixed: 0,
      negotiated_markup_percent: 2,
      negotiated_markup_fixed: 100,
      min_profit_floor: 300,
      negotiation_mode: 'lowest_net_across_apis',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
    {
      id: 'rule-del-dxb',
      account_id: 'a1',
      created_by: 'u1',
      name: 'DEL to DXB Special',
      is_active: true,
      priority: 10,
      route_pattern: 'DEL-DXB',
      airline_codes: ['AI', 'EK'],
      quoted_markup_percent: 8,
      quoted_markup_fixed: 200,
      negotiated_markup_percent: 3,
      negotiated_markup_fixed: 0,
      min_profit_floor: 400,
      negotiation_mode: 'lowest_net_across_apis',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
    {
      id: 'rule-inactive',
      account_id: 'a1',
      created_by: 'u1',
      name: 'Inactive Override',
      is_active: false,
      priority: 1,
      route_pattern: 'DEL-DXB',
      airline_codes: [],
      quoted_markup_percent: 1,
      quoted_markup_fixed: 0,
      negotiated_markup_percent: 1,
      negotiated_markup_fixed: 0,
      min_profit_floor: 0,
      negotiation_mode: 'travelogy_net_only',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ]

  it('validates travelogy and bank_upi connector providers', () => {
    expect(isValidProviderForCategory('flight_api', 'travelogy')).toBe(true)
    expect(isValidProviderForCategory('flight_api', 'bank_upi')).toBe(false)
    expect(isValidProviderForCategory('payment_gateway', 'bank_upi')).toBe(true)
  })

  it('matches route patterns and selects highest-priority active rule', () => {
    expect(matchesRoutePattern('DEL-*', 'DEL', 'BOM')).toBe(true)
    expect(matchesRoutePattern('DEL-DXB', 'DEL', 'BOM')).toBe(false)
    expect(matchesRoutePattern('*-*', 'BOM', 'GOI')).toBe(true)

    const matched = selectMatchingFareRule(sampleRules, 'DEL', 'DXB', 'AI')
    expect(matched?.id).toBe('rule-del-dxb')

    const fallback = selectMatchingFareRule(sampleRules, 'DEL', 'DXB', '6E')
    expect(fallback?.id).toBe('rule-global')
  })

  it('computes quoted fare and negotiates lowest net fare across APIs with profit floor', () => {
    const rule = sampleRules[1]
    expect(
      computeQuotedFare({
        basePublishedPrice: 15000,
        rule,
      }),
    ).toBe(16400)

    const quotedOffer: FlightOfferSummary = {
      id: 'q1',
      provider: 'amadeus',
      airline: 'Air India',
      airline_code: 'AI',
      flight_number: 'AI995',
      origin: 'DEL',
      destination: 'DXB',
      departure_at: '2026-12-20T08:00:00',
      arrival_at: '2026-12-20T10:30:00',
      stops: 0,
      base_price: 15000,
      total_price: 16400,
      currency: 'INR',
      cabin_class: 'economy',
    }

    const netOffers: FlightOfferSummary[] = [
      {
        ...quotedOffer,
        id: 't1',
        provider: 'travelogy',
        connector_id: 'c-trav',
        connector_name: 'Travelogy Net',
        base_price: 14200,
        net_price: 14200,
        total_price: 14626,
      },
      {
        ...quotedOffer,
        id: 'c1',
        provider: 'custom_rest',
        connector_id: 'c-other',
        connector_name: 'Consolidator Net',
        base_price: 14500,
        net_price: 14500,
        total_price: 14935,
      },
    ]

    const outcome = computeNegotiatedFare({
      quotedOffer,
      netOffers,
      rule,
    })
    expect(outcome).not.toBeNull()
    expect(outcome?.supplierProvider).toBe('travelogy')
    expect(outcome?.netCost).toBe(14200)
    // 14200 * 1.03 = 14626, profit = 426 >= floor 400
    expect(outcome?.negotiatedPrice).toBe(14626)
    expect(outcome?.savings).toBe(1774)

    const travelogyOnly = computeNegotiatedFare({
      quotedOffer,
      netOffers: [netOffers[1]],
      rule: { ...rule, negotiation_mode: 'travelogy_net_only' },
    })
    expect(travelogyOnly).toBeNull()
  })

  it('builds UPI intent URL and bank instructions for bank_upi connector', () => {
    const link = createBankUpiPaymentLink(
      {
        id: 'pay-upi',
        account_id: 'a1',
        created_by: 'u1',
        category: 'payment_gateway',
        provider: 'bank_upi',
        name: 'Flyongo HDFC UPI',
        is_active: true,
        is_default: true,
        config: {
          upi_id: 'flyongo@hdfcbank',
          payee_name: 'Flyongo Travels Delhi',
          bank_name: 'HDFC Bank',
          account_number: '50200012345678',
          ifsc_code: 'HDFC0000123',
        },
        secrets_encrypted: null,
        last_tested_at: null,
        last_test_status: null,
        last_test_error: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        booking_id: 'b-99',
        booking_ref: 'FLT-20261202-9999',
        amount: 14626,
        currency: 'INR',
        description: 'DEL-DXB Flight',
      },
    )
    expect(link.provider).toBe('bank_upi')
    expect(link.payment_link_url).toContain('upi://pay?')
    expect(link.payment_link_url).toContain('pa=flyongo%40hdfcbank')
    expect(link.payment_link_url).toContain('am=14626.00')
    expect(link.bank_instructions).toContain('HDFC0000123')
    expect(link.bank_instructions).toContain('50200012345678')
  })

  it('computes Layer 1 Domestic & International platform fees per Adult, Child, and Infant (<2y)', () => {
    expect(detectRouteScope('DEL', 'BOM')).toBe('domestic')
    expect(detectRouteScope('HDO', 'GOX')).toBe('domestic')
    expect(detectRouteScope('DEL', 'DXB')).toBe('international')

    const pax = { adults: 2, children: 1, infants: 1 }

    // Domestic: 2*599 + 1*599 + 1*199 = 1996
    const domBreakdown = computeQuotedFareBreakdown({
      basePublishedPrice: 12000,
      rule: null,
      origin: 'DEL',
      destination: 'BOM',
      pax,
    })
    expect(domBreakdown.route_scope).toBe('domestic')
    expect(domBreakdown.platform_fee_total).toBe(1996)
    expect(domBreakdown.final_total).toBe(13996)

    // International: 2*799 + 1*799 + 1*799 = 3196
    const intlBreakdown = computeQuotedFareBreakdown({
      basePublishedPrice: 45000,
      rule: null,
      origin: 'DEL',
      destination: 'DXB',
      pax,
    })
    expect(intlBreakdown.route_scope).toBe('international')
    expect(intlBreakdown.platform_fee_total).toBe(3196)
    expect(intlBreakdown.final_total).toBe(48196)
  })

  it('computes Layer 2 Nett Fare + Flyongo Service Fee + flexible Platform/Convenience Fee options', () => {
    const pax = { adults: 2, children: 1, infants: 1 }
    const quotedOffer: FlightOfferSummary = {
      id: 'q-dom',
      provider: 'amadeus',
      airline: 'IndiGo',
      airline_code: '6E',
      flight_number: '6E2131',
      origin: 'DEL',
      destination: 'BOM',
      departure_at: '2026-12-20T09:00:00',
      arrival_at: '2026-12-20T11:15:00',
      stops: 0,
      base_price: 12000,
      total_price: 13996,
      currency: 'INR',
      cabin_class: 'economy',
    }
    const netOffer: FlightOfferSummary = {
      ...quotedOffer,
      id: 'n-dom',
      provider: 'travelogy',
      connector_name: 'Travelogy Net',
      base_price: 11000,
      net_price: 11000,
      total_price: 11000,
    }
    const baseRule: TravelFareRule = {
      id: 'r-dom',
      account_id: 'a1',
      created_by: 'u1',
      name: 'Domestic Two-Layer',
      is_active: true,
      priority: 1,
      route_pattern: '*-*',
      route_scope: 'domestic',
      airline_codes: [],
      quoted_markup_percent: 0,
      quoted_markup_fixed: 0,
      negotiated_markup_percent: 2, // 2% of 11000 = 220
      negotiated_markup_fixed: 100, // + 100 = 320 Flyongo service fee
      min_profit_floor: 200,
      negotiation_mode: 'lowest_net_across_apis',
      platform_fee_mode: 'full',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    }

    // 1. Full platform fee: 11000 + 320 + 1996 = 13316
    const fullOutcome = computeNegotiatedFare({
      quotedOffer,
      netOffers: [netOffer],
      rule: baseRule,
      pax,
      includePlatformFee: true,
    })
    expect(fullOutcome?.breakdown?.flyongo_service_fee).toBe(320)
    expect(fullOutcome?.breakdown?.platform_fee_total).toBe(1996)
    expect(fullOutcome?.negotiatedPrice).toBe(13316)

    // 2. 50% of fixed platform fee: 11000 + 320 + 998 = 12318
    const pctOutcome = computeNegotiatedFare({
      quotedOffer,
      netOffers: [netOffer],
      rule: baseRule,
      pax,
      includePlatformFee: true,
      platformFeeOverride: { mode: 'percentage', percent: 50 },
    })
    expect(pctOutcome?.breakdown?.platform_fee_total).toBe(998)
    expect(pctOutcome?.negotiatedPrice).toBe(12318)

    // 3. Custom per-pax platform fee: 2*200 + 1*150 + 1*50 = 600 => 11920
    const customOutcome = computeNegotiatedFare({
      quotedOffer,
      netOffers: [netOffer],
      rule: baseRule,
      pax,
      includePlatformFee: true,
      platformFeeOverride: {
        mode: 'custom_amount',
        custom_adult: 200,
        custom_child: 150,
        custom_infant: 50,
      },
    })
    expect(customOutcome?.breakdown?.platform_fee_total).toBe(600)
    expect(customOutcome?.negotiatedPrice).toBe(11920)

    // 4. Waive platform fee: 11000 + 320 + 0 = 11320
    const waiveOutcome = computeNegotiatedFare({
      quotedOffer,
      netOffers: [netOffer],
      rule: baseRule,
      pax,
      includePlatformFee: true,
      platformFeeOverride: { mode: 'waive' },
    })
    expect(waiveOutcome?.breakdown?.platform_fee_total).toBe(0)
    expect(waiveOutcome?.negotiatedPrice).toBe(11320)

    // 5. computeAllNegotiatedFares returns all net offers sorted lowest-first
    const secondNetOffer: FlightOfferSummary = {
      ...netOffer,
      id: 'n-dom-2',
      provider: 'custom_rest',
      connector_name: 'Consolidator Net',
      base_price: 10500,
      net_price: 10500,
      total_price: 10500,
    }
    const allOutcomes = computeAllNegotiatedFares({
      quotedOffer,
      netOffers: [netOffer, secondNetOffer],
      rule: baseRule,
      pax,
      includePlatformFee: true,
      platformFeeOverride: { mode: 'waive' },
    })
    expect(allOutcomes).toHaveLength(2)
    expect(allOutcomes[0].netCost).toBe(10500)
    expect(allOutcomes[1].netCost).toBe(11000)
  })

  it('builds Travelogy Client 2.0 Air_Search payload and parses TripDetails response', () => {
    expect(
      normalizeTravelogyEndpointUrl(
        'http://api.travelogy.online/Flight/AirAPIService.svc/JSONService/Air_Search',
      ),
    ).toBe(
      'https://api.travelogy.online/Flight/AirAPIService.svc/JSONService/Air_Search',
    )

    const payload = buildTravelogyAirSearchPayload({
      authHeader: {
        UserId: 'FLYONGO_USER',
        Password: 'secret',
        IP_Address: '103.1.2.3',
        Request_Id: 'REQ-123',
        IMEI_Number: '9536615000',
      },
      origin: 'DEL',
      destination: 'BOM',
      departureDate: '2026-12-20',
      pax: { adults: 2, children: 1, infants: 1 },
      cabinClass: 'economy',
    })
    expect(payload.Travel_Type).toBe(0)
    expect(payload.Booking_Type).toBe(0)
    expect(payload.Adult_Count).toBe('2')
    expect(payload.Child_Count).toBe('1')
    expect(payload.Infant_Count).toBe('1')
    expect((payload.TripInfo as Array<Record<string, unknown>>)[0].TravelDate).toBe(
      '12/20/2026',
    )

    const offers = parseTravelogyAirSearchResponse({
      json: {
        Response_Header: { Error_Code: '0000', Error_Desc: 'SUCCESS' },
        Search_Key: 'SK_ABC',
        TripDetails: [
          {
            Flights: [
              {
                Airline_Code: 'SG',
                Origin: 'DEL',
                Destination: 'BOM',
                Flight_Key: 'FK_123',
                Flight_Id: 'FID_1',
                Fares: [
                  {
                    Fare_Id: 'FARE_CP',
                    ProductClass: 'CP',
                    Refundable: true,
                    Seats_Available: '4',
                    FareDetails: [
                      {
                        PAX_Type: 0,
                        Total_Amount: 5000,
                        Net_Commission: 250,
                        Promo_Discount: 0,
                        Currency_Code: 'INR',
                      },
                      {
                        PAX_Type: 1,
                        Total_Amount: 4500,
                        Net_Commission: 200,
                        Promo_Discount: 0,
                        Currency_Code: 'INR',
                      },
                      {
                        PAX_Type: 2,
                        Total_Amount: 1500,
                        Net_Commission: 0,
                        Promo_Discount: 0,
                        Currency_Code: 'INR',
                      },
                    ],
                  },
                ],
                Segments: [
                  {
                    Airline_Code: 'SG',
                    Airline_Name: 'SpiceJet',
                    Flight_Number: '6287',
                    Origin: 'DEL',
                    Destination: 'BOM',
                    Departure_DateTime: '12/20/2026 08:00',
                    Arrival_DateTime: '12/20/2026 10:15',
                    Duration: '02:15',
                  },
                ],
              },
            ],
          },
        ],
      },
      origin: 'DEL',
      destination: 'BOM',
      departureDate: '2026-12-20',
      cabinClass: 'economy',
      currency: 'INR',
      fareMode: 'net',
      pax: { adults: 2, children: 1, infants: 1 },
    })

    expect(offers).toHaveLength(1)
    expect(offers[0].flight_number).toBe('SG6287')
    // Published: 2*5000 + 1*4500 + 1*1500 = 16000
    expect(offers[0].published_price).toBe(16000)
    // Nett: 2*(5000-250) + 1*(4500-200) + 1*1500 = 9500 + 4300 + 1500 = 15300
    expect(offers[0].net_price).toBe(15300)
    expect((offers[0].raw_offer as Record<string, unknown>).Search_Key).toBe(
      'SK_ABC',
    )
  })
})
