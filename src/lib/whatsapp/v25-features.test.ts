import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/i18n/translate', () => ({
  getT: () => (key: string) => key,
}))
vi.mock('@/lib/whatsapp/send-message', () => ({
  sendMessageToConversation: vi.fn(),
}))

import { META_API_BASE, META_API_VERSION } from './meta-api'
import { detectOptPreferenceKeyword } from './opt-out'
import {
  interactivePayloadPreviewText,
  validateInteractivePayload,
} from './interactive'
import { buildSendComponents } from './template-send-builder'
import {
  buildPostTripCsatMessage,
  buildPreDepartureMessage,
  buildQuoteFollowupMessage,
} from '@/lib/travel/scheduler'
import type { MessageTemplate } from '@/types'
import type { TravelBooking } from '@/lib/travel/types'

describe('WhatsApp v25 API, opt-out, interactive CTA & template extensions', () => {
  it('uses Graph API v25.0', () => {
    expect(META_API_VERSION).toBe('v25.0')
    expect(META_API_BASE).toBe('https://graph.facebook.com/v25.0')
  })

  it('detects STOP / START opt-out and opt-in keywords accurately', () => {
    expect(detectOptPreferenceKeyword('STOP')).toBe('opt_out')
    expect(detectOptPreferenceKeyword('unsubscribe.')).toBe('opt_out')
    expect(detectOptPreferenceKeyword('opt out!')).toBe('opt_out')
    expect(detectOptPreferenceKeyword('START')).toBe('opt_in')
    expect(detectOptPreferenceKeyword('resubscribe')).toBe('opt_in')
    expect(detectOptPreferenceKeyword('Please stop checking Delhi flights')).toBeNull()
  })

  it('validates and previews Interactive CTA URL payloads', () => {
    expect(
      validateInteractivePayload({
        kind: 'cta_url',
        body: 'Complete your Delhi–Dubai ticket booking.',
        display_text: 'Pay Now',
        url: 'https://flyongo.travel/pay/123',
      }),
    ).toEqual({ ok: true })

    expect(
      validateInteractivePayload({
        kind: 'cta_url',
        body: 'Test',
        display_text: 'Button text much longer than twenty chars',
        url: 'https://flyongo.travel',
      }).ok,
    ).toBe(false)

    expect(
      interactivePayloadPreviewText({
        kind: 'cta_url',
        body: '',
        display_text: 'Pay Now',
        url: 'https://flyongo.travel',
      }),
    ).toBe('[link: Pay Now]')
  })

  it('builds limited_time_offer and carousel components when present on templates', () => {
    const template: MessageTemplate = {
      id: 'tpl-1',
      user_id: 'u-1',
      name: 'winter_flash_sale',
      category: 'Marketing',
      language: 'en_US',
      body_text: 'Hello {{1}}, winter deals are live!',
      limited_time_offer: { text: 'Winter Deal', has_expiration: true },
      carousel_cards: [
        {
          header_type: 'image',
          header_media_url: 'https://flyongo.travel/goa.jpg',
          body_text: 'Goa Package {{1}}',
          buttons: [{ type: 'URL', text: 'Book', url: 'https://flyongo.travel/{{1}}' }],
        },
      ],
      created_at: '2026-12-02T00:00:00Z',
    }

    const components = buildSendComponents(template, {
      body: ['Rohit'],
      ltoExpirationMs: 1796300000000,
      carouselCards: [
        {
          body: ['INR 9999'],
          buttonParams: { 0: 'goa' },
        },
      ],
    })

    expect(components.some((c) => c.type === 'limited_time_offer')).toBe(true)
    const carousel = components.find((c) => c.type === 'carousel')
    expect(carousel).toBeDefined()
    if (carousel?.type === 'carousel') {
      expect(carousel.cards).toHaveLength(1)
      expect(carousel.cards[0].components.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('formats travel scheduler messages with PNR, negotiation nudge & Google review link', () => {
    const booking: TravelBooking = {
      id: 'bk-1',
      account_id: 'acc-1',
      created_by: 'u-1',
      booking_ref: 'FLT-20261202-ABCD',
      booking_type: 'flight',
      source: 'whatsapp_flow',
      status: 'quoted',
      contact_id: 'c-1',
      conversation_id: 'conv-1',
      assigned_agent_id: null,
      deal_id: null,
      tour_package_id: null,
      customer_name: 'Rohit',
      customer_phone: '+919354288507',
      customer_email: null,
      origin: 'DEL',
      destination: 'DXB',
      departure_date: '2026-12-20',
      return_date: null,
      trip_type: 'one_way',
      passengers_count: 1,
      cabin_class: 'economy',
      flight_offer: null,
      travel_start_date: null,
      travelers_count: 1,
      tour_snapshot: null,
      total_amount: 16400,
      currency: 'INR',
      payment_status: 'link_sent',
      payment_provider: 'bank_upi',
      payment_connector_id: null,
      payment_link_id: null,
      payment_link_url: 'upi://pay?pa=flyongo@hdfcbank',
      payment_reference: null,
      paid_at: null,
      pnr: 'AB12CD',
      ticket_number: '176-1234567890',
      supplier_ref: null,
      voucher_url: null,
      ticketed_at: null,
      ticketed_by: null,
      agent_notes: null,
      passenger_details: [],
      created_at: '2026-12-02T00:00:00Z',
      updated_at: '2026-12-02T00:00:00Z',
    }

    const quoteMsg = buildQuoteFollowupMessage(booking, true)
    expect(quoteMsg).toContain('FLT-20261202-ABCD')
    expect(quoteMsg).toContain('NEGOTIATE')

    const preMsg = buildPreDepartureMessage(booking)
    expect(preMsg).toContain('AB12CD')
    expect(preMsg).toContain('DEL → DXB')

    const csatMsg = buildPostTripCsatMessage(booking, 'https://g.page/r/flyongo')
    expect(csatMsg).toContain('https://g.page/r/flyongo')
  })
})
