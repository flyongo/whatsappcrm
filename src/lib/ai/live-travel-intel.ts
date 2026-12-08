import type { SupabaseClient } from '@supabase/supabase-js'
import type { ChatMessage } from './types'
import { searchDuckDuckGo } from '@/lib/connectors/search-providers'
import { buildFlightConciergeGuidance, extractRouteFromText } from './flight-concierge-playbook'
import { buildFullTourismConciergeGuidance } from './travel-concierge-brain'

const WMO_WEATHER_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain / ice shower',
  67: 'Heavy freezing rain / ice shower',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  77: 'Snow grains / sleet',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
}

const KNOWN_DESTINATION_STOPWORDS = new Set([
  'today',
  'tomorrow',
  'tonight',
  'weather',
  'rain',
  'snow',
  'ice',
  'shower',
  'temperature',
  'forecast',
  'happened',
  'happening',
  'there',
  'here',
  'manali?',
  'flight',
  'hotel',
  'trip',
  'india',
  'hello',
  'hi',
  'please',
  'tell',
])

function extractCandidatePlace(text: string): string | null {
  // Look for patterns like "in Manali", "at Shimla", "for Leh", "Manali weather", etc.
  const prepositional = text.match(
    /\b(?:in|at|for|to|near|around)\s+([A-Z]?[a-zA-Z]{3,24}(?:\s+[A-Z]?[a-zA-Z]{3,20})?)/i,
  )
  if (prepositional?.[1]) {
    const candidate = prepositional[1]
      .replace(
        /\b(the|ice|rain|snow|snowfall|weather|forecast|shower|today|tomorrow|now|happened|news|report|update|video|viral|correct|false|true)\b/gi,
        '',
      )
      .trim()
    if (candidate.length >= 3 && !KNOWN_DESTINATION_STOPWORDS.has(candidate.toLowerCase())) {
      return candidate
    }
  }

  // Fallback: check capitalized words or common Indian/global travel hubs
  const hubMatch = text.match(
    /\b(manali|shimla|leh|ladakh|kashmir|gulmarg|pahalgam|srinagar|goa|jaipur|udaipur|delhi|mumbai|bangalore|bengaluru|dubai|bangkok|bali|singapore|maldives|rishikesh|mussoorie|nainital|darjeeling|gangtok|spiti|kasol|dharamshala|mcleodganj|ooty|munnar|coorg|andaman|phuket|phukhet|paris|london|tokyo)\b/i,
  )
  return hubMatch?.[1] ?? null
}

async function fetchLiveWeatherContext(place: string): Promise<string | null> {
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(3500) },
    )
    if (!geoRes.ok) return null
    const geo = (await geoRes.json()) as {
      results?: Array<{
        name: string
        admin1?: string
        country?: string
        latitude: number
        longitude: number
      }>
    }
    const loc = geo.results?.[0]
    if (!loc) return null

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,apparent_temperature,precipitation,rain,snowfall,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum&timezone=Asia%2FKolkata&forecast_days=2`,
      { signal: AbortSignal.timeout(3500) },
    )
    if (!wxRes.ok) return null
    const wx = (await wxRes.json()) as {
      current?: {
        time?: string
        temperature_2m?: number
        apparent_temperature?: number
        precipitation?: number
        rain?: number
        snowfall?: number
        weather_code?: number
        wind_speed_10m?: number
      }
      daily?: {
        temperature_2m_max?: number[]
        temperature_2m_min?: number[]
        precipitation_sum?: number[]
        snowfall_sum?: number[]
      }
    }

    const cur = wx.current
    if (!cur) return null
    const label = WMO_WEATHER_LABELS[cur.weather_code ?? -1] ?? 'Mixed conditions'
    const locLabel = [loc.name, loc.admin1, loc.country].filter(Boolean).join(', ')
    const todayMax = wx.daily?.temperature_2m_max?.[0]
    const todayMin = wx.daily?.temperature_2m_min?.[0]
    const todayRain = wx.daily?.precipitation_sum?.[0]
    const todaySnow = wx.daily?.snowfall_sum?.[0]

    return [
      `LIVE WEATHER VERIFIED NOW (${locLabel}, IST ${cur.time ?? 'current'}):`,
      `- Current condition: ${label}, Temperature ${cur.temperature_2m ?? '?'}°C (feels like ${cur.apparent_temperature ?? '?'}°C), Wind ${cur.wind_speed_10m ?? '?'} km/h.`,
      `- Current precipitation: rain ${cur.rain ?? 0} mm, snowfall ${cur.snowfall ?? 0} cm, total precip ${cur.precipitation ?? 0} mm.`,
      `- Today's range: Min ${todayMin ?? '?'}°C / Max ${todayMax ?? '?'}°C, Total rain/precip ${todayRain ?? 0} mm, Snowfall ${todaySnow ?? 0} cm.`,
      `- Instruction: Answer the traveller directly with these live numbers and practical travel/packing/road advice. NEVER tell them to "check a weather forecast".`,
    ].join('\n')
  } catch {
    return null
  }
}

export function extractNameFromMessages(messages: ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role !== 'user') continue
    const explicit = m.content.match(
      /\b(?:my name is|i am|i'm|this is|call me|mera naam|naam)\s+([A-Z]?[a-zA-Z]{1,20}(?:\s+[A-Z]?[a-zA-Z]{1,20})?)/i,
    )
    if (explicit?.[1]) {
      const clean = explicit[1].replace(/\b(hai|hu|hoon|here|calling|speaking)\b/gi, '').trim()
      if (clean.length >= 2 && clean.length <= 40) return clean
    }

    // Handle direct short reply (e.g., "Rohit") right after assistant asked for their name
    const prevAssistant = i > 0 ? messages[i - 1] : null
    if (
      prevAssistant?.role === 'assistant' &&
      /\b(what should i call you|your name|may i know your name|naam)\b/i.test(prevAssistant.content)
    ) {
      const trimmed = m.content.trim()
      if (/^[A-Za-z]{2,20}(?:\s+[A-Za-z]{2,20})?$/.test(trimmed)) {
        return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
      }
    }
  }
  return null
}

/**
 * Gathers live customer memory (CRM profile, recent bookings, self-introduced name)
 * AND live destination weather / web travel alerts when relevant so Flyongo's
 * Travel Concierge never forgets a customer's name or deflects live travel questions.
 */
export async function gatherConciergeIntelligence(args: {
  db: SupabaseClient
  accountId: string
  contactId?: string | null
  messages: ChatMessage[]
}): Promise<string[]> {
  const { db, accountId, contactId, messages } = args
  const contextBlocks: string[] = []
  const lastMsg = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''

  // 1. Customer Memory & Active Bookings
  if (contactId) {
    try {
      const [{ data: contact }, { data: bookings }] = await Promise.all([
        db
          .from('contacts')
          .select('id, name, phone, email, tags, qualification_data, lead_score')
          .eq('id', contactId)
          .eq('account_id', accountId)
          .maybeSingle(),
        db
          .from('travel_bookings')
          .select('id, booking_ref, destination, travel_date, status, payment_status, total_amount')
          .eq('account_id', accountId)
          .eq('contact_id', contactId)
          .order('created_at', { ascending: false })
          .limit(3),
      ])

      const chatMentionedName = extractNameFromMessages(messages)
      const storedName = contact?.name?.trim() || ''
      const isGenericPhoneName = !storedName || /^\+?\d[\d\s-]+$/.test(storedName)

      if (chatMentionedName && isGenericPhoneName) {
        await db
          .from('contacts')
          .update({ name: chatMentionedName })
          .eq('id', contactId)
          .eq('account_id', accountId)
      }

      const qual = (contact?.qualification_data ?? {}) as Record<string, unknown>
      const resolvedName =
        (typeof qual.preferred_name === 'string' && qual.preferred_name.trim()) ||
        (!isGenericPhoneName ? storedName : null) ||
        chatMentionedName
      const bookingRoute =
        Array.isArray(bookings) && bookings[0]?.destination
          ? String(bookings[0].destination)
          : null
      const chatRoute = [...messages]
        .reverse()
        .filter((m) => m.role === 'user')
        .map((m) => extractRouteFromText(m.content))
        .find((r): r is string => Boolean(r))
      const rawRegularRoute =
        typeof qual.regular_route === 'string' && qual.regular_route ? qual.regular_route : null
      const cleanStoredRoute =
        rawRegularRoute && rawRegularRoute !== 'free -> share' ? rawRegularRoute : null
      const regularRoute = chatRoute || cleanStoredRoute || bookingRoute

      if (
        (chatRoute && qual.regular_route !== chatRoute) ||
        (chatMentionedName && qual.preferred_name !== chatMentionedName)
      ) {
        await db
          .from('contacts')
          .update({
            qualification_data: {
              ...qual,
              ...(chatMentionedName ? { preferred_name: chatMentionedName } : {}),
              ...(chatRoute ? { regular_route: chatRoute } : {}),
            },
          })
          .eq('id', contactId)
          .eq('account_id', accountId)
      }

      const memLines: string[] = [
        'PERMANENT VERIFIED CUSTOMER MEMORY (persisted in CRM across ALL past & future chats):',
      ]
      if (resolvedName) memLines.push(`- Customer Name / Preferred Name: ${resolvedName}`)
      if (regularRoute) memLines.push(`- Remembered / Regular Route: ${regularRoute}`)
      if (contact?.phone) memLines.push(`- Phone: ${contact.phone}`)
      if (contact?.email) memLines.push(`- Email: ${contact.email}`)
      if (Array.isArray(contact?.tags) && contact.tags.length > 0) {
        memLines.push(`- Tags: ${contact.tags.join(', ')}`)
      }
      if (Object.keys(qual).length > 0) {
        memLines.push(`- Saved Trip Preferences: ${JSON.stringify(qual)}`)
      }
      if (Array.isArray(bookings) && bookings.length > 0) {
        memLines.push(
          `- Recent Bookings: ${bookings
            .map(
              (b) =>
                `${b.booking_ref || b.id} (${b.destination || 'Trip'}, date: ${b.travel_date || 'TBD'}, booking: ${b.status}, payment: ${b.payment_status ?? 'unknown'})`,
            )
            .join('; ')}`,
        )
      }
      if (memLines.length > 1) {
        contextBlocks.push(memLines.join('\n'))
      }

      const flightPlaybook = buildFlightConciergeGuidance({
        text: lastMsg,
        customerName: resolvedName,
        regularRoute,
      })
      if (flightPlaybook) contextBlocks.push(flightPlaybook)
      const tourismBrain = buildFullTourismConciergeGuidance(lastMsg)
      if (tourismBrain) contextBlocks.push(tourismBrain)
    } catch {
      // Non-fatal if contact lookup fails
    }
  } else {
    const chatName = extractNameFromMessages(messages)
    const chatRoute = [...messages]
      .reverse()
      .filter((m) => m.role === 'user')
      .map((m) => extractRouteFromText(m.content))
      .find((r): r is string => Boolean(r))
    if (chatName || chatRoute) {
      contextBlocks.push(
        [
          'VERIFIED CUSTOMER MEMORY:',
          chatName ? `- Customer Name: ${chatName}` : null,
          chatRoute ? `- Remembered Route: ${chatRoute}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      )
    }
    const flightPlaybook = buildFlightConciergeGuidance({
      text: lastMsg,
      customerName: chatName,
      regularRoute: chatRoute,
    })
    if (flightPlaybook) contextBlocks.push(flightPlaybook)
    const tourismBrain = buildFullTourismConciergeGuidance(lastMsg)
    if (tourismBrain) contextBlocks.push(tourismBrain)
  }

  // 2. Live Weather / Snow / Rain / Travel Condition Intelligence
  const needsWeatherOrConditions =
    /\b(weather|rain|snow|snowfall|ice|shower|hail|storm|temperature|temp|cold|hot|climate|road|landslide|blocked|mausam|barish|barf|baraf)\b/i.test(
      lastMsg,
    )
  const place = extractCandidatePlace(lastMsg)
  if (needsWeatherOrConditions && place) {
    const [wxInfo, ddgSnippets] = await Promise.all([
      fetchLiveWeatherContext(place),
      Promise.race([
        searchDuckDuckGo(`${place} weather news today travel road condition`).catch(() => []),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 2_000)),
      ]),
    ])
    if (wxInfo) contextBlocks.push(wxInfo)
    if (ddgSnippets.length > 0) {
      contextBlocks.push(
        `LIVE WEB TRAVEL SNIPPETS (${place}):\n${ddgSnippets
          .slice(0, 3)
          .map((s) => `- ${s.title}: ${s.snippet}`)
          .join('\n')}`,
      )
    }
  }

  return contextBlocks
}
