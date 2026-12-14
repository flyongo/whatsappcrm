import { createHash } from 'node:crypto'
import { diagnosticFetch, diagnosticMode } from './diagnostic-transport'
import {
  LEGACY_CONFLICT_CATALOG_ID,
  type CatalogConnectivityStatus,
  type MetaCatalogVerificationResult,
  type TravelCatalogVertical,
} from './types'

const GRAPH_VERSION = 'v27.0'

export function redactSensitiveText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/access_token=[^&\s]+/gi, 'access_token=[REDACTED]')
    .replace(/appsecret_proof=[^&\s]+/gi, 'appsecret_proof=[REDACTED]')
    .replace(/\bEAA[A-Za-z0-9]{12,}\b/g, '[REDACTED_TOKEN]')
}

export function computePayloadHash(items: Array<Record<string, unknown>>): string {
  const canonical = JSON.stringify(
    items.map((item) =>
      Object.keys(item)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = item[key]
          return acc
        }, {}),
    ),
  )
  return createHash('sha256').update(canonical).digest('hex')
}

export function assertNotLegacyConflictCatalog(catalogId: string): void {
  if (catalogId.trim() === LEGACY_CONFLICT_CATALOG_ID) {
    throw new Error(
      `Catalog ${LEGACY_CONFLICT_CATALOG_ID} is a protected legacy WhatsApp catalog with an unresolved Meta association conflict and must not be modified or used.`,
    )
  }
}

export async function verifyTravelCatalogAccess(params: {
  catalogId: string
  vertical: TravelCatalogVertical
  accessToken: string
  fetchFn?: typeof fetch
}): Promise<MetaCatalogVerificationResult> {
  const { catalogId, vertical, accessToken, fetchFn = fetch } = params
  const safeFetch = diagnosticFetch(fetchFn)
  const checkedAt = new Date().toISOString()

  try {
    assertNotLegacyConflictCatalog(catalogId)
  } catch (err) {
    return {
      catalog_id: catalogId,
      vertical,
      connectivity_status: 'policy_restricted',
      read_verified: false,
      write_verified: false,
      inventory_count: 0,
      feed_count: 0,
      error: err instanceof Error ? err.message : 'Protected catalog',
      checked_at: checkedAt,
    }
  }

  try {
    const metaRes = await safeFetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(catalogId)}?fields=id,name,vertical,product_count,feed_count`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )

    const metaJson = (await metaRes.json().catch(() => ({}))) as {
      id?: string
      name?: string
      vertical?: string
      product_count?: number
      feed_count?: number
      error?: { message?: string; code?: number }
    }

    if (!metaRes.ok) {
      const code = metaJson.error?.code
      const msg = metaJson.error?.message || `Meta API error (${metaRes.status})`
      const status: CatalogConnectivityStatus =
        metaRes.status === 401 || metaRes.status === 403 || code === 190 || code === 200 || code === 10
          ? 'permission_denied'
          : 'config_error'
      return {
        catalog_id: catalogId,
        vertical,
        connectivity_status: status,
        read_verified: false,
        write_verified: false,
        inventory_count: 0,
        feed_count: 0,
        error: msg,
        checked_at: checkedAt,
      }
    }

    // Verify vertical endpoint read access: /{catalog_id}/{vertical}?limit=1
    const vertRes = await safeFetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(catalogId)}/${vertical}?limit=1`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )

    if (!vertRes.ok) {
      const vertErr = (await vertRes.json().catch(() => ({}))) as {
        error?: { message?: string }
      }
      return {
        catalog_id: catalogId,
        vertical,
        connectivity_status: vertRes.status === 403 ? 'permission_denied' : 'config_error',
        read_verified: false,
        write_verified: false,
        inventory_count: metaJson.product_count ?? 0,
        feed_count: metaJson.feed_count ?? 0,
        name: metaJson.name,
        error: vertErr.error?.message || `Vertical endpoint /${vertical} failed (${vertRes.status})`,
        checked_at: checkedAt,
      }
    }

    const invCount = metaJson.product_count ?? 0
    // Empty inventory is NEVER a connection failure
    const status: CatalogConnectivityStatus =
      invCount === 0 ? 'empty_inventory' : 'read_verified'

    return {
      catalog_id: catalogId,
      vertical,
      connectivity_status: status,
      read_verified: true,
      write_verified: false,
      inventory_count: invCount,
      feed_count: metaJson.feed_count ?? 0,
      name: metaJson.name,
      error: null,
      checked_at: checkedAt,
    }
  } catch (err) {
    return {
      catalog_id: catalogId,
      vertical,
      connectivity_status: 'unknown',
      read_verified: false,
      write_verified: false,
      inventory_count: 0,
      feed_count: 0,
      error: err instanceof Error ? err.message : 'Network error',
      checked_at: checkedAt,
    }
  }
}

export async function pushTravelCatalogBatch(params: {
  catalogId: string
  vertical: TravelCatalogVertical
  accessToken: string
  items: Array<Record<string, unknown>>
  dryRun?: boolean
  fetchFn?: typeof fetch
}): Promise<{
  dryRun: boolean
  succeeded: number
  failed: number
  errors: string[]
  batchHandle: string | null
  payloadHash: string
}> {
  const { catalogId, vertical, accessToken, items, dryRun = true, fetchFn = fetch } = params
  const safeFetch = diagnosticFetch(fetchFn)
  if (!dryRun && diagnosticMode()) {
    throw new Error('Live catalog batch writes are blocked in META_READ_ONLY_DIAGNOSTIC_MODE')
  }
  assertNotLegacyConflictCatalog(catalogId)
  const payloadHash = computePayloadHash(items)

  if (dryRun) {
    return {
      dryRun: true,
      succeeded: items.length,
      failed: 0,
      errors: [],
      batchHandle: null,
      payloadHash,
    }
  }

  let succeeded = 0
  let failed = 0
  const errors: string[] = []
  let batchHandle: string | null = null

  for (const item of items) {
    let attempt = 0
    let done = false
    while (attempt < 3 && !done) {
      attempt += 1
      const res = await safeFetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(catalogId)}/${vertical}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(item),
        },
      )
      if (res.ok) {
        const okJson = (await res.json().catch(() => ({}))) as {
          id?: string
          handles?: string[]
        }
        if (!batchHandle) {
          batchHandle = okJson.handles?.[0] ?? okJson.id ?? null
        }
        succeeded += 1
        done = true
      } else if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 300 * attempt))
      } else {
        const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
        failed += 1
        errors.push(redactSensitiveText(errJson.error?.message || `HTTP ${res.status}`))
        done = true
      }
    }
  }

  return { dryRun: false, succeeded, failed, errors, batchHandle, payloadHash }
}

export async function checkTravelCatalogBatchStatus(params: {
  catalogId: string
  batchHandle: string
  accessToken: string
  fetchFn?: typeof fetch
}): Promise<{
  status: 'finished' | 'in_progress' | 'error' | 'unknown'
  errors: string[]
  raw?: unknown
}> {
  const { catalogId, batchHandle, accessToken, fetchFn = fetch } = params
  const safeFetch = diagnosticFetch(fetchFn)
  assertNotLegacyConflictCatalog(catalogId)

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(catalogId)}/check_batch_request_status?handle=${encodeURIComponent(batchHandle)}`
  const res = await safeFetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })

  const json = (await res.json().catch(() => ({}))) as {
    data?: Array<{ status?: string; errors?: Array<{ message?: string }> }>
    error?: { message?: string }
  }

  if (!res.ok) {
    return {
      status: 'error',
      errors: [redactSensitiveText(json.error?.message || `HTTP ${res.status}`)],
      raw: json,
    }
  }

  const entry = json.data?.[0]
  const rawStatus = (entry?.status || '').toLowerCase()
  const mappedStatus =
    rawStatus === 'finished' || rawStatus === 'completed'
      ? 'finished'
      : rawStatus === 'in_progress' || rawStatus === 'processing'
        ? 'in_progress'
        : rawStatus === 'error' || rawStatus === 'failed'
          ? 'error'
          : 'unknown'

  const errors = (entry?.errors || [])
    .map((e) => redactSensitiveText(e.message || 'Batch item error'))
    .filter(Boolean)

  return { status: mappedStatus, errors, raw: json }
}
