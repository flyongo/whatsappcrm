import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  crawlUrlForLeads,
  discoverFromOpenStreetMap,
  discoverFromWebAndDirectories,
  discoverLinkedInAndB2B,
  isDirectoryDomainUrl,
  isSafePublicHttpsUrl,
  normalizeLeadPhone,
  type DiscoveredLead,
} from '@/lib/contacts/lead-discovery-engine'

export type { DiscoveredLead }

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      source?: 'google_places' | 'openstreetmap' | 'web_search' | 'website_extract' | 'smart_free' | 'linkedin_b2b'
      keyword?: string
      city?: string
      apiKey?: string
      websiteUrl?: string
      defaultCountryCode?: string
    } | null

    const source = body?.source || 'smart_free'
    const defaultCC = body?.defaultCountryCode || '91'

    if (source === 'linkedin_b2b') {
      const keyword = body?.keyword?.trim() || ''
      const city = body?.city?.trim() || ''
      if (!keyword) {
        return NextResponse.json({ error: 'Enter a business keyword, industry, or role to search' }, { status: 400 })
      }
      const res = await discoverLinkedInAndB2B({ keyword, city, defaultCC })
      return NextResponse.json({
        leads: res.leads,
        companySuggestions: res.companySuggestions,
        provider: 'linkedin_b2b_zero_key',
      })
    }

    if (source === 'smart_free') {
      const keyword = body?.keyword?.trim() || ''
      const city = body?.city?.trim() || ''
      if (!keyword) {
        return NextResponse.json({ error: 'Enter a business keyword to search' }, { status: 400 })
      }

      const providerErrors: Record<string, string> = {}
      const [webRes, osmRes, b2bRes] = await Promise.all([
        discoverFromWebAndDirectories({
          supabase,
          accountId,
          keyword,
          city,
          defaultCC,
        }).catch((err: unknown) => {
          providerErrors.web = err instanceof Error ? err.message : 'Web search failed'
          return { leads: [] as DiscoveredLead[], searchedSnippets: 0, provider: 'none' }
        }),
        city
          ? discoverFromOpenStreetMap({ keyword, city, defaultCC }).catch((err: unknown) => {
              providerErrors.osm = err instanceof Error ? err.message : 'OpenStreetMap failed'
              return { leads: [] as DiscoveredLead[] }
            })
          : Promise.resolve({ leads: [] as DiscoveredLead[] }),
        discoverLinkedInAndB2B({ keyword, city, defaultCC }).catch((err: unknown) => {
          providerErrors.b2b = err instanceof Error ? err.message : 'B2B search failed'
          return { leads: [] as DiscoveredLead[], companySuggestions: 0 }
        }),
      ])

      const merged = new Map<string, DiscoveredLead>()
      for (const item of [...osmRes.leads, ...b2bRes.leads, ...webRes.leads]) {
        const key =
          item.phone ||
          item.linkedinUrl?.toLowerCase() ||
          item.website?.toLowerCase() ||
          `${item.name.toLowerCase()}|${city.toLowerCase()}`
        const existing = merged.get(key)
        if (!existing) {
          merged.set(key, { ...item })
        } else {
          // Merge complementary fields so richer secondary hits are not discarded.
          merged.set(key, {
            ...existing,
            email: existing.email || item.email,
            website: existing.website || item.website,
            linkedinUrl: existing.linkedinUrl || item.linkedinUrl,
            address: existing.address || item.address,
            rating: existing.rating ?? item.rating,
            mapsUrl: existing.mapsUrl || item.mapsUrl,
          })
        }
      }
      const leads = Array.from(merged.values())

      return NextResponse.json({
        leads,
        searchedSnippets: webRes.searchedSnippets,
        provider: webRes.provider,
        providers: {
          osm: { count: osmRes.leads.length, skipped: !city, error: providerErrors.osm },
          web: { count: webRes.leads.length, error: providerErrors.web },
          b2b: { count: b2bRes.leads.length, error: providerErrors.b2b },
        },
      })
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
          signal: AbortSignal.timeout(10000),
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
              { signal: AbortSignal.timeout(10000) },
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

      const { leads, cityResolved } = await discoverFromOpenStreetMap({
        keyword,
        city,
        defaultCC,
      })

      return NextResponse.json({ leads, cityResolved })
    }

    if (source === 'web_search') {
      const keyword = body?.keyword?.trim() || ''
      const city = body?.city?.trim() || ''
      if (!keyword) {
        return NextResponse.json({ error: 'Enter a business keyword to search' }, { status: 400 })
      }
      const res = await discoverFromWebAndDirectories({
        supabase,
        accountId,
        keyword,
        city,
        defaultCC,
      })
      return NextResponse.json(res)
    }

    if (source === 'website_extract') {
      const safeUrl = isSafePublicHttpsUrl(body?.websiteUrl || '')
      if (!safeUrl) {
        return NextResponse.json({ error: 'Enter a valid public https:// website URL' }, { status: 400 })
      }

      // Google Maps URL: parse query & run full Smart Free (OSM + Web Deep-Crawl)
      if (/google\.[^/]+\/maps/i.test(safeUrl.toString())) {
        const match = safeUrl.pathname.match(/\/maps\/search\/([^/@]+)/i)
        const rawQuery = match ? decodeURIComponent(match[1]).replace(/\+/g, ' ').trim() : ''
        if (rawQuery) {
          const [keywordPart, ...cityParts] = rawQuery.split(/\s+in\s+/i)
          const kw = (keywordPart || rawQuery).trim()
          const ct = cityParts.join(' ').trim()
          const [webRes, osmRes] = await Promise.all([
            discoverFromWebAndDirectories({
              supabase,
              accountId,
              keyword: kw,
              city: ct,
              defaultCC,
            }).catch(() => ({ leads: [] as DiscoveredLead[] })),
            ct
              ? discoverFromOpenStreetMap({ keyword: kw, city: ct, defaultCC }).catch(() => ({
                  leads: [] as DiscoveredLead[],
                }))
              : Promise.resolve({ leads: [] as DiscoveredLead[] }),
          ])
          const seen = new Set<string>()
          const leads: DiscoveredLead[] = []
          for (const l of [...osmRes.leads, ...webRes.leads]) {
            if (seen.has(l.phone)) continue
            seen.add(l.phone)
            leads.push(l)
          }
          return NextResponse.json({ leads })
        }
        return NextResponse.json({
          leads: [],
          message: 'Use Smart Free (OSM + Web) with your keyword & city for instant results.',
        })
      }

      const directLeads = await crawlUrlForLeads(safeUrl.toString(), defaultCC)
      if (directLeads.length > 0) {
        return NextResponse.json({ leads: directLeads })
      }

      // Directory URLs (Justdial / Sulekha / IndiaMART) block cloud IPs via WAF/Cloudflare:
      // automatically resolve the query from the URL path via Web Deep-Crawl
      if (isDirectoryDomainUrl(safeUrl.toString())) {
        const slugQuery = safeUrl.pathname
          .split('/')
          .filter((seg) => seg && !/^(nct|ct|p|pid|jdmart|search)$/i.test(seg))
          .slice(0, 2)
          .join(' ')
          .replace(/[-_]+/g, ' ')
          .trim()
        if (slugQuery) {
          const fallback = await discoverFromWebAndDirectories({
            supabase,
            accountId,
            keyword: slugQuery,
            city: '',
            defaultCC,
          })
          return NextResponse.json({ leads: fallback.leads })
        }
      }

      return NextResponse.json({ leads: [] })
    }

    return NextResponse.json({ error: 'Unsupported discovery source' }, { status: 400 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
