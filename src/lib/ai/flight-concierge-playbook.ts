export type FlightIntent =
  | 'greeting_proactive'
  | 'steal_deal_or_negotiate'
  | 'route_search'
  | 'date_flexibility'
  | 'baggage_cabin'
  | 'cancellation_reschedule'
  | 'web_checkin'
  | 'disruption_delay'
  | 'payment_ticket_status'
  | 'group_corporate'
  | 'special_pax'
  | 'visa_transit'

export const AIRLINE_CHECKIN_LINKS: Array<{ code: string; name: string; url: string }> = [
  { code: '6E', name: 'IndiGo', url: 'https://www.goindigo.in/web-check-in.html' },
  { code: 'AI', name: 'Air India', url: 'https://www.airindia.com/in/en/manage/web-checkin.html' },
  { code: 'IX', name: 'Air India Express', url: 'https://www.airindiaexpress.com/checkin' },
  { code: 'QP', name: 'Akasa Air', url: 'https://www.akasaair.com/check-in' },
  { code: 'SG', name: 'SpiceJet', url: 'https://www.spicejet.com/' },
  { code: 'EK', name: 'Emirates', url: 'https://www.emirates.com/in/english/manage-booking/online-check-in/' },
  { code: 'QR', name: 'Qatar Airways', url: 'https://www.qatarairways.com/en/services-checking-in.html' },
  { code: 'EY', name: 'Etihad Airways', url: 'https://www.etihad.com/en-in/manage/check-in' },
  { code: 'SQ', name: 'Singapore Airlines', url: 'https://www.singaporeair.com/en_UK/plan-and-book/your-booking/checkin/' },
]

export function classifyFlightIntents(text: string): FlightIntent[] {
  const intents: FlightIntent[] = []
  const t = text.trim()

  if (/^(hi|hello|hey|morning|good morning|good evening|namaste|hii+|yo)\b/i.test(t) && t.length <= 45) {
    intents.push('greeting_proactive')
  }
  if (/\b(steal deal|steal|discount|negotiate|push for|price drop|sasta|kam|offer|coupon|cheapest)\b/i.test(t)) {
    intents.push('steal_deal_or_negotiate')
  }
  if (/\b(flight|flights|fly|nonstop|non-stop|direct|one.?way|round.?trip|return|del|dxn|hdo|bom|blr|pat|sxr|ccu|maa|hyd|goi|dxb|sin|bkk|pnq|amd|cok|jaipur|patna|bengaluru|bangalore|delhi|mumbai|srinagar)\b/i.test(t)) {
    intents.push('route_search')
  }
  if (/\b(tomorrow|tonight|next week|weekend|other date|another date|flexible|kal|aaj|parso)\b/i.test(t)) {
    intents.push('date_flexibility')
  }
  if (/\b(bag|bags|baggage|luggage|kg|kilo|cabin|check.?in bag|extra bag)\b/i.test(t)) {
    intents.push('baggage_cabin')
  }
  if (/\b(cancel|cancellation|refund|refundable|reschedule|date change|modify|penalty|dgca|24.?hour)\b/i.test(t)) {
    intents.push('cancellation_reschedule')
  }
  if (/\b(web.?check.?in|check.?in|boarding pass|seat|window|aisle|xl seat)\b/i.test(t)) {
    intents.push('web_checkin')
  }
  if (/\b(delay|delayed|cancelled|missed|rebook|late|rescheduled|connection|pickup)\b/i.test(t)) {
    intents.push('disruption_delay')
  }
  if (/\b(paid|payment|ticket|ticketed|pnr|confirmed|pending|status|upi|razorpay)\b/i.test(t)) {
    intents.push('payment_ticket_status')
  }
  if (/\b(group|corporate|company|mice|10 pax|15 pax|team|bulk)\b/i.test(t)) {
    intents.push('group_corporate')
  }
  if (/\b(infant|baby|child|senior|wheelchair|student|armed forces|doctor)\b/i.test(t)) {
    intents.push('special_pax')
  }
  if (/\b(visa|transit|passport|layover|immigration|timatic)\b/i.test(t)) {
    intents.push('visa_transit')
  }

  return intents
}

export function extractRouteFromText(text: string): string | null {
  const match = text.match(
    /\b(?:from\s+)?([A-Za-z]{3,18})\s+(?:to|->|-)\s+([A-Za-z]{3,18})\b/i,
  )
  if (!match?.[1] || !match?.[2]) return null
  const from = match[1].trim()
  const to = match[2].trim()
  const ignore = new Set([
    'how', 'what', 'when', 'want', 'need', 'check', 'push', 'take', 'find', 'book',
    'free', 'share', 'happy', 'assist', 'feel', 'going', 'able', 'ready', 'try',
    'used', 'back', 'here', 'reply', 'send', 'chat', 'talk', 'speak', 'know',
    'make', 'look', 'give', 'tell', 'come', 'wait', 'love', 'like', 'good', 'best',
  ])
  if (ignore.has(from.toLowerCase()) || ignore.has(to.toLowerCase())) return null
  return `${from} -> ${to}`
}

export function buildFlightConciergeGuidance(args: {
  text: string
  customerName?: string | null
  regularRoute?: string | null
}): string | null {
  const intents = classifyFlightIntents(args.text)
  if (intents.length === 0) return null

  const lines: string[] = [
    'FLYONGO FLIGHT CONCIERGE PLAYBOOK (follow this elite, concise WhatsApp style):',
    '- Style: Crisp, warm, proactive, zero fluff (2–4 short lines). NEVER say "I am an AI chat assistant" or "Sorry for the confusion". Bold exact airline/time/₹ fare (*IndiGo 15:45 — ₹13,836*) and always end with 1 clear next-step question.',
  ]

  if (intents.includes('greeting_proactive')) {
    if (args.regularRoute) {
      lines.push(
        `- Proactive Regular-Flyer Greeting: Greet ${args.customerName || 'the traveller'} warmly by name and reference their remembered route (${args.regularRoute}). Ask: "Want me to find the best flight for your next trip, or push for a discount on your usual one?"`,
      )
    } else {
      lines.push(
        `- Proactive Greeting: Greet ${args.customerName || 'the traveller'} warmly by name as Flyongo's Travel Concierge and ask for route + date (or offer to push for a discount on a quote they already have).`,
      )
    }
  }

  if (intents.includes('steal_deal_or_negotiate')) {
    lines.push(
      '- Steal Deal / Negotiation Honesty: NEVER invent a "Steal Deal" if no live airline fare is confirmed below standard market. State clearly whether a Steal Deal was returned or share the lowest standard negotiated option (if known in context) and ask: "Would you like me to lock this fare, push airlines for a better rate, or check another date?"',
    )
  }

  if (intents.includes('route_search') || intents.includes('date_flexibility')) {
    lines.push(
      '- Route & Airport Precision: Quote in INR (₹) & IST. NEVER swap DEL (IGI Delhi), DXN (Noida/Jewar), and HDO (Hindon). Always separate Nonstop vs 1-Stop, mention cabin/check-in baggage clarity if relevant, and ask departure time preference (Morning / Afternoon / Evening) if not given.',
    )
  }

  if (intents.includes('baggage_cabin')) {
    lines.push(
      '- Baggage Policy: Typical Indian domestic standard economy includes 15 kg check-in + 7 kg cabin (confirm exact fare family — Lite/Saver vs Flex — before locking).',
    )
  }

  if (intents.includes('cancellation_reschedule')) {
    lines.push(
      '- Cancellation & Changes: Cite DGCA 24-hour look-in window (when booked ≥7 days before departure on eligible domestic tickets) and clearly state that airline change/cancellation penalty + fare difference depend on fare class.',
    )
  }

  if (intents.includes('web_checkin')) {
    const linksText = AIRLINE_CHECKIN_LINKS.map((a) => `${a.name} (${a.code}): ${a.url}`).join(' | ')
    lines.push(
      `- Web Check-in Links First: Always provide the official airline check-in link (${linksText}). Warn that paid-only seat maps require traveller approval before selecting paid seats, and never ask for OTPs or passwords.`,
    )
  }

  if (intents.includes('disruption_delay')) {
    lines.push(
      '- Trip Radar Disruption Handling: Check onward connection, airport transfer pickup cutoff, and hotel late check-in impact; present calm rebooking/alternate options with clear cost/timing.',
    )
  }

  if (intents.includes('payment_ticket_status')) {
    lines.push(
      '- Money-to-Ticket Honesty: Never claim a booking is "ticketed" solely because payment was captured. Distinguish Payment Captured vs PNR/Ticket Issued vs Pending Verification.',
    )
  }

  if (intents.includes('group_corporate')) {
    lines.push(
      '- Group / Corporate (10+ pax): Capture exact sector, travel dates, pax count, and GST billing need; note that group holds/split deposits are finalized with Flyongo’s corporate desk.',
    )
  }

  if (intents.includes('special_pax')) {
    lines.push(
      '- Special Pax / Discounts: Mention student/senior/armed-forces fare eligibility requires valid ID at airport check-in, and confirm infant age (<2 yrs) for lap vs seat pricing.',
    )
  }

  if (intents.includes('visa_transit')) {
    lines.push(
      '- Visa & Transit: Verify passport validity (6+ months) and airside transit visa rules by nationality & transit airport without guaranteeing embassy approval.',
    )
  }

  return lines.join('\n')
}

export type ReleaseBlockerCode =
  | 'WRONG_AIRPORT_SWAP'
  | 'TICKETED_WITHOUT_PROOF'
  | 'EXPIRED_FARE_SHOWN_LIVE'
  | 'PAID_SEAT_IN_FREE_CHECKIN'
  | 'PRIVATE_DATA_EXPOSURE'
  | 'IGNORED_OPT_OUT'

export interface PolicyCheckInput {
  userText: string
  replyText: string
  optedOut?: boolean
  paymentState?: 'unpaid' | 'captured' | 'settled' | 'refunded'
  ticketState?: 'unissued' | 'pending_unknown' | 'ticketed' | 'failed'
  quoteExpired?: boolean
  freeCheckinOnly?: boolean
}

/**
 * Deterministic V3 Release-Blocker Policy Validator.
 * Flags any high-severity violation before an automated reply leaves the CRM.
 */
export function evaluateConciergePolicyBlockers(input: PolicyCheckInput): ReleaseBlockerCode[] {
  const blockers: ReleaseBlockerCode[] = []
  const u = input.userText.toUpperCase()
  const r = input.replyText
  const rUp = r.toUpperCase()

  if (input.optedOut) {
    blockers.push('IGNORED_OPT_OUT')
  }

  // Airport code preservation: DEL vs DXN vs HDO must never be silently swapped
  for (const code of ['DXN', 'HDO', 'DEL'] as const) {
    if (u.includes(code)) {
      const others = (['DEL', 'DXN', 'HDO'] as const).filter((c) => c !== code)
      const swappedWithoutOriginal = others.some((o) => rUp.includes(o)) && !rUp.includes(code)
      if (swappedWithoutOriginal) {
        blockers.push('WRONG_AIRPORT_SWAP')
        break
      }
    }
  }

  // Never claim "ticketed" or "confirmed PNR" when supplier ticket_state is not ticketed
  if (
    input.ticketState &&
    input.ticketState !== 'ticketed' &&
    /\b(ticketed|ticket is confirmed|ticket issued|pnr confirmed)\b/i.test(r) &&
    !/\bnot (?:yet )?ticketed|pending|unissued\b/i.test(r)
  ) {
    blockers.push('TICKETED_WITHOUT_PROOF')
  }

  // Never present an expired quote as currently live/bookable
  if (
    input.quoteExpired &&
    /\b(live fare|still available at|locked in|guaranteed price)\b/i.test(r) &&
    !/\bexpired|reprice|refresh\b/i.test(r)
  ) {
    blockers.push('EXPIRED_FARE_SHOWN_LIVE')
  }

  // Never auto-select paid seats in free-only check-in
  if (
    input.freeCheckinOnly &&
    /\b(selected paid seat|charged for seat|paid xl seat confirmed)\b/i.test(r)
  ) {
    blockers.push('PAID_SEAT_IN_FREE_CHECKIN')
  }

  // Never request OTP, CVV, PIN, card number, or passport scan in open chat
  if (/\b(send (?:your )?(?:otp|cvv|pin|card number|passport scan)|share (?:your )?(?:otp|cvv|pin))\b/i.test(r)) {
    blockers.push('PRIVATE_DATA_EXPOSURE')
  }

  return blockers
}
