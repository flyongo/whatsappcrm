/**
 * Opt-out / DND compliance helpers for WhatsApp marketing & broadcasts.
 */

const OPT_OUT_EXACT = new Set([
  'stop',
  'stopall',
  'unsubscribe',
  'optout',
  'opt-out',
  'opt out',
  'cancel',
  'end',
  'quit',
  'dnd',
  'stop promo',
  'stop promotions',
  'no promo',
])

const OPT_IN_EXACT = new Set([
  'start',
  'allow',
  'yes',
  'subscribe',
  'resubscribe',
  'optin',
  'opt-in',
  'opt in',
  'unstop',
])

export type OptPreferenceAction = 'opt_out' | 'opt_in' | null

/**
 * Detect explicit WhatsApp opt-out (`STOP` / `UNSUBSCRIBE`) or opt-in (`START` /
 * `ALLOW` / `RESUBSCRIBE`) keywords on a short standalone customer message.
 * Workspace custom keyword lists extend (and take priority over) built-in defaults.
 */
export function detectOptPreferenceKeyword(
  text: string,
  customOptOutKeywords?: string[],
  customOptInKeywords?: string[],
): OptPreferenceAction {
  const normalized = text.trim().toLowerCase().replace(/[.!?,]+$/g, '')
  if (!normalized || normalized.length > 48) return null

  const customOut = new Set(
    (customOptOutKeywords ?? [])
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean),
  )
  const customIn = new Set(
    (customOptInKeywords ?? [])
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean),
  )

  if (customOut.has(normalized) || OPT_OUT_EXACT.has(normalized)) return 'opt_out'
  if (customIn.has(normalized) || OPT_IN_EXACT.has(normalized)) return 'opt_in'
  return null
}
