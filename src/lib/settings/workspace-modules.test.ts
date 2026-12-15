import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ENABLED_MODULES_GENERAL,
  DEFAULT_ENABLED_MODULES_TRAVEL,
  normalizeBusinessType,
  normalizeEnabledModules,
} from './workspace-settings'

describe('Per-account business type & optional modules', () => {
  it('defaults existing accounts to travel with all modules enabled', () => {
    expect(normalizeBusinessType(undefined)).toBe('travel')
    expect(normalizeBusinessType('travel')).toBe('travel')
    expect(normalizeEnabledModules(undefined, 'travel')).toEqual(DEFAULT_ENABLED_MODULES_TRAVEL)
  })

  it('defaults general (non-travel) accounts with travel modules switched off', () => {
    expect(normalizeBusinessType('general')).toBe('general')
    const modules = normalizeEnabledModules(undefined, 'general')
    expect(modules).toEqual(DEFAULT_ENABLED_MODULES_GENERAL)
    expect(modules.travel_desk).toBe(false)
    expect(modules.travel_catalogs).toBe(false)
    expect(modules.commerce).toBe(true)
    expect(modules.ads).toBe(true)
  })

  it('preserves explicit owner overrides on optional modules', () => {
    const custom = normalizeEnabledModules(
      { travel_desk: false, travel_catalogs: false, commerce: false, ads: true, ai_concierge: false },
      'general',
    )
    expect(custom).toEqual({
      travel_desk: false,
      travel_catalogs: false,
      commerce: false,
      ads: true,
      ai_concierge: false,
    })
  })
})
