import type { SupabaseClient } from '@supabase/supabase-js'
import { sendReactionMessage } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'
import { resolveContactSendTarget } from '@/lib/whatsapp/wa-identity'
import { setBusinessReaction } from '@/lib/inbox/business-reaction'
import { externalMutationsBlockedMode } from '@/lib/travel-catalogs/diagnostic-transport'

export interface ReactionItem {
  emoji: string
  label: string
}

export const STANDARD_QUICK_REACTIONS: ReactionItem[] = [
  { emoji: '👍', label: 'Thumbs up' },
  { emoji: '❤️', label: 'Love' },
  { emoji: '😂', label: 'Laugh' },
  { emoji: '😮', label: 'Wow' },
  { emoji: '😢', label: 'Sad' },
  { emoji: '🙏', label: 'Thanks' },
  { emoji: '🫡', label: 'Salute / Noted' },
  { emoji: '⏳', label: 'Checking / Taking time' },
  { emoji: '✅', label: 'Confirmed / Done' },
]

export const TRAVEL_REACTION_GROUPS: Array<{
  title: string
  items: ReactionItem[]
}> = [
  {
    title: 'Flights & Air Charter',
    items: [
      { emoji: '✈️', label: 'Flights' },
      { emoji: '🛫', label: 'Departure' },
      { emoji: '🛩️', label: 'Air Charter / Private Aircraft' },
      { emoji: '🚁', label: 'Helicopter Charter' },
      { emoji: '🚑', label: 'Air Ambulance' },
    ],
  },
  {
    title: 'Hotels, Holidays & Tours',
    items: [
      { emoji: '🏨', label: 'Hotel' },
      { emoji: '🏖️', label: 'Holiday Package' },
      { emoji: '🛕', label: 'Religious Tour' },
      { emoji: '🕌', label: 'Umrah / Hajj Tour' },
      { emoji: '⛰️', label: 'Hill & Adventure Tour' },
    ],
  },
  {
    title: 'Visa, Forex, Insurance & MICE',
    items: [
      { emoji: '🛂', label: 'Travel / Tourist Visa' },
      { emoji: '💱', label: 'Forex' },
      { emoji: '🛡️', label: 'Travel Insurance' },
      { emoji: '🚕', label: 'Transfers / Cab Booking' },
      { emoji: '🏢', label: 'MICE / Corporate' },
    ],
  },
]

const ACK_ONLY_REGEX =
  /^(?:ok+|okay+|kk+|k|thanks?(?:\s+you)?|thnx|ty|shukriya|dhanyawad|got\s+it|noted|alright|fine|great|cool|nice|sure|done|yep|yup|ji|👍|🙏|👌|🫡|✅)[.!,\s]*$/i

export function isAckOnlyNoReplyNeeded(text: string): boolean {
  const clean = (text || '').trim()
  if (!clean || clean.length > 32) return false
  return ACK_ONLY_REGEX.test(clean)
}

export function pickAckReaction(text: string): string {
  const lower = (text || '').toLowerCase()
  if (/\b(thanks?|thank\s*you|thnx|ty|shukriya|dhanyawad|🙏)\b/i.test(lower)) {
    return '🙏'
  }
  return '👍'
}

/**
 * Context-aware reaction picker for Flyongo Travel Concierge.
 * Returns `null` when no reaction is appropriate (e.g. greetings,
 * unsupported/system messages, or generic questions) so we never spam
 * meaningless `⏳` hourglass reactions.
 */
export function pickTravelReactionForMessage(text: string): string | null {
  const clean = (text || '').trim()
  if (!clean || clean.startsWith('[Unsupported message type:')) {
    return null
  }
  const lower = clean.toLowerCase()
  if (/\b(air\s*ambulance|medical\s*evac|medevac|patient\s*flight)\b/i.test(lower)) {
    return '🚑'
  }
  if (/\b(helicopter|chopper|heli\s*charter|kedarnath\s*heli)\b/i.test(lower)) {
    return '🚁'
  }
  if (/\b(air\s*charter|private\s*(?:jet|aircraft|plane)|charter\s*flight)\b/i.test(lower)) {
    return '🛩️'
  }
  if (
    /\b(flight|flights|air\s*ticket|boarding\s*pass|web\s*check[\s-]?in|pnr|indigo|air\s*india|vistara|emirates|economy|business\s*class|nonstop|oneway|round\s*trip)\b/i.test(
      lower,
    )
  ) {
    return '✈️'
  }
  if (/\b(hotel|hotels|resort|room|stay|villa|check[\s-]?in\s*hotel)\b/i.test(lower)) {
    return '🏨'
  }
  if (
    /\b(religious|temple|yatra|char\s*dham|chardham|vaishno|tirupati|kashi|varanasi|ayodhya|darshan|pilgrimage)\b/i.test(
      lower,
    )
  ) {
    return '🛕'
  }
  if (/\b(umrah|hajj|makkah|madina|medina)\b/i.test(lower)) {
    return '🕌'
  }
  if (/\b(visa|tourist\s*visa|e-?visa|passport|embassy|schengen|vfs)\b/i.test(lower)) {
    return '🛂'
  }
  if (/\b(forex|currency|exchange\s*rate|foreign\s*exchange|usd|aed|eur|gbp)\b/i.test(lower)) {
    return '💱'
  }
  if (/\b(insurance|travel\s*insurance|policy|medical\s*cover)\b/i.test(lower)) {
    return '🛡️'
  }
  if (/\b(cab|taxi|transfer|airport\s*pickup|drop|car\s*rental|tempo\s*traveller|chauffeur)\b/i.test(lower)) {
    return '🚕'
  }
  if (/\b(mice|corporate\s*tour|conference|offsite|incentive|group\s*event)\b/i.test(lower)) {
    return '🏢'
  }
  if (/\b(holiday|package|itinerary|tour|honeymoon|vacation|trip)\b/i.test(lower)) {
    return '🏖️'
  }
  if (/\b(thanks?|thank\s*you|shukriya|dhanyawad)\b/i.test(lower)) {
    return '🙏'
  }
  if (/\b(status|update|pending|waiting|kitna\s*time|how\s*long)\b/i.test(lower)) {
    return '⏳'
  }
  return null
}

export async function sendAutoReactionToInbound(params: {
  db: SupabaseClient
  accountId: string
  conversationId: string
  contactId: string
  inboundMessageId: string
  emoji: string
}): Promise<void> {
  if (externalMutationsBlockedMode()) return
  const { db, accountId, conversationId, contactId, inboundMessageId, emoji } = params
  if (!inboundMessageId || !emoji) return

  try {
    const [configRes, contactRes, internalMsgRes] = await Promise.all([
      db
        .from('whatsapp_config')
        .select('phone_number_id, access_token, user_id')
        .eq('account_id', accountId)
        .maybeSingle(),
      db
        .from('contacts')
        .select('phone, wa_user_id')
        .eq('id', contactId)
        .maybeSingle(),
      db
        .from('messages')
        .select('id')
        .eq('conversation_id', conversationId)
        .eq('message_id', inboundMessageId)
        .maybeSingle(),
    ])

    const config = configRes.data
    const contact = contactRes.data
    if (!config?.phone_number_id || !config?.access_token || !contact) return

    const sendTarget = resolveContactSendTarget(contact)
    if (!sendTarget) return

    const accessToken = decrypt(config.access_token)
    await sendReactionMessage({
      phoneNumberId: config.phone_number_id,
      accessToken,
      to: sendTarget.target,
      targetMessageId: inboundMessageId,
      emoji,
    })

    if (internalMsgRes.data?.id) {
      await setBusinessReaction(
        db,
        {
          messageId: internalMsgRes.data.id,
          conversationId,
        },
        config.user_id || accountId,
        emoji,
      ).catch(() => undefined)
    }
  } catch (err) {
    console.warn('[travel-reactions] auto-reaction failed (non-fatal):', err)
  }
}
