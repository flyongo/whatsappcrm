import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { externalMutationsBlockedMode } from '@/lib/travel-catalogs/diagnostic-transport'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { deliverBroadcast } from '@/lib/whatsapp/broadcast-core'
import {
  claimBroadcastDelivery,

  planBroadcastResume,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume'

export const maxDuration = 300

function isAuthorizedCron(request: Request): boolean {
  const expected = process.env.CRON_SECRET || process.env.AUTOMATION_CRON_SECRET
  if (!expected) return false

  const headerSecret = request.headers.get('x-cron-secret') ?? ''
  const authHeader = request.headers.get('authorization') ?? ''
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  const supplied = headerSecret || bearer

  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Execute due scheduled broadcasts (`status = 'scheduled' AND scheduled_at <= now()`).
 * Safe against concurrent cron invocations via `claimBroadcastDelivery`.
 */
export async function GET(request: Request) {
  if (externalMutationsBlockedMode()) {
    return NextResponse.json(
      { error: 'Background jobs are disabled in META_READ_ONLY_DIAGNOSTIC_MODE.' },
      { status: 403 }
    )
  }
  if (!process.env.AUTOMATION_CRON_SECRET && !process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const start = Date.now()
  const deadline = start + 210_000
  const now = new Date(start).toISOString()
  const since = new Date(start - 86_400_000).toISOString()
  const admin = supabaseAdmin()
  const [due, interrupted] = await Promise.all([
    admin.from('broadcasts').select('id, account_id, status, scheduled_at')
      .eq('status', 'scheduled').gte('scheduled_at', since).lte('scheduled_at', now)
      .order('scheduled_at').limit(10),
    admin.from('broadcasts').select('id, account_id, status, scheduled_at')
      .eq('status', 'sending').gte('created_at', since)
      .order('updated_at').limit(10),
  ])
  if (due.error || interrupted.error) {
    return NextResponse.json({ error: 'Broadcast scan failed' }, { status: 500 })
  }

  const results = []
  const seen = new Set<string>()
  for (const row of [...(due.data ?? []), ...(interrupted.data ?? [])]) {
    if (Date.now() >= deadline) break
    if (seen.has(row.id)) continue
    seen.add(row.id)
    if (!await claimBroadcastDelivery(admin, row.account_id, row.id)) continue
    try {
      const { plan } = await planBroadcastResume(admin, row.account_id, row.id, 'pending')
      if (!plan.planned.length || Date.now() >= deadline) continue

      // A pause or reschedule during planning must win over this pass.
      const transition = admin.from('broadcasts')
        .update({ status: 'sending', updated_at: new Date().toISOString() })
        .eq('id', row.id).eq('account_id', row.account_id).eq('status', row.status)
      if (row.status === 'scheduled') transition.eq('scheduled_at', row.scheduled_at)
      const { data, error } = await transition.select('id').maybeSingle()
      if (error) throw error
      if (!data || Date.now() >= deadline) continue
      await deliverBroadcast(admin, plan, deadline)
      results.push({ id: row.id, status: 'processed' })
    } catch {
      results.push({ id: row.id, status: 'error' })
    } finally {
      await releaseBroadcastDelivery(admin, row.id)
    }
  }
  return NextResponse.json({ processed: results.length, results })
}
