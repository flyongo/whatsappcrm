import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import type { CrmConnectorRow } from './types'

export interface SearchResultSnippet {
  title: string
  url: string
  snippet: string
  source: string
}

function decryptSecretsMap(row: CrmConnectorRow): Record<string, string> {
  if (!row.secrets_encrypted) return {}
  try {
    return JSON.parse(decrypt(row.secrets_encrypted)) as Record<string, string>
  } catch {
    return {}
  }
}

export async function searchDuckDuckGo(query: string): Promise<SearchResultSnippet[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
  const res = await fetch(url, { headers: { 'User-Agent': 'WACRM-Agent/1.0' } })
  if (!res.ok) return []
  const data = (await res.json()) as {
    Heading?: string
    AbstractText?: string
    AbstractURL?: string
    RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>
  }
  const out: SearchResultSnippet[] = []
  if (data.AbstractText) {
    out.push({
      title: data.Heading || query,
      url: data.AbstractURL || 'https://duckduckgo.com',
      snippet: data.AbstractText,
      source: 'duckduckgo',
    })
  }
  for (const t of (data.RelatedTopics ?? []).slice(0, 4)) {
    if (t.Text) {
      out.push({
        title: t.Text.slice(0, 80),
        url: t.FirstURL || 'https://duckduckgo.com',
        snippet: t.Text,
        source: 'duckduckgo',
      })
    }
  }
  return out
}

export async function searchSearxng(
  baseUrl: string,
  query: string,
  apiKey?: string,
): Promise<SearchResultSnippet[]> {
  const clean = baseUrl.trim().replace(/\/+$/, '')
  if (!isDeliverableUrl(clean)) throw new Error('SearXNG URL is blocked or invalid')
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  const res = await fetch(
    `${clean}/search?q=${encodeURIComponent(query)}&format=json`,
    { headers },
  )
  if (!res.ok) throw new Error(`SearXNG HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>
  }
  return (data.results ?? []).slice(0, 5).map((r) => ({
    title: r.title ?? 'Result',
    url: r.url ?? clean,
    snippet: r.content ?? '',
    source: 'searxng',
  }))
}

export async function searchTavily(
  apiKey: string,
  query: string,
): Promise<SearchResultSnippet[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: 'basic',
      max_results: 5,
    }),
  })
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>
  }
  return (data.results ?? []).slice(0, 5).map((r) => ({
    title: r.title ?? 'Result',
    url: r.url ?? '',
    snippet: r.content ?? '',
    source: 'tavily',
  }))
}

export async function searchSerper(
  apiKey: string,
  query: string,
): Promise<SearchResultSnippet[]> {
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ q: query, num: 5 }),
  })
  if (!res.ok) throw new Error(`Serper HTTP ${res.status}`)
  const data = (await res.json()) as {
    organic?: Array<{ title?: string; link?: string; snippet?: string }>
  }
  return (data.organic ?? []).slice(0, 5).map((r) => ({
    title: r.title ?? 'Result',
    url: r.link ?? '',
    snippet: r.snippet ?? '',
    source: 'serper',
  }))
}

export async function scrapeFirecrawl(
  baseUrl: string,
  apiKey: string | undefined,
  targetUrl: string,
): Promise<SearchResultSnippet[]> {
  const clean = (baseUrl || 'https://api.firecrawl.dev').trim().replace(/\/+$/, '')
  if (!isDeliverableUrl(clean) || !isDeliverableUrl(targetUrl)) {
    throw new Error('Firecrawl target URL is blocked or invalid')
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  const res = await fetch(`${clean}/v1/scrape`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ url: targetUrl, formats: ['markdown'] }),
  })
  if (!res.ok) throw new Error(`Firecrawl HTTP ${res.status}`)
  const data = (await res.json()) as {
    data?: { markdown?: string; metadata?: { title?: string } }
  }
  const md = data.data?.markdown ?? ''
  if (!md) return []
  return [
    {
      title: data.data?.metadata?.title || targetUrl,
      url: targetUrl,
      snippet: md.slice(0, 1500),
      source: 'firecrawl',
    },
  ]
}

/**
 * Retrieve live external information using the account's active Search/RAG
 * connector (`tavily`, `searxng`, `serper`, `firecrawl`, `duckduckgo`) with
 * zero-key DuckDuckGo open fallback.
 */
export async function runLiveWebSearch(
  db: SupabaseClient,
  accountId: string,
  query: string,
  targetUrl?: string,
): Promise<{ results: SearchResultSnippet[]; provider: string }> {
  const { data } = await db
    .from('crm_connectors')
    .select('*')
    .eq('account_id', accountId)
    .eq('category', 'search_rag')
    .eq('is_active', true)
    .order('created_at', { ascending: true })

  const connectors = (data ?? []) as CrmConnectorRow[]

  for (const conn of connectors) {
    const secrets = decryptSecretsMap(conn)
    const cfg = conn.config ?? {}
    try {
      if (conn.provider === 'firecrawl' && targetUrl) {
        const results = await scrapeFirecrawl(
          String(cfg.base_url ?? ''),
          secrets.api_key,
          targetUrl,
        )
        if (results.length > 0) return { results, provider: 'firecrawl' }
      }
      if (conn.provider === 'tavily' && secrets.api_key) {
        const results = await searchTavily(secrets.api_key, query)
        if (results.length > 0) return { results, provider: 'tavily' }
      }
      if (conn.provider === 'searxng' && typeof cfg.base_url === 'string') {
        const results = await searchSearxng(cfg.base_url, query, secrets.api_key)
        if (results.length > 0) return { results, provider: 'searxng' }
      }
      if (conn.provider === 'serper' && secrets.api_key) {
        const results = await searchSerper(secrets.api_key, query)
        if (results.length > 0) return { results, provider: 'serper' }
      }
    } catch (err) {
      console.warn(`[search-rag] ${conn.provider} failed, trying next:`, err)
    }
  }

  const ddg = await searchDuckDuckGo(query).catch(() => [])
  return { results: ddg, provider: 'duckduckgo' }
}
