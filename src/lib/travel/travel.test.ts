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
  computeNegotiatedFare,
  computeQuotedFare,
  matchesRoutePattern,
  selectMatchingFareRule,
} from './fare-rules'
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
})
