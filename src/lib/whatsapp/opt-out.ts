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
 * `RESUBSCRIBE`) keywords on a short standalone customer message.
 */
export function detectOptPreferenceKeyword(text: string): OptPreferenceAction {
  const normalized = text.trim().toLowerCase().replace(/[.!?,]+$/g, '')
  if (!normalized || normalized.length > 32) return null
  if (OPT_OUT_EXACT.has(normalized)) return 'opt_out'
  if (OPT_IN_EXACT.has(normalized)) return 'opt_in'
  return null
}
