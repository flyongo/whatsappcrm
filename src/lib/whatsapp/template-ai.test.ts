import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/i18n/translate', () => ({
  getT: () => (k: string) => k,
  t: (k: string) => k,
}))

vi.mock('@/lib/whatsapp/send-message', () => ({
  sendMessageToConversation: vi.fn(),
}))

import { auditTemplateDesign } from './template-ai'
import { isFrequencyCapError, META_API_VERSION } from './meta-api'
import { buildMetaTemplatePayload } from './template-components'
import { isTemplateWebhookField } from './template-webhook'

describe('Meta Graph API v27.0 + India Template AI Scorer', () => {
  it('uses Meta Graph API v27.0 and detects India frequency cap errors', () => {
    expect(META_API_VERSION).toBe('v27.0')
    expect(isFrequencyCapError('(#131026) Message undeliverable — frequency cap')).toBe(true)
    expect(isFrequencyCapError('(#131049) Healthy ecosystem marketing cap reached')).toBe(true)
    expect(isFrequencyCapError('(#100) Invalid param')).toBe(false)
    expect(isTemplateWebhookField('template_category_update')).toBe(true)
    expect(isTemplateWebhookField('template_correct_category_detection')).toBe(true)
  })

  it('supports v27 CATALOG, CALL_PERMISSION_REQUEST & 10-card CAROUSEL templates', () => {
    const cat = buildMetaTemplatePayload({
      name: 'flyongo_catalog_deals',
      category: 'Marketing',
      template_format: 'CATALOG',
      language: 'en',
      body_text: 'Browse our latest Dubai & Thailand packages in INR.',
    })
    expect(cat.components.find((c) => c.type === 'BUTTONS')?.buttons?.[0]).toEqual({
      type: 'CATALOG',
      text: 'View catalog',
    })

    const callPerm = buildMetaTemplatePayload({
      name: 'flyongo_call_perm',
      category: 'Utility',
      template_format: 'CALL_PERMISSION_REQUEST',
      language: 'en',
      body_text: 'May we call you on WhatsApp regarding your flight ticket?',
    })
    expect(callPerm.components.some((c) => c.type === 'CALL_PERMISSION_REQUEST')).toBe(true)

    const carousel = buildMetaTemplatePayload({
      name: 'flyongo_carousel',
      category: 'Marketing',
      template_format: 'CAROUSEL',
      language: 'en',
      body_text: 'Explore top deals from Delhi!',
      carousel_cards: [
        {
          header_type: 'image',
          header_media_url: 'https://flyongo.com/dubai.jpg',
          body_text: 'Dubai 4N/5D • ₹44,999',
          buttons: [{ type: 'URL', text: 'Book', url: 'https://flyongo.com' }],
        },
      ],
    })
    const carouselComp = carousel.components.find((c) => c.type === 'CAROUSEL')
    expect(carouselComp?.cards).toHaveLength(1)
  })

  it('supports NAMED parameter_format and FLOW buttons in Meta v26 template payloads', () => {
    const built = buildMetaTemplatePayload({
      name: 'flyongo_india_flow_quote',
      category: 'Marketing',
      language: 'en',
      parameter_format: 'NAMED',
      body_text: 'Namaste {{customer_name}}, unlock lowest INR fares for your upcoming trip.',
      buttons: [
        { type: 'FLOW', text: 'Search Flights', flow_id: 'flow_123', flow_action: 'navigate' },
      ],
      sample_values: { body: ['Rahul'] },
    })

    expect(built.parameter_format).toBe('NAMED')
    expect(built.components.find((c) => c.type === 'BUTTONS')?.buttons?.[0]).toEqual({
      type: 'FLOW',
      text: 'Search Flights',
      flow_id: 'flow_123',
      flow_action: 'navigate',
    })
  })

  it('scores an INR + opt-out + interactive CTA Marketing template highly', () => {
    const report = auditTemplateDesign({
      name: 'flyongo_del_dxb_inr',
      category: 'Marketing',
      language: 'en',
      header_type: 'image',
      body_text:
        'Namaste {{1}},\nYour Delhi to Dubai partner fare check is ready at ₹19,450 per adult!\nTap below to lock the lowest net rate with GST invoice support.',
      footer_text: 'FLYONGO • Reply STOP to opt out',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Lock Lowest Fare' },
        { type: 'URL', text: 'View Itinerary', url: 'https://flyongo.com' },
      ],
      sample_values: { body: ['Rahul'] },
    })

    expect(report.overall_score).toBeGreaterThanOrEqual(80)
    expect(report.approval_probability).toBe('High')
    expect(report.risks).toHaveLength(0)
    expect(report.highlights.some((h) => h.includes('₹ / INR'))).toBe(true)
  })

  it('flags promotional Utility templates, leading variables, and shortened links', () => {
    const report = auditTemplateDesign({
      name: 'bad_utility_promo',
      category: 'Utility',
      language: 'en',
      body_text: '{{1}} FLASH DEAL! 50% discount! Visit bit.ly/promo right now {{2}}',
      buttons: [{ type: 'URL', text: 'Book', url: 'https://bit.ly/promo' }],
      sample_values: { body: ['Hi', 'Today'] },
    })

    expect(report.category_recommendation).toBe('Marketing')
    expect(report.approval_probability).toBe('Risky')
    expect(report.risks.length).toBeGreaterThanOrEqual(3)
  })
})
