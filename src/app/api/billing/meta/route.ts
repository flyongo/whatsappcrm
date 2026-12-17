import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { META_API_BASE } from '@/lib/whatsapp/meta-api'

const validId = (v: unknown): v is string => typeof v === 'string' && /^\d{1,32}$/.test(v)

function money(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const { amount, currency } = value as Record<string, unknown>
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null
  if (typeof amount !== 'number' && !(typeof amount === 'string' && /^-?\d+(\.\d+)?$/.test(amount))) return null
  return Number.isFinite(Number(amount)) ? { amount: Number(amount), currency } : null
}

export async function GET() {
  const ctx = await requireRole('admin').catch(toErrorResponse)
  if (ctx instanceof Response) return ctx
  const { data, error } = await ctx.supabase.from('whatsapp_config')
    .select('waba_id, access_token').eq('account_id', ctx.accountId).maybeSingle()
  if (error) return new Response(null, { status: 503 })
  if (!validId(data?.waba_id) || !data?.access_token) return new Response(null, { status: 409 })
  const id = data.waba_id
  try {
    const headers = { Authorization: `Bearer ${decrypt(data.access_token)}` }
    const signal = AbortSignal.timeout(10000)
    async function read(node: string, fields: string) {
      try {
        const res = await fetch(`${META_API_BASE}/${node}?fields=${fields}`, {
          headers, cache: 'no-store', redirect: 'error', signal,
        })
        if (!res.ok) return null
        const body = await res.json()
        return body?.id === node && !body.error ? body : null
      } catch { return null }
    }
    const account = await read(id, 'id,name,currency,owner_business_info,primary_funding_id')
      ?? await read(id, 'id,name,currency,owner_business_info')
    if (!account) return new Response(null, { status: 502 })
    const owner = account.owner_business_info?.id
    const funding = account.primary_funding_id
    // Never substitute another credit line from the same business portfolio.
    const line = validId(funding) ? await read(funding, 'id,credit_available,max_balance') : null
    return Response.json({
      id, name: typeof account.name === 'string' ? account.name : 'WhatsApp Business',
      businessId: validId(owner) ? owner : null,
      currency: typeof account.currency === 'string' ? account.currency : null,
      available: money(line?.credit_available), limit: money(line?.max_balance),
      checkedAt: new Date().toISOString(),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch { return new Response(null, { status: 502 }) }
}
