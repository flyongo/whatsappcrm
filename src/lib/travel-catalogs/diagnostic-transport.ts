const base = 'https://graph.facebook.com/v27.0/'
export const diagnosticPhone = '1571598012695024'
export const diagnosticWaba = '1837201667431153'
const catalogs = new Map([
  ['1436591104894273', 'flights'], ['1159414086477789', 'destinations'], ['1138599052372304', 'hotels'],
])
export function diagnosticMode() { return process.env.META_READ_ONLY_DIAGNOSTIC_MODE === 'true' }
type Row = Record<string, unknown>
function row(value: unknown): Row { return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {} }
function rows(body: Row) { if (!Array.isArray(body.data)) throw Error(); return body.data.map(row) }
type Filter = (body: Row) => Row
const reads = new Map<string, Filter>()
for (const [id, vertical] of catalogs) {
  reads.set(base + id + '?fields=id,name,vertical,product_count,feed_count', body => {
    if (body.id !== id) throw Error()
    return { id, vertical, product_count: typeof body.product_count === 'number' ? body.product_count : undefined, feed_count: typeof body.feed_count === 'number' ? body.feed_count : undefined }
  })
  reads.set(base + id + '/' + vertical + '?limit=1', body => ({ data: rows(body).slice(0, 1).map(() => ({})) }))
}
reads.set(base + diagnosticWaba + '/product_catalogs?fields=id,name,vertical', body => ({ data: rows(body).filter(r => catalogs.has(String(r.id))).map(r => ({ id: String(r.id), vertical: catalogs.get(String(r.id)), name: catalogs.get(String(r.id)) })) }))
reads.set(base + diagnosticPhone + '/whatsapp_commerce_settings', body => ({ data: rows(body).slice(0, 1).map(r => ({ is_catalog_visible: r.is_catalog_visible === true, is_whatsapp_channels_product_visible: r.is_whatsapp_channels_product_visible === true, is_cart_enabled: r.is_cart_enabled === true, catalog_id: catalogs.has(String(r.catalog_id)) ? String(r.catalog_id) : undefined })) }))
reads.set(base + diagnosticPhone + '?fields=id', body => { if (body.id !== diagnosticPhone) throw Error(); return { id: diagnosticPhone } })
reads.set(base + diagnosticWaba + '/phone_numbers?fields=id', body => ({ data: rows(body).filter(r => r.id === diagnosticPhone).map(() => ({ id: diagnosticPhone })) }))

/** Accept only literal operations; never forward request objects, caller fetch options, provider payloads or redirects. */
export function diagnosticFetch(fetchFn: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    if (!diagnosticMode()) return fetchFn(input, init)
    const filter = typeof input === 'string' && reads.get(input)
    if (!filter || (init?.method ?? 'GET') !== 'GET' || init?.body != null) throw Error('Diagnostic request denied')
    try {
      const headers = new Headers(init?.headers)
      const auth = headers.get('authorization')
      if (!auth || !/^Bearer [^\s,]+$/.test(auth) || Array.from(headers.keys()).some(h => h !== 'authorization')) throw Error()
      const res = await fetchFn(input, { method: 'GET', headers: { Authorization: auth }, redirect: 'error', credentials: 'omit', cache: 'no-store' })
      if (!res.ok || res.redirected) return Response.json({ error: { message: 'Diagnostic read failed' } }, { status: res.status === 401 || res.status === 403 ? res.status : 502 })
      return Response.json(filter(row(await res.json())))
    } catch { throw Error('Diagnostic read failed') }
  }
}
