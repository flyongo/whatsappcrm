import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { parseContactPhoneInput } from '@/lib/whatsapp/phone-utils'
import { runLiveWebSearch } from '@/lib/connectors/search-providers'

export interface DiscoveredLead {
  name: string
  phone: string
  email: string
  company: string
  address?: string
  website?: string
  rating?: number
  mapsUrl?: string
  source: 'google_places' | 'openstreetmap' | 'web_search' | 'website_extract'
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
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      source?: 'google_places' | 'openstreetmap' | 'web_search' | 'website_extract' | 'smart_free'
      keyword?: string
      city?: string
      apiKey?: string
      websiteUrl?: string
      defaultCountryCode?: string
    } | null

    const source = body?.source || 'openstreetmap'
    const defaultCC = body?.defaultCountryCode || '91'

    if (source === 'smart_free') {
      const keyword = body?.keyword?.trim() || ''
      const city = body?.city?.trim() || ''
      if (!keyword) {
        return NextResponse.json({ error: 'Enter a business keyword to search' }, { status: 400 })
      }
      const query = `${keyword} ${city} contact number phone whatsapp`.trim()
      const [snippets, geoList] = await Promise.all([
        runLiveWebSearch(supabase, accountId, query).catch(() => ({ results: [], provider: 'none' })),
        city
          ? fetch(
              `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(city)}&format=json&limit=1`,
              { headers: { 'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0' } },
            )
              .then((r) => r.json())
              .catch(() => [])
          : Promise.resolve([]),
      ])

      const leads: DiscoveredLead[] = []
      const seen = new Set<string>()
      const phoneRe = /(\+?\d[\d\s\-()]{7,16}\d)/g

      for (const item of snippets.results ?? []) {
        const combined = `${item.title}\n${item.snippet}`
        for (const m of combined.matchAll(phoneRe)) {
          const phone = normalizeLeadPhone(m[1], defaultCC)
          if (!phone || seen.has(phone)) continue
          seen.add(phone)
          leads.push({
            name: item.title.slice(0, 60) || phone,
            phone,
            email: '',
            company: item.title.slice(0, 60) || '',
            website: item.url,
            source: 'web_search',
          })
        }
      }

      if (Array.isArray(geoList) && geoList.length > 0) {
        const { lat, lon } = geoList[0] as { lat: string; lon: string }
        const firstWord = keyword.split(/\s+/)[0].replace(/["\\]/g, '')
        const safeKw = keyword.replace(/["\\]/g, '').replace(/\s+/g, '.*')
        const kwPattern =
          firstWord.length >= 3 && firstWord.toLowerCase() !== keyword.toLowerCase()
            ? `${safeKw}|${firstWord}`
            : safeKw
        const overpassQuery = `[out:json][timeout:20];(nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["phone"];nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["contact:phone"];nwr(around:35000,${lat},${lon})["amenity"~"${kwPattern}",i]["phone"];);out center 60;`
        const overpassEndpoints = [
          'https://overpass-api.de/api/interpreter',
          'https://overpass.kumi.systems/api/interpreter',
        ]
        let ovRes: Response | null = null
        for (const ep of overpassEndpoints) {
          const attempt = await fetch(ep, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
              'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: AbortSignal.timeout(15_000),
          }).catch(() => null)
          if (attempt?.ok) {
            ovRes = attempt
            break
          }
        }
        if (ovRes?.ok) {
          const ovData = (await ovRes.json().catch(() => ({}))) as {
            elements?: Array<{ tags?: Record<string, string> }>
          }
          for (const el of ovData.elements ?? []) {
            const tags = el.tags ?? {}
            const rawPhone =
              tags['contact:whatsapp'] || tags['contact:mobile'] || tags.mobile || tags['contact:phone'] || tags.phone || ''
            for (const cand of rawPhone.split(/[;,/]/)) {
              const phone = normalizeLeadPhone(cand, defaultCC)
              if (!phone || seen.has(phone)) continue
              seen.add(phone)
              leads.push({
                name: tags.name || phone,
                phone,
                email: tags['contact:email'] || tags.email || '',
                company: tags.name || phone,
                address: city,
                website: tags['contact:website'] || tags.website || '',
                source: 'openstreetmap',
              })
            }
          }
        }
      }

      return NextResponse.json({ leads })
    }

    if (source === 'google_places') {
      const apiKey = (body?.apiKey || process.env.GOOGLE_PLACES_API_KEY || '').trim()
      const query = [body?.keyword?.trim(), body?.city?.trim()].filter(Boolean).join(' in ')
      if (!apiKey) {
        return NextResponse.json(
          { error: 'Google Places API key is required for Google Maps search. Or use OpenStreetMap / Web Search (Free, No Key).' },
          { status: 400 },
        )
      }
      if (!query) {
        return NextResponse.json({ error: 'Enter a keyword and city (e.g. Travel Agents in Delhi)' }, { status: 400 })
      }

      const leads: DiscoveredLead[] = []
      const seen = new Set<string>()
      let pageToken: string | undefined
      let totalPlaces = 0

      // Fetch up to 3 pages (60 places)
      for (let page = 0; page < 3; page++) {
        const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask':
              'nextPageToken,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.googleMapsUri',
          },
          body: JSON.stringify({
            textQuery: query,
            maxResultCount: 20,
            ...(pageToken ? { pageToken } : {}),
          }),
        })

        const json = (await res.json().catch(() => ({}))) as {
          nextPageToken?: string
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
          if (page === 0) {
            // Auto-fallback to Google Places API (Legacy) if the user enabled places-backend.googleapis.com instead of places.googleapis.com
            const legacySearchRes = await fetch(
              `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`,
            )
            const legacySearch = (await legacySearchRes.json().catch(() => ({}))) as {
              status?: string
              error_message?: string
              results?: Array<{
                place_id?: string
                name?: string
                formatted_address?: string
                rating?: number
              }>
            }

            if (legacySearch.status === 'OK' && Array.isArray(legacySearch.results)) {
              const topPlaces = legacySearch.results.slice(0, 20)
              const detailResults = await Promise.all(
                topPlaces.map(async (item) => {
                  if (!item.place_id) return null
                  const dRes = await fetch(
                    `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(item.place_id)}&fields=name,formatted_phone_number,international_phone_number,formatted_address,website,rating,url&key=${encodeURIComponent(apiKey)}`,
                  )
                  const dJson = (await dRes.json().catch(() => ({}))) as {
                    result?: {
                      name?: string
                      formatted_phone_number?: string
                      international_phone_number?: string
                      formatted_address?: string
                      website?: string
                      rating?: number
                      url?: string
                    }
                  }
                  return dJson.result ?? null
                }),
              )

              for (const p of detailResults) {
                if (!p) continue
                const phone = normalizeLeadPhone(
                  p.international_phone_number || p.formatted_phone_number || '',
                  defaultCC,
                )
                if (!phone || seen.has(phone)) continue
                seen.add(phone)
                const bizName = p.name?.trim() || phone
                leads.push({
                  name: bizName,
                  phone,
                  email: '',
                  company: bizName,
                  address: p.formatted_address,
                  website: p.website,
                  rating: p.rating,
                  mapsUrl: p.url,
                  source: 'google_places',
                })
              }
              return NextResponse.json({
                leads,
                totalPlaces: topPlaces.length,
                apiMode: 'places_legacy_fallback',
              })
            }

            const rawErr =
              json.error?.message ||
              legacySearch.error_message ||
              `Google Places API error (${res.status})`
            return NextResponse.json(
              {
                error: /permission denied|not enabled|requests_denied|denied/i.test(rawErr)
                  ? 'Google Cloud blocked this key: Enable "Places API (New)" (places.googleapis.com) + Billing on your Google Cloud project, or use OpenStreetMap (Free).'
                  : rawErr,
              },
              { status: 400 },
            )
          }
          break
        }

        totalPlaces += json.places?.length ?? 0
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

        pageToken = json.nextPageToken
        if (!pageToken) break
      }

      return NextResponse.json({ leads, totalPlaces })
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
        { headers: { 'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0' } },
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
      // Support multi-word Indian keywords like "Travel Agency" -> match "travel" in name/office/shop/tourism
      const firstWord = keyword.split(/\s+/)[0].replace(/["\\]/g, '')
      const safeKw = keyword.replace(/["\\]/g, '').replace(/\s+/g, '.*')
      const kwPattern = firstWord.length >= 3 && firstWord.toLowerCase() !== keyword.toLowerCase()
        ? `${safeKw}|${firstWord}`
        : safeKw

      const overpassQuery = `
        [out:json][timeout:25];
        (
          nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["phone"];
          nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["contact:phone"];
          nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["contact:mobile"];
          nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["mobile"];
          nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["contact:whatsapp"];
          nwr(around:35000,${lat},${lon})["shop"~"${kwPattern}",i]["phone"];
          nwr(around:35000,${lat},${lon})["shop"~"${kwPattern}",i]["contact:phone"];
          nwr(around:35000,${lat},${lon})["office"~"${kwPattern}",i]["phone"];
          nwr(around:35000,${lat},${lon})["office"~"${kwPattern}",i]["contact:phone"];
          nwr(around:35000,${lat},${lon})["tourism"~"${kwPattern}",i]["phone"];
          nwr(around:35000,${lat},${lon})["tourism"~"${kwPattern}",i]["contact:phone"];
          nwr(around:35000,${lat},${lon})["amenity"~"${kwPattern}",i]["phone"];
        );
        out center 80;
      `

      const overpassEndpoints = [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ]
      let ovRes: Response | null = null
      for (const ep of overpassEndpoints) {
        const attempt = await fetch(ep, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
            'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0',
          },
          body: `data=${encodeURIComponent(overpassQuery)}`,
          signal: AbortSignal.timeout(15_000),
        }).catch(() => null)
        if (attempt?.ok) {
          ovRes = attempt
          break
        }
      }
      if (!ovRes || !ovRes.ok) {
        return NextResponse.json(
          { error: 'OpenStreetMap Overpass mirrors are busy. Try again in a few seconds or use AI Web & Directory Search.' },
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
          tags['contact:whatsapp'] ||
          tags['contact:mobile'] ||
          tags.mobile ||
          tags['contact:phone'] ||
          tags.phone ||
          ''
        for (const candidate of rawPhone.split(/[;,/]/)) {
          const phone = normalizeLeadPhone(candidate, defaultCC)
          if (!phone || seen.has(phone)) continue
          seen.add(phone)

          const bizName = tags.name || phone
          const addr = [tags['addr:street'], tags['addr:suburb'], tags['addr:city']]
            .filter(Boolean)
            .join(', ')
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
      }

      return NextResponse.json({ leads, cityResolved: geoList[0].display_name })
    }

    if (source === 'web_search') {
      const keyword = body?.keyword?.trim() || ''
      const city = body?.city?.trim() || ''
      if (!keyword) {
        return NextResponse.json({ error: 'Enter a business keyword to search' }, { status: 400 })
      }
      const query = `${keyword} ${city} contact number phone whatsapp`.trim()
      const { results: connectorSnippets, provider } = await runLiveWebSearch(
        supabase,
        accountId,
        query,
      ).catch(() => ({ results: [], provider: 'none' }))

      // Also query DuckDuckGo HTML search for real local business listings & phone numbers
      const htmlSnippets: Array<{ title: string; snippet: string; url: string }> = []
      try {
        const ddgRes = await fetch(
          `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              Accept: 'text/html',
            },
            signal: AbortSignal.timeout(10_000),
          },
        )
        if (ddgRes.ok) {
          const ddgHtml = await ddgRes.text()
          const resultBlocks = ddgHtml.split(/class="result__body"/i).slice(1, 18)
          for (const block of resultBlocks) {
            const titleM = block.match(/class="result__a"[^>]*>([\s\S]*?)<\/a>/i)
            const snipM = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i)
            const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            htmlSnippets.push({
              title: titleM ? strip(titleM[1]) : '',
              snippet: snipM ? strip(snipM[1]) : strip(block).slice(0, 300),
              url: 'https://duckduckgo.com',
            })
          }
        }
      } catch {
        // ignore if DuckDuckGo HTML is unreachable
      }

      const snippets = [...connectorSnippets, ...htmlSnippets]
      const leads: DiscoveredLead[] = []
      const seen = new Set<string>()
      const phoneRe = /(\+?\d[\d\s\-()]{7,16}\d)/g

      for (const item of snippets) {
        const combined = `${item.title}\n${item.snippet}`
        for (const m of combined.matchAll(phoneRe)) {
          const phone = normalizeLeadPhone(m[1], defaultCC)
          if (!phone || seen.has(phone)) continue
          seen.add(phone)
          leads.push({
            name: item.title.slice(0, 60) || phone,
            phone,
            email: '',
            company: item.title.slice(0, 60) || '',
            website: item.url,
            source: 'web_search',
          })
        }
      }

      return NextResponse.json({ leads, searchedSnippets: snippets.length, provider })
    }

    if (source === 'website_extract') {
      const safeUrl = isSafePublicHttpsUrl(body?.websiteUrl || '')
      if (!safeUrl) {
        return NextResponse.json({ error: 'Enter a valid public https:// website URL' }, { status: 400 })
      }
      if (/google\.[^/]+\/maps/i.test(safeUrl.toString())) {
        // Parse query from https://www.google.com/maps/search/doctor+in+Darbhanga+Bihar/@...
        const match = safeUrl.pathname.match(/\/maps\/search\/([^/@]+)/i)
        const rawQuery = match ? decodeURIComponent(match[1]).replace(/\+/g, ' ').trim() : ''
        if (rawQuery) {
          const { results: ddgResults } = await runLiveWebSearch(
            supabase,
            accountId,
            `${rawQuery} contact number phone whatsapp`,
          ).catch(() => ({ results: [] }))
          const leads: DiscoveredLead[] = []
          const seen = new Set<string>()
          const phoneRe = /(\+?\d[\d\s\-()]{7,16}\d)/g
          for (const item of ddgResults) {
            for (const m of `${item.title}\n${item.snippet}`.matchAll(phoneRe)) {
              const phone = normalizeLeadPhone(m[1], defaultCC)
              if (!phone || seen.has(phone)) continue
              seen.add(phone)
              leads.push({
                name: item.title.slice(0, 60) || phone,
                phone,
                email: '',
                company: item.title.slice(0, 60) || '',
                website: item.url,
                source: 'web_search',
              })
            }
          }
          return NextResponse.json({ leads })
        }
        return NextResponse.json({
          leads: [],
          message: 'Use Smart Free (OSM + Web) or OpenStreetMap with your keyword & city for instant results.',
        })
      }

      const extractFromHtml = (html: string, pageUrl: string) => {
        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
        const siteTitle = titleMatch ? titleMatch[1].trim().slice(0, 60) : safeUrl.hostname
        const emailMatch = html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)
        const foundEmail = emailMatch ? emailMatch[0] : ''
        const candidates = new Set<string>()

        // 1. JSON-LD schema.org structured telephone numbers
        for (const ld of html.matchAll(/"telephone"\s*:\s*"([^"]{7,25})"/gi)) {
          candidates.add(ld[1])
        }
        // 2. Direct tel: / wa.me / whatsapp.com links
        for (const m of html.matchAll(/(?:tel:|wa\.me\/|whatsapp\.com\/send\?phone=)(\+?\d[\d\s\-()]{6,18}\d)/gi)) {
          candidates.add(m[1])
        }
        // 3. Visible international & labeled local numbers
        const visibleText = html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
        for (const m of visibleText.matchAll(/(\+\d{1,3}[\s-]?\d{7,12})/g)) {
          candidates.add(m[1])
        }
        for (const m of visibleText.matchAll(/(?:phone|call|mobile|whatsapp|tel|contact)\s*[:\-]?\s*(\+?\d[\d\s\-()]{7,16}\d)/gi)) {
          candidates.add(m[1])
        }

        const out: DiscoveredLead[] = []
        const seen = new Set<string>()
        for (const cand of candidates) {
          const phone = normalizeLeadPhone(cand, defaultCC)
          if (!phone || seen.has(phone)) continue
          seen.add(phone)
          out.push({
            name: siteTitle,
            phone,
            email: foundEmail,
            company: siteTitle,
            website: pageUrl,
            source: 'website_extract',
          })
        }
        return { out, html }
      }

      const res = await fetch(safeUrl.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WhatsAppCRM-LeadFinder/2.0)' },
        signal: AbortSignal.timeout(10_000),
      })
      const mainHtml = await res.text()
      const { out: leads } = extractFromHtml(mainHtml, safeUrl.toString())

      // Auto-crawl up to 2 /contact or /about links on same origin if homepage had < 2 numbers
      if (leads.length < 2) {
        const contactLinks = new Set<string>()
        for (const hrefMatch of mainHtml.matchAll(/href=["']([^"']*(?:contact|about|reach|support)[^"']*)["']/gi)) {
          try {
            const resolved = new URL(hrefMatch[1], safeUrl)
            if (resolved.origin === safeUrl.origin && resolved.toString() !== safeUrl.toString()) {
              contactLinks.add(resolved.toString())
              if (contactLinks.size >= 2) break
            }
          } catch {
            // ignore invalid href
          }
        }
        const extraPages = await Promise.all(
          Array.from(contactLinks).map(async (link) => {
            try {
              const r = await fetch(link, {
                headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WhatsAppCRM-LeadFinder/2.0)' },
                signal: AbortSignal.timeout(6_000),
              })
              if (!r.ok) return []
              return extractFromHtml(await r.text(), link).out
            } catch {
              return []
            }
          }),
        )
        const seenPhones = new Set(leads.map((l) => l.phone))
        for (const list of extraPages) {
          for (const item of list) {
            if (!seenPhones.has(item.phone)) {
              seenPhones.add(item.phone)
              leads.push(item)
            }
          }
        }
      }

      return NextResponse.json({ leads })
    }

    return NextResponse.json({ error: 'Unsupported discovery source' }, { status: 400 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
