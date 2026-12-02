import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CHAT_SETTINGS,
  isWithinWorkingHours,
  maskPhoneNumber,
  normalizeChatSettings,
  normalizeOptinSettings,
  shouldMaskPhones,
} from './workspace-settings'

describe('workspace-settings helpers', () => {
  it('normalizes optin and chat defaults with Asia/Kolkata timezone', () => {
    const optin = normalizeOptinSettings(null)
    expect(optin.api_campaign_opt_out).toBe(true)
    expect(optin.opt_out_keywords).toContain('STOP')
    expect(optin.opt_in_keywords).toContain('START')

    const chat = normalizeChatSettings(undefined)
    expect(chat.working_hours.timezone).toBe('Asia/Kolkata')
    expect(chat.working_hours.sun.open).toBe(false)
  })

  it('evaluates IST working hours accurately', () => {
    // Wed 2026-12-02 11:00 IST === 05:30 UTC (open 09:30-19:30)
    const openTime = new Date('2026-12-02T05:30:00Z')
    expect(isWithinWorkingHours(DEFAULT_CHAT_SETTINGS, openTime)).toBe(true)

    // Wed 2026-12-02 22:00 IST === 16:30 UTC (closed)
    const afterHours = new Date('2026-12-02T16:30:00Z')
    expect(isWithinWorkingHours(DEFAULT_CHAT_SETTINGS, afterHours)).toBe(false)
  })

  it('masks Indian and international numbers for agent/viewer roles when enabled', () => {
    expect(shouldMaskPhones('agent', { number_masking_for_agents: true })).toBe(true)
    expect(shouldMaskPhones('viewer', { number_masking_for_agents: true })).toBe(true)
    expect(shouldMaskPhones('admin', { number_masking_for_agents: true })).toBe(false)
    expect(shouldMaskPhones('owner', { number_masking_for_agents: true })).toBe(false)

    expect(maskPhoneNumber('+919354288507', true)).toBe('+91 ••••••8507')
    expect(maskPhoneNumber('+919354288507', false)).toBe('+919354288507')
    expect(maskPhoneNumber('14155550123', true)).toBe('•••••••0123')
  })
})
