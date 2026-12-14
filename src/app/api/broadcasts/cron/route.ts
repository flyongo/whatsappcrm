import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { externalMutationsBlockedMode } from '@/lib/travel-catalogs/diagnostic-transport'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { deliverBroadcast } from '@/lib/whatsapp/broadcast-core'
import {
  claimBroadcastDelivery,
  markBroadcastSending,
  planBroadcastResume,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume'

export const maxDuration = 300

function isAuthorizedCron(request: Request): boolean {
  const expected = process.env.AUTOMATION_CRON_SECRET || process.env.CRON_SECRET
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

  const admin = supabaseAdmin()
  const nowIso = new Date().toISOString()

  const { data: due, error } = await admin
    .from('broadcasts')
    .select('id, account_id')
    .eq('status', 'scheduled')
    .lte('scheduled_at', nowIso)
    .order('scheduled_at', { ascending: true })
    .limit(10)

  if (error) {
    console.error('[broadcasts-cron] scan failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const results: Array<{ id: string; status: string; queued?: number; error?: string }> = []

  for (const row of (due ?? []) as Array<{ id: string; account_id: string }>) {
    const claimed = await claimBroadcastDelivery(admin, row.account_id, row.id)
    if (!claimed) continue

    try {
      const resumePlan = await planBroadcastResume(
        admin,
        row.account_id,
        row.id,
        'pending',
      )
      await markBroadcastSending(admin, row.id)
      await deliverBroadcast(admin, resumePlan.plan)
      results.push({
        id: row.id,
        status: 'delivered',
        queued: resumePlan.plan.planned.length,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[broadcasts-cron] failed broadcast ${row.id}:`, message)
      await admin
        .from('broadcasts')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', row.id)
      results.push({ id: row.id, status: 'failed', error: message })
    } finally {
      await releaseBroadcastDelivery(admin, row.id)
    }
  }

  // PRO Feature: Automatic Failed Message Retry for recent broadcasts (last 24h)
  const retrySince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { data: retryCandidates } = await admin
    .from('broadcasts')
    .select('id, account_id, retry_count, failed_count')
    .in('status', ['sent', 'failed'])
    .gt('failed_count', 0)
    .gte('created_at', retrySince)
    .limit(5)

  const retried: Array<{ id: string; queued: number }> = []
  for (const cand of (retryCandidates ?? []) as Array<{
    id: string
    account_id: string
    retry_count: number
    failed_count: number
  }>) {
    const { data: acct } = await admin
      .from('accounts')
      .select('campaign_settings')
      .eq('id', cand.account_id)
      .maybeSingle()
    const cfg = (acct?.campaign_settings ?? {}) as {
      auto_retry_failed_messages?: boolean
      auto_retry_max_attempts?: number
    }
    const maxRetries = cfg.auto_retry_max_attempts ?? 2
    if (!cfg.auto_retry_failed_messages || cand.retry_count >= maxRetries) continue

    const claimed = await claimBroadcastDelivery(admin, cand.account_id, cand.id)
    if (!claimed) continue

    try {
      const resumePlan = await planBroadcastResume(admin, cand.account_id, cand.id, 'failed')
      if (resumePlan.plan.planned.length > 0) {
        await admin
          .from('broadcasts')
          .update({ retry_count: cand.retry_count + 1 })
          .eq('id', cand.id)
        await markBroadcastSending(admin, cand.id)
        await deliverBroadcast(admin, resumePlan.plan)
        retried.push({ id: cand.id, queued: resumePlan.plan.planned.length })
      }
    } catch (retryErr) {
      console.warn(`[broadcasts-cron] auto-retry failed for ${cand.id}:`, retryErr)
    } finally {
      await releaseBroadcastDelivery(admin, cand.id)
    }
  }

  return NextResponse.json({
    processed: results.length,
    results,
    retriedCount: retried.length,
    retried,
  })
}
