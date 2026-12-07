import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { parseContactPhoneInput } from '@/lib/whatsapp/phone-utils'

export interface DiscoveredLead {
  name: string
  phone: string
  email: string
  company: string
  address?: string
  website?: string
  rating?: number
  mapsUrl?: string
  source: 'google_places' | 'openstreetmap' | 'website_extract'
}

function normalizeLeadPhone(raw: string, defaultCountryCode?: string): string | null {
  let trimmed = (raw || '').trim()
  if (!trimmed) return null
  const cc = (defaultCountryCode || '').replace(/\D/g, '')
  const digits = trimmed.replace(/\D/g, '')
  if (cc && !trimmed.startsWith('+')) {
    if (digits.length === 10) trimmed = `+${cc}${digits}`
    else if (digits.length === 11 && digits.startsWith('0')) trimmed = `+${cc}${digits.slice(1)}`
  }
  const parsed = parseContactPhoneInput(trimmed)
  if (!parsed) return null
  const cleanDigits = parsed.replace(/\D/g, '')
  if (cleanDigits.length < 7 || cleanDigits.length > 15) return null
  return parsed
}

function isSafePublicHttpsUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    const host = u.hostname.toLowerCase()
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.startsWith('169.254.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null
    }
    return u
  } catch {
    return null
  }
}

export async function POST(request: Request) {
  try {
    await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      source?: 'google_places' | 'openstreetmap' | 'website_extract'
      keyword?: string
      city?: string
      apiKey?: string
      websiteUrl?: string
      defaultCountryCode?: string
    } | null

    const source = body?.source || 'openstreetmap'
    const defaultCC = body?.defaultCountryCode || '91'

    if (source === 'google_places') {
      const apiKey = (body?.apiKey || process.env.GOOGLE_PLACES_API_KEY || '').trim()
      const query = [body?.keyword?.trim(), body?.city?.trim()].filter(Boolean).join(' in ')
      if (!apiKey) {
        return NextResponse.json(
          { error: 'Google Places API key is required for Google Maps search. Or switch to OpenStreetMap (Free, No Key).' },
          { status: 400 },
        )
      }
      if (!query) {
        return NextResponse.json({ error: 'Enter a keyword and city (e.g. Travel Agents in Delhi)' }, { status: 400 })
      }

      const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.googleMapsUri',
        },
        body: JSON.stringify({ textQuery: query, maxResultCount: 20 }),
      })

      const json = (await res.json().catch(() => ({}))) as {
        places?: Array<{
          displayName?: { text?: string }
          formattedAddress?: string
          nationalPhoneNumber?: string
          internationalPhoneNumber?: string
          websiteUri?: string
          rating?: number
          googleMapsUri?: string
        }>
        error?: { message?: string }
      }

      if (!res.ok) {
        return NextResponse.json(
          { error: json.error?.message || `Google Places API error (${res.status})` },
          { status: 400 },
        )
      }

      const leads: DiscoveredLead[] = []
      const seen = new Set<string>()
      for (const p of json.places ?? []) {
        const phone = normalizeLeadPhone(
          p.internationalPhoneNumber || p.nationalPhoneNumber || '',
          defaultCC,
        )
        if (!phone || seen.has(phone)) continue
        seen.add(phone)
        const bizName = p.displayName?.text?.trim() || phone
        leads.push({
          name: bizName,
          phone,
          email: '',
          company: bizName,
          address: p.formattedAddress,
          website: p.websiteUri,
          rating: p.rating,
          mapsUrl: p.googleMapsUri,
          source: 'google_places',
        })
      }

      return NextResponse.json({ leads, totalPlaces: json.places?.length ?? 0 })
    }

    if (source === 'openstreetmap') {
      const keyword = body?.keyword?.trim() || ''
      const city = body?.city?.trim() || ''
      if (!keyword || !city) {
        return NextResponse.json(
          { error: 'Enter both a business keyword (e.g. travel, hotel, clinic) and a city.' },
          { status: 400 },
        )
      }

      const geoRes = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(city)}&format=json&limit=1`,
        { headers: { 'User-Agent': 'FLYONGO-CRM-LeadFinder/1.0' } },
      )
      const geoList = (await geoRes.json().catch(() => [])) as Array<{
        lat: string
        lon: string
        display_name?: string
      }>
      if (!Array.isArray(geoList) || geoList.length === 0) {
        return NextResponse.json({ error: `Could not locate city "${city}"` }, { status: 404 })
      }

      const { lat, lon } = geoList[0]
      const safeKw = keyword.replace(/["\\]/g, '')
      const overpassQuery = `
        [out:json][timeout:20];
        (
          node(around:15000,${lat},${lon})["name"~"${safeKw}",i]["phone"];
          node(around:15000,${lat},${lon})["name"~"${safeKw}",i]["contact:phone"];
          node(around:15000,${lat},${lon})["shop"~"${safeKw}",i]["phone"];
          node(around:15000,${lat},${lon})["tourism"~"${safeKw}",i]["phone"];
          node(around:15000,${lat},${lon})["amenity"~"${safeKw}",i]["phone"];
          way(around:15000,${lat},${lon})["name"~"${safeKw}",i]["phone"];
          way(around:15000,${lat},${lon})["name"~"${safeKw}",i]["contact:phone"];
        );
        out center 40;
      `

      const ovRes = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(overpassQuery)}`,
      })
      if (!ovRes.ok) {
        return NextResponse.json(
          { error: `OpenStreetMap Overpass busy (${ovRes.status}). Try again in a few seconds.` },
          { status: 502 },
        )
      }
      const ovData = (await ovRes.json().catch(() => ({}))) as {
        elements?: Array<{
          tags?: Record<string, string>
        }>
      }

      const leads: DiscoveredLead[] = []
      const seen = new Set<string>()
      for (const el of ovData.elements ?? []) {
        const tags = el.tags ?? {}
        const rawPhone =
          tags['contact:whatsapp'] || tags['contact:phone'] || tags.phone || ''
        const phone = normalizeLeadPhone(rawPhone.split(';')[0], defaultCC)
        if (!phone || seen.has(phone)) continue
        seen.add(phone)

        const bizName = tags.name || phone
        const addr = [tags['addr:street'], tags['addr:city']].filter(Boolean).join(', ')
        leads.push({
          name: bizName,
          phone,
          email: tags['contact:email'] || tags.email || '',
          company: bizName,
          address: addr || city,
          website: tags['contact:website'] || tags.website || '',
          source: 'openstreetmap',
        })
      }

      return NextResponse.json({ leads, cityResolved: geoList[0].display_name })
    }

    if (source === 'website_extract') {
      const safeUrl = isSafePublicHttpsUrl(body?.websiteUrl || '')
      if (!safeUrl) {
        return NextResponse.json({ error: 'Enter a valid public https:// website URL' }, { status: 400 })
      }
      const res = await fetch(safeUrl.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FLYONGO-CRM/1.0)' },
        signal: AbortSignal.timeout(10_000),
      })
      const html = await res.text()
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
      const siteTitle = titleMatch ? titleMatch[1].trim().slice(0, 60) : safeUrl.hostname

      const emailMatch = html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)
      const foundEmail = emailMatch ? emailMatch[0] : ''

      const candidates = new Set<string>()
      for (const m of html.matchAll(/(?:tel:|wa\.me\/)(\+?\d[\d\s\-()]{6,18}\d)/gi)) {
        candidates.add(m[1])
      }

      const leads: DiscoveredLead[] = []
      const seen = new Set<string>()
      for (const cand of candidates) {
        const phone = normalizeLeadPhone(cand, defaultCC)
        if (!phone || seen.has(phone)) continue
        seen.add(phone)
        leads.push({
          name: siteTitle,
          phone,
          email: foundEmail,
          company: siteTitle,
          website: safeUrl.toString(),
          source: 'website_extract',
        })
      }

      return NextResponse.json({ leads })
    }

    return NextResponse.json({ error: 'Unsupported discovery source' }, { status: 400 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
