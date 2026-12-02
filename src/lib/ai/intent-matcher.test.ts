import { describe, expect, it } from 'vitest'
import { findBestIntentRule } from './intent-matcher'

describe('semantic AI intent matcher', () => {
  it('matches natural customer phrasing against configured intent rules', () => {
    const res = findBestIntentRule('Can you tell me where my order is and tracking link?', [
      {
        id: '1',
        account_id: 'a1',
        name: 'Track Order',
        description: 'Track shipment status and delivery updates',
        sample_phrases: ['where is my order', 'track shipment status', 'delivery tracking'],
        action_type: 'workflow',
        target_id: 'f1',
        reply_text: null,
        confidence_threshold: 0.5,
        is_active: true,
        match_count: 0,
        last_matched_at: null,
        created_at: '',
      },
      {
        id: '2',
        account_id: 'a1',
        name: 'Refund Policy',
        description: 'Cancel order or refund',
        sample_phrases: ['cancel booking', 'want refund'],
        action_type: 'custom_reply',
        target_id: null,
        reply_text: 'Refund policy details',
        confidence_threshold: 0.6,
        is_active: true,
        match_count: 0,
        last_matched_at: null,
        created_at: '',
      },
    ])
    expect(res?.rule.name).toBe('Track Order')
    expect(res?.score).toBeGreaterThanOrEqual(0.5)
  })
})
