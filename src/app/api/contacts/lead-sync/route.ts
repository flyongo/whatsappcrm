import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { normalizeLeadPhone, type DiscoveredLead } from '@/lib/contacts/lead-discovery-engine'
import {
  scoreLeadQuality,
  signLeadSyncToken,
  verifyLeadSyncToken,
} from '@/lib/contacts/lead-sync-token'

const MAX_LEADS_PER_BATCH = 200

function buildCorsHeaders(request?: Request): Record<string, string> {
  const origin = request?.headers.get('origin') || ''
  const appOrigin = process.env.NEXT_PUBLIC_APP_URL || ''
  const allowOrigin =
    origin &&
    (origin.startsWith('chrome-extension://') ||
      (appOrigin && origin === appOrigin) ||
      origin.startsWith('http://localhost:'))
      ? origin
      : appOrigin || ''

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  }
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin
  }
  return headers
}

function sanitizeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(request) })
}

export async function GET() {
  try {
    const ctx = await requireRole('agent')
    const syncToken = signLeadSyncToken(ctx.accountId, ctx.userId)

    const { data, error } = await ctx.supabase
      .from('lead_sync_queue')
      .select('id, source, page_url, query_label, leads, created_at')
      .eq('account_id', ctx.accountId)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(10)

    if (error) {
      console.error('[lead-sync] queue load failed:', error.message)
      return NextResponse.json({
        syncToken,
        batches: [],
        queueReady: false,
        reason: 'Lead sync queue table is unavailable or not yet migrated.',
      })
    }

    return NextResponse.json({
      syncToken,
      batches: data ?? [],
      queueReady: true,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  const corsHeaders = buildCorsHeaders(request)
  try {
    let accountId = ''
    let userId: string | null = null

    const authHeader = request.headers.get('authorization') || ''
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''

    if (bearer) {
      const verified = verifyLeadSyncToken(bearer)
      if (!verified) {
        return NextResponse.json(
          { error: 'Invalid or expired Lead Sync Token' },
          { status: 401, headers: corsHeaders },
        )
      }
      accountId = verified.accountId
      userId = verified.userId
    } else {
      const ctx = await requireRole('agent')
      accountId = ctx.accountId
      userId = ctx.userId
    }

    const body = (await request.json().catch(() => null)) as {
      source?: string
      pageUrl?: string
      queryLabel?: string
      defaultCountryCode?: string
      leads?: Array<Partial<DiscoveredLead> & { title?: string }>
    } | null

    if (!body || !Array.isArray(body.leads) || body.leads.length === 0) {
      return NextResponse.json(
        { error: 'No leads provided to sync' },
        { status: 400, headers: corsHeaders },
      )
    }

    const receivedCount = body.leads.length
    const truncated = receivedCount > MAX_LEADS_PER_BATCH
    const defaultCC = (body.defaultCountryCode || '91').replace(/\D/g, '') || '91'
    const normalizedLeads = body.leads
      .slice(0, MAX_LEADS_PER_BATCH)
      .map((raw) => {
        const phone = raw.phone ? normalizeLeadPhone(raw.phone, defaultCC) || '' : ''
        const email = (raw.email || '').trim()
        const linkedinUrl = sanitizeHttpUrl(raw.linkedinUrl)
        const website = sanitizeHttpUrl(raw.website)
        const mapsUrl = sanitizeHttpUrl(raw.mapsUrl)
        const name = (raw.name || raw.company || phone || email || 'Lead').trim().slice(0, 90)
        const company = (raw.company || '').trim().slice(0, 90)
        const entry = {
          name,
          phone,
          email,
          company,
          title: (raw.title || '').trim().slice(0, 90) || undefined,
          address: (raw.address || '').trim().slice(0, 140) || undefined,
          website,
          linkedinUrl,
          rating: typeof raw.rating === 'number' ? raw.rating : undefined,
          mapsUrl,
          source: (raw.source || body.source || 'extension') as DiscoveredLead['source'],
          qualityScore: 0,
        }
        entry.qualityScore = scoreLeadQuality(entry)
        return entry
      })
      .filter((l) => Boolean(l.phone || l.email || l.linkedinUrl || l.website))

    if (normalizedLeads.length === 0) {
      return NextResponse.json(
        { error: 'No valid leads (phone, email, website, or LinkedIn URL) found in batch' },
        { status: 400, headers: corsHeaders },
      )
    }

    const droppedCount = Math.max(0, Math.min(receivedCount, MAX_LEADS_PER_BATCH) - normalizedLeads.length)
    const db = supabaseAdmin()
    const { data, error } = await db
      .from('lead_sync_queue')
      .insert({
        account_id: accountId,
        user_id: userId,
        source: String(body.source || 'extension').slice(0, 40),
        page_url: sanitizeHttpUrl(body.pageUrl)?.slice(0, 500) ?? null,
        query_label: body.queryLabel ? String(body.queryLabel).slice(0, 120) : null,
        leads: normalizedLeads,
      })
      .select('id, created_at')
      .single()

    if (error) {
      console.error('[lead-sync] queue insert failed:', error.message)
      return NextResponse.json(
        { error: 'Failed to save synced leads. Please try again.' },
        { status: 500, headers: corsHeaders },
      )
    }

    return NextResponse.json(
      {
        ok: true,
        id: data?.id,
        count: normalizedLeads.length,
        receivedCount,
        droppedCount,
        truncated,
      },
      { status: 201, headers: corsHeaders },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const { searchParams } = new URL(request.url)
    const batchId = searchParams.get('id')

    let q = ctx.supabase
      .from('lead_sync_queue')
      .update({ consumed_at: new Date().toISOString() })
      .eq('account_id', ctx.accountId)
      .is('consumed_at', null)

    if (batchId) q = q.eq('id', batchId)
    await q

    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
