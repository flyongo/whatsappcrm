import { describe, expect, it } from 'vitest'
import { parsePlainLanguageAutomation } from './perisclaw-missions'

describe('Perisclaw plain-language automation & mission parser', () => {
  it('detects multi-step Missions with follow-up cadence and miss escalation', () => {
    const plan = parsePlainLanguageAutomation(
      'Ask Ravi for passport by Friday. Follow up every 12 hours and escalate after 3 misses.',
    )
    expect(plan.kind).toBe('mission')
    expect(plan.follow_up_interval_hours).toBe(12)
    expect(plan.max_misses).toBe(3)
    expect(plan.require_approval).toBe(true)
  })

  it('detects keyword triggers from quoted phrases', () => {
    const plan = parsePlainLanguageAutomation(
      'When someone says "approved" or "confirmed", reply with confirmation.',
    )
    expect(plan.kind).toBe('automation')
    expect(plan.trigger_type).toBe('keyword_match')
    expect(plan.keywords).toEqual(['approved', 'confirmed'])
  })

  it('detects recurring schedules and CTWA ad leads', () => {
    const daily = parsePlainLanguageAutomation(
      'Every morning summarize urgent client chats.',
    )
    expect(daily.trigger_type).toBe('time_based')

    const ctwa = parsePlainLanguageAutomation(
      'When a Click to WhatsApp ad lead arrives, send Flyongo offer auto-send.',
    )
    expect(ctwa.trigger_type).toBe('ctwa_ad_referral')
    expect(ctwa.require_approval).toBe(false)
  })
})
