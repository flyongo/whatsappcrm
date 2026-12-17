import type { SupabaseClient } from '@supabase/supabase-js'
import { parseContactPhoneInput } from '@/lib/whatsapp/phone-utils'
import { runLiveWebSearch } from '@/lib/connectors/search-providers'

export interface DiscoveredLead {
  name: string
  phone: string
  email: string
  company: string
  address?: string
  website?: string
  linkedinUrl?: string
  title?: string
  rating?: number
  mapsUrl?: string
  source: 'google_places' | 'openstreetmap' | 'web_search' | 'website_extract' | 'linkedin_b2b'
}

const BLOCKED_OR_GENERIC_HOSTS =
  /(?:google\.|facebook\.com|instagram\.com|youtube\.com|youtu\.be|twitter\.com|x\.com|linkedin\.com|wikipedia\.org|pinterest\.|makemytrip\.com|goibibo\.com|booking\.com|expedia\.|agoda\.com|tripadvisor\.|cleartrip\.com|easemytrip\.com)/i

const DIRECTORY_DOMAINS = /(?:justdial\.com|sulekha\.com|indiamart\.com|tradeindia\.com)/i

const CATEGORY_SYNONYMS: Array<[RegExp, string]> = [
  [/travel|tour|holiday|trip|yatra/i, 'travel_agency|travel_agent|travel|tour|holiday|holidays|vacations'],
  [/hotel|resort|stay|lodge|inn/i, 'hotel|resort|guest_house|hostel|motel|inn'],
  [/visa|immigration|passport/i, 'visa|immigration|passport|travel_agency|consult'],
  [/clinic|hospital|doctor|dental|med/i, 'clinic|hospital|doctors|dentist|pharmacy|health'],
  [/real\s*estate|property|realty|builder/i, 'estate_agent|real_estate|property|realty|builders'],
  [/restaurant|cafe|food|dhaba/i, 'restaurant|cafe|fast_food|bakery'],
]

const PHONE_REGEX = /(\+?\d[\d\s\-()]{7,16}\d)/g

export function normalizeLeadPhone(raw: string, defaultCountryCode?: string): string | null {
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
  if (/^(\d)\1{6,}$/.test(cleanDigits) || cleanDigits.endsWith('123456789')) return null
  return parsed
}

export function isSafePublicHttpsUrl(raw: string): URL | null {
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

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractLeadsFromHtml(
  html: string,
  pageUrl: string,
  defaultCC: string,
  fallbackTitle?: string,
  source: DiscoveredLead['source'] = 'website_extract',
): DiscoveredLead[] {
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)
  let hostname = pageUrl
  try {
    hostname = new URL(pageUrl).hostname.replace(/^www\./, '')
  } catch {
    // keep pageUrl
  }
  const siteTitle = (
    (titleMatch ? decodeXmlEntities(titleMatch[1]) : '') ||
    fallbackTitle ||
    hostname
  ).slice(0, 70)

  const emailMatch = html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)
  const foundEmail =
    emailMatch && !/example\.com|sentry\.|wixpress\.|schema\.org/i.test(emailMatch[0])
      ? emailMatch[0]
      : ''

  const candidates = new Set<string>()
  for (const ld of html.matchAll(/"telephone"\s*:\s*"([^"]{7,25})"/gi)) {
    candidates.add(ld[1])
  }
  for (const m of html.matchAll(
    /(?:tel:|wa\.me\/|api\.whatsapp\.com\/send\?phone=|whatsapp\.com\/send\?phone=)(\+?\d[\d\s\-()]{6,18}\d)/gi,
  )) {
    candidates.add(m[1])
  }

  const visibleText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  for (const m of visibleText.matchAll(/(\+\d{1,3}[\s-]?\d[\d\s\-()]{6,13}\d)/g)) {
    candidates.add(m[1])
  }
  for (const m of visibleText.matchAll(
    /(?:phone|call|mobile|whatsapp|tel|contact|helpline)\s*[:\-]?\s*(\+?\d[\d\s\-()]{7,16}\d)/gi,
  )) {
    candidates.add(m[1])
  }
  if (defaultCC === '91') {
    for (const m of visibleText.matchAll(/\b([6-9]\d{4}[\s-]?\d{5}|1800[\s-]?\d{3}[\s-]?\d{4})\b/g)) {
      candidates.add(m[1])
    }
  }

  const out: DiscoveredLead[] = []
  const seen = new Set<string>()
  const linkedinMatch = html.match(/https?:\/\/(?:www\.)?linkedin\.com\/(?:company|in)\/[A-Za-z0-9\-_%]+/i)
  const linkedinUrl = linkedinMatch ? linkedinMatch[0] : undefined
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
      linkedinUrl,
      source,
    })
  }
  return out
}

export async function crawlUrlForLeads(
  rawUrl: string,
  defaultCC: string,
  fallbackTitle?: string,
  source: DiscoveredLead['source'] = 'website_extract',
): Promise<DiscoveredLead[]> {
  const safeUrl = isSafePublicHttpsUrl(rawUrl)
  if (!safeUrl) return []

  const fetchHtml = async (target: string, timeoutMs: number): Promise<string> => {
    try {
      const res = await fetch(target, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!res.ok) return ''
      return await res.text()
    } catch {
      return ''
    }
  }

  const mainHtml = await fetchHtml(safeUrl.toString(), 5500)
  if (!mainHtml) return []

  const leads = extractLeadsFromHtml(
    mainHtml,
    safeUrl.toString(),
    defaultCC,
    fallbackTitle,
    source,
  )

  if (leads.length < 2) {
    const contactLinks = new Set<string>()
    for (const hrefMatch of mainHtml.matchAll(
      /href=["']([^"']*(?:contact|about|reach|support)[^"']*)["']/gi,
    )) {
      try {
        const resolved = new URL(hrefMatch[1], safeUrl)
        if (
          resolved.origin === safeUrl.origin &&
          resolved.toString() !== safeUrl.toString() &&
          !/\.(pdf|jpg|jpeg|png|svg|css|js)$/i.test(resolved.pathname)
        ) {
          contactLinks.add(resolved.toString())
          if (contactLinks.size >= 2) break
        }
      } catch {
        // ignore invalid href
      }
    }

    if (contactLinks.size > 0) {
      const extraPages = await Promise.all(
        Array.from(contactLinks).map(async (link) => {
          const html = await fetchHtml(link, 4000)
          return html
            ? extractLeadsFromHtml(html, link, defaultCC, fallbackTitle, source)
            : []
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
  }

  return leads.slice(0, 4)
}

export async function searchBingRss(
  query: string,
): Promise<Array<{ title: string; url: string; snippet: string }>> {
  try {
    const res = await fetch(
      `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=15`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'application/rss+xml, application/xml, text/xml',
        },
        signal: AbortSignal.timeout(6500),
      },
    )
    if (!res.ok) return []
    const xml = await res.text()
    const out: Array<{ title: string; url: string; snippet: string }> = []
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const block = m[1]
      const title = decodeXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '')
      const url = (block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '').trim()
      const snippet = decodeXmlEntities(
        block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '',
      )
      if (url) out.push({ title, url, snippet })
    }
    return out
  } catch {
    return []
  }
}

export async function discoverFromWebAndDirectories(params: {
  supabase: SupabaseClient
  accountId: string
  keyword: string
  city: string
  defaultCC: string
}): Promise<{ leads: DiscoveredLead[]; searchedSnippets: number; provider: string }> {
  const { supabase, accountId, keyword, city, defaultCC } = params
  const base = `${keyword} ${city}`.trim()

  const [connectorRes, bingA, bingB, bingC] = await Promise.all([
    runLiveWebSearch(supabase, accountId, `${base} contact number phone whatsapp`).catch(() => ({
      results: [],
      provider: 'none',
    })),
    searchBingRss(`${base} contact number phone`),
    searchBingRss(`${base} whatsapp number contact us`),
    searchBingRss(`best ${base} agency phone email`),
  ])

  const allSnippets = [...(connectorRes.results ?? []), ...bingA, ...bingB, ...bingC]
  const leads: DiscoveredLead[] = []
  const seenPhones = new Set<string>()

  // 1. Extract any phone numbers directly present in search snippets
  for (const item of allSnippets) {
    const combined = `${item.title}\n${item.snippet}`
    for (const m of combined.matchAll(PHONE_REGEX)) {
      const phone = normalizeLeadPhone(m[1], defaultCC)
      if (!phone || seenPhones.has(phone)) continue
      seenPhones.add(phone)
      leads.push({
        name: item.title.slice(0, 70) || phone,
        phone,
        email: '',
        company: item.title.slice(0, 70) || '',
        website: item.url,
        source: 'web_search',
      })
    }
  }

  // 2. Deep-crawl up to 14 unique business websites returned by search in parallel
  const urlCandidates = new Map<string, { url: string; title: string }>()
  for (const item of allSnippets) {
    if (!item.url || BLOCKED_OR_GENERIC_HOSTS.test(item.url)) continue
    if (!urlCandidates.has(item.url)) {
      urlCandidates.set(item.url, { url: item.url, title: item.title })
    }
    if (urlCandidates.size >= 14) break
  }

  const crawledLists = await Promise.all(
    Array.from(urlCandidates.values()).map((c) =>
      crawlUrlForLeads(c.url, defaultCC, c.title, 'web_search'),
    ),
  )

  for (const list of crawledLists) {
    for (const lead of list) {
      if (seenPhones.has(lead.phone)) continue
      seenPhones.add(lead.phone)
      leads.push(lead)
    }
  }

  return {
    leads,
    searchedSnippets: allSnippets.length,
    provider: connectorRes.provider !== 'none' ? connectorRes.provider : 'bing_deep_crawl',
  }
}

function buildOsmPattern(keyword: string): string {
  for (const [re, syn] of CATEGORY_SYNONYMS) {
    if (re.test(keyword)) return syn
  }
  const clean = keyword.replace(/["\\]/g, '').trim()
  const underscore = clean.replace(/\s+/g, '_')
  const wildcard = clean.replace(/\s+/g, '.*')
  const firstWord = clean.split(/\s+/)[0]
  const parts = new Set([wildcard, underscore])
  if (firstWord.length >= 3) parts.add(firstWord)
  return Array.from(parts).join('|')
}

export async function discoverFromOpenStreetMap(params: {
  keyword: string
  city: string
  defaultCC: string
}): Promise<{ leads: DiscoveredLead[]; cityResolved?: string }> {
  const { keyword, city, defaultCC } = params
  const geoRes = await fetch(
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(city)}&format=json&limit=1`,
    {
      headers: { 'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0' },
      signal: AbortSignal.timeout(7000),
    },
  ).catch(() => null)

  if (!geoRes?.ok) return { leads: [] }
  const geoList = (await geoRes.json().catch(() => [])) as Array<{
    lat: string
    lon: string
    display_name?: string
  }>
  if (!Array.isArray(geoList) || geoList.length === 0) return { leads: [] }

  const { lat, lon, display_name: cityResolved } = geoList[0]
  const kwPattern = buildOsmPattern(keyword)

  const overpassQuery = `
    [out:json][timeout:18];
    (
      nwr(around:35000,${lat},${lon})["shop"~"${kwPattern}",i];
      nwr(around:35000,${lat},${lon})["office"~"${kwPattern}",i];
      nwr(around:35000,${lat},${lon})["tourism"~"${kwPattern}",i];
      nwr(around:35000,${lat},${lon})["amenity"~"${kwPattern}",i];
      nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["phone"];
      nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["contact:phone"];
      nwr(around:35000,${lat},${lon})["name"~"${kwPattern}",i]["website"];
    );
    out center 60;
  `

  const overpassEndpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  ]

  const fetchOverpass = async (): Promise<Array<{ tags?: Record<string, string> }>> => {
    const attempts = overpassEndpoints.map(async (ep) => {
      const r = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: AbortSignal.timeout(5500),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const text = await r.text()
      if (!text.trim().startsWith('{')) throw new Error('Non-JSON Overpass response')
      const data = JSON.parse(text) as { elements?: Array<{ tags?: Record<string, string> }> }
      return data.elements ?? []
    })
    return Promise.any(attempts).catch(() => [])
  }

  const fetchPhotonElements = async (): Promise<Array<{ tags?: Record<string, string> }>> => {
    try {
      const firstWord = keyword.trim().split(/\s+/)[0] || keyword.trim()
      const queries = Array.from(
        new Set([`${keyword} ${city}`.trim(), `${firstWord} ${city}`.trim()]),
      )
      const photonResponses = await Promise.all(
        queries.map((q) =>
          fetch(
            `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${lat}&lon=${lon}&limit=20`,
            { signal: AbortSignal.timeout(5500) },
          )
            .then((r) => (r.ok ? r.json() : { features: [] }))
            .catch(() => ({ features: [] })),
        ),
      )

      const seenOsm = new Set<string>()
      const items: Array<{ osm_type: string; osm_id: number; name?: string }> = []
      for (const phData of photonResponses as Array<{
        features?: Array<{
          properties?: { osm_type?: string; osm_id?: number; name?: string }
        }>
      }>) {
        for (const f of phData.features ?? []) {
          const p = f.properties
          if (!p?.osm_type || !p?.osm_id) continue
          const key = `${p.osm_type}:${p.osm_id}`
          if (seenOsm.has(key)) continue
          seenOsm.add(key)
          items.push({ osm_type: p.osm_type, osm_id: p.osm_id, name: p.name })
          if (items.length >= 22) break
        }
        if (items.length >= 22) break
      }

      const fetched = await Promise.all(
        items.map(async (p) => {
          const kind =
            p.osm_type === 'W' ? 'way' : p.osm_type === 'R' ? 'relation' : 'node'
          try {
            const r = await fetch(
              `https://api.openstreetmap.org/api/0.6/${kind}/${p.osm_id}.json`,
              {
                headers: { 'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0' },
                signal: AbortSignal.timeout(4000),
              },
            )
            if (!r.ok) return null
            const j = (await r.json().catch(() => ({}))) as {
              elements?: Array<{ tags?: Record<string, string> }>
            }
            return j.elements?.[0] ?? null
          } catch {
            return null
          }
        }),
      )
      return fetched.filter((x): x is { tags?: Record<string, string> } => Boolean(x))
    } catch {
      return []
    }
  }

  const [overpassElements, photonElements] = await Promise.all([
    fetchOverpass(),
    fetchPhotonElements(),
  ])

  const allElements = [...overpassElements, ...photonElements]
  const leads: DiscoveredLead[] = []
  const seenPhones = new Set<string>()
  const websitesToCrawl: Array<{ url: string; name: string }> = []

  for (const el of allElements) {
    const tags = el.tags ?? {}
    const rawPhone =
      tags['contact:whatsapp'] ||
      tags['contact:mobile'] ||
      tags.mobile ||
      tags['contact:phone'] ||
      tags.phone ||
      ''
    const bizName = tags.name || ''
    const website = tags['contact:website'] || tags.website || ''

    let addedPhoneForEl = false
    for (const candidate of rawPhone.split(/[;,/]/)) {
      const phone = normalizeLeadPhone(candidate, defaultCC)
      if (!phone || seenPhones.has(phone)) continue
      seenPhones.add(phone)
      addedPhoneForEl = true
      const addr = [tags['addr:street'], tags['addr:suburb'], tags['addr:city']]
        .filter(Boolean)
        .join(', ')
      leads.push({
        name: bizName || phone,
        phone,
        email: tags['contact:email'] || tags.email || '',
        company: bizName || phone,
        address: addr || city,
        website,
        source: 'openstreetmap',
      })
    }

    if (!addedPhoneForEl && website && websitesToCrawl.length < 8) {
      websitesToCrawl.push({ url: website, name: bizName })
    }
  }

  if (websitesToCrawl.length > 0) {
    const crawled = await Promise.all(
      websitesToCrawl.map((w) =>
        crawlUrlForLeads(w.url, defaultCC, w.name, 'openstreetmap'),
      ),
    )
    for (const list of crawled) {
      for (const item of list) {
        if (seenPhones.has(item.phone)) continue
        seenPhones.add(item.phone)
        leads.push({ ...item, address: city })
      }
    }
  }

  return { leads, cityResolved }
}

export function isDirectoryDomainUrl(url: string): boolean {
  return DIRECTORY_DOMAINS.test(url)
}

/**
 * Zero-API-key B2B & LinkedIn lead enrichment engine.
 * Combines:
 *   1. Clearbit Company Autocomplete (free, zero key) -> crawls company domains for phone/email/LinkedIn URL
 *   2. OpenStreetMap Photon + 0.6 API -> extracts business websites, LinkedIn links & phones
 *   3. GitHub Public B2B / Agency User Search (zero key) -> public company, website, location & email
 */
export async function discoverLinkedInAndB2B(params: {
  keyword: string
  city: string
  defaultCC: string
}): Promise<{ leads: DiscoveredLead[]; companySuggestions: number }> {
  const { keyword, city, defaultCC } = params
  const queryText = [keyword, city].filter(Boolean).join(' ').trim()
  if (!queryText) return { leads: [], companySuggestions: 0 }

  const [clearbitRes, osmRes, ghRes] = await Promise.all([
    fetch(
      `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(keyword.trim())}`,
      { signal: AbortSignal.timeout(4500) },
    )
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []) as Promise<Array<{ name?: string; domain?: string }>>,
    city
      ? discoverFromOpenStreetMap({ keyword, city, defaultCC }).catch(() => ({
          leads: [] as DiscoveredLead[],
        }))
      : Promise.resolve({ leads: [] as DiscoveredLead[] }),
    fetch(
      `https://api.github.com/search/users?q=${encodeURIComponent(queryText)}&per_page=8`,
      {
        headers: { 'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(4500),
      },
    )
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .catch(() => ({ items: [] })) as Promise<{ items?: Array<{ login?: string; html_url?: string }> }>,
  ])

  const domainTargets = (clearbitRes ?? [])
    .filter((c) => c.domain && !BLOCKED_OR_GENERIC_HOSTS.test(c.domain))
    .slice(0, 6)

  const crawledClearbit = await Promise.all(
    domainTargets.map((c) =>
      crawlUrlForLeads(`https://${c.domain}`, defaultCC, c.name, 'linkedin_b2b'),
    ),
  )

  const ghProfiles = await Promise.all(
    (ghRes.items ?? []).slice(0, 5).map(async (u) => {
      if (!u.login) return [] as DiscoveredLead[]
      try {
        const r = await fetch(`https://api.github.com/users/${encodeURIComponent(u.login)}`, {
          headers: { 'User-Agent': 'FLYONGO-CRM-LeadFinder/2.0' },
          signal: AbortSignal.timeout(3500),
        })
        if (!r.ok) return [] as DiscoveredLead[]
        const prof = (await r.json()) as {
          name?: string
          company?: string
          blog?: string
          location?: string
        }
        if (!prof.blog) return [] as DiscoveredLead[]
        const normalizedBlog = /^https?:\/\//i.test(prof.blog) ? prof.blog : `https://${prof.blog}`
        return await crawlUrlForLeads(
          normalizedBlog,
          defaultCC,
          prof.company || prof.name || u.login,
          'linkedin_b2b',
        )
      } catch {
        return [] as DiscoveredLead[]
      }
    }),
  )

  const leads: DiscoveredLead[] = []
  const seenPhones = new Set<string>()
  for (const list of [osmRes.leads, ...crawledClearbit, ...ghProfiles]) {
    for (const item of list) {
      if (!item.phone || seenPhones.has(item.phone)) continue
      seenPhones.add(item.phone)
      leads.push({
        ...item,
        source: item.source === 'openstreetmap' ? 'openstreetmap' : 'linkedin_b2b',
      })
    }
  }

  return {
    leads,
    companySuggestions: domainTargets.length,
  }
}
