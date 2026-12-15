import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NON_FLYONGO_THEME,
  buildCustomThemeVars,
  normalizeBrandTheme,
} from './themes'

describe('themes & brand_theme helpers', () => {
  it('defaults non-FLYONGO accounts to whatsapp theme', () => {
    expect(DEFAULT_NON_FLYONGO_THEME).toBe('whatsapp')
  })

  it('normalizes preset and custom hex brand themes safely', () => {
    expect(normalizeBrandTheme({ preset: 'whatsapp' })).toEqual({
      preset: 'whatsapp',
      customColor: null,
    })
    expect(normalizeBrandTheme({ preset: 'custom', customColor: ' #0A7B5C ' })).toEqual({
      preset: 'custom',
      customColor: '#0a7b5c',
    })
    expect(normalizeBrandTheme({ preset: 'custom', customColor: 'javascript:alert(1)' })).toBeNull()
    expect(normalizeBrandTheme({ preset: 'unknown-theme' })).toBeNull()
  })

  it('computes accessible foreground contrast for custom colors', () => {
    const darkVars = buildCustomThemeVars('#00A884')
    expect(darkVars['--primary']).toBe('#00A884')
    expect(darkVars['--primary-foreground']).toBe('#ffffff')

    const lightVars = buildCustomThemeVars('#F5E663')
    expect(lightVars['--primary-foreground']).toBe('#111b21')
  })
})
