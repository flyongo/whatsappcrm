export type TourismIntent =
  | 'itinerary_planning'
  | 'hotel_stay'
  | 'holiday_package'
  | 'cab_transfer'
  | 'visa_forex_insurance'
  | 'rail_cruise_activity'

export function classifyTourismIntents(text: string): TourismIntent[] {
  const intents: TourismIntent[] = []
  if (/\b(itinerary|plan|days|nights|3d|4d|5d|6d|7d|trip plan|schedule|places to visit|sightseeing|honeymoon|family trip|weekend)\b/i.test(text)) {
    intents.push('itinerary_planning')
  }
  if (/\b(hotel|resort|villa|stay|room|check.?in|check.?out|breakfast|map|cp|ap|ep|luxury stay|boutique)\b/i.test(text)) {
    intents.push('hotel_stay')
  }
  if (/\b(package|tour|holiday|vacation|kashmir|manali|shimla|ladakh|goa|kerala|rajasthan|andaman|bali|dubai|thailand|singapore|maldives|europe|vietnam|sikkim|darjeeling)\b/i.test(text)) {
    intents.push('holiday_package')
  }
  if (/\b(cab|taxi|transfer|pickup|drop|innova|tempo|sedan|car rental|driver|airport pickup)\b/i.test(text)) {
    intents.push('cab_transfer')
  }
  if (/\b(visa|schengen|e.?visa|passport|forex|currency|insurance|travel insurance|tcs|embassy|vfs)\b/i.test(text)) {
    intents.push('visa_forex_insurance')
  }
  if (/\b(train|vande bharat|rajdhani|cruise|cordelia|shikara|houseboat|safari|scuba|paragliding|rafting|permit|rohtang|atal tunnel|pangong)\b/i.test(text)) {
    intents.push('rail_cruise_activity')
  }
  return intents
}

export function buildFullTourismConciergeGuidance(text: string): string | null {
  const intents = classifyTourismIntents(text)
  if (intents.length === 0) return null

  const lines: string[] = [
    "FLYONGO'S TRAVEL CONCIERGE — FULL TOURISM & ITINERARY BRAIN:",
    '- Deliver warm, executive, WhatsApp-scannable answers in INR (₹) with *bold* highlights. Never deflect to external websites or say "I am an AI".',
  ]

  if (intents.includes('itinerary_planning') || intents.includes('holiday_package')) {
    lines.push(
      '- Itinerary & Tour Planning: Give a crisp Day-by-Day breakdown (*Day 1*, *Day 2*...) with realistic drive times (e.g., Delhi→Manali 11–12h / Chandigarh→Shimla 3.5h / Srinagar→Gulmarg 2h), best seasonal window, permit notes if any (Rohtang/Atal Tunnel/Pangong Inner Line), and a practical INR budget range (Budget / Comfort / Luxury). End by asking travel dates, pax count, and departure city to customize a firm quote.',
    )
  }

  if (intents.includes('hotel_stay')) {
    lines.push(
      '- Hotels & Resorts: Clarify room category, occupancy (adults + kids age), meal plan (*EP* room only / *CP* breakfast / *MAP* breakfast+dinner / *AP* all meals), standard check-in/out timings, and free-cancellation cutoff date.',
    )
  }

  if (intents.includes('cab_transfer')) {
    lines.push(
      '- Cabs & Transfers: Recommend the right vehicle for terrain/group size (Sedan 2–3 pax, Innova Crysta 4–6 pax, Tempo Traveller 9–14 pax), note hill-driving/AC-off-in-steep-climb norms where applicable, and tie pickup buffers to flight arrival time.',
    )
  }

  if (intents.includes('visa_forex_insurance')) {
    lines.push(
      '- Visa, Forex & Insurance: Share a crisp checklist (6+ month passport validity, return ticket, hotel voucher, bank/ITR proof as applicable) by destination without guaranteeing embassy approval. NEVER ask for passport scans, OTPs, or card PINs in open WhatsApp chat.',
    )
  }

  if (intents.includes('rail_cruise_activity')) {
    lines.push(
      '- Rail, Cruises & Activities: Highlight advance booking windows, seasonal weather dependencies (e.g., Andaman ferries/scuba, Kashmir Gondola Phase 1/2, Manali snow points), and offer to bundle transfers + tickets seamlessly.',
    )
  }

  return lines.join('\n')
}
