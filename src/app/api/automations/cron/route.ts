import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { externalMutationsBlockedMode } from '@/lib/travel-catalogs/diagnostic-transport'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import {
  claimPendingExecution,
  expireAwaitingReplies,
  requeueStalledExecutions,
  resumePendingExecution,
} from '@/lib/automations/engine'
import type { AutomationContext } from '@/lib/automations/engine'
import { normalizeChatSettings } from '@/lib/settings/workspace-settings'
import { engineSendText } from '@/lib/flows/meta-send'

/**
 * Drain due `automation_pending_executions` rows. Meant to be hit
 * on a schedule (Vercel Cron / external pinger) — requires a shared
 * secret via the `x-cron-secret` header to match
 * `AUTOMATION_CRON_SECRET`.
 *
 * The claim step (status = 'running') serves as a simple lock so
 * overlapping invocations don't double-process rows. Best-effort
 * only; expensive SELECT ... FOR UPDATE is avoided in favor of a
 * two-step UPDATE-by-id.
 */
export async function GET(request: Request) {
  if (externalMutationsBlockedMode()) {
    return NextResponse.json(
      { error: 'Background jobs are disabled in META_READ_ONLY_DIAGNOSTIC_MODE.' },
      { status: 403 }
    )
  }
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Close out wait_for_reply runs whose 24h reply window lapsed. The
  // webhook already refuses to resume them; this just settles their
  // status and explains the outcome on the log.
  const expired = await expireAwaitingReplies()
  const requeued = await requeueStalledExecutions()

  // Interakt Basic Automations: Delayed Response Message sweep
  const admin = supabaseAdmin()
  let delayedRepliesSent = 0
  const { data: accts } = await admin
    .from('accounts')
    .select('id, owner_user_id, chat_settings')
  for (const acct of (accts ?? []) as Array<{ id: string; owner_user_id: string; chat_settings: unknown }>) {
    const cs = normalizeChatSettings(acct.chat_settings)
    if (!cs.delayed_response_enabled || !cs.delayed_response_text) continue
    const cutoff = new Date(Date.now() - (cs.delayed_response_minutes ?? 10) * 60 * 1000).toISOString()
    const { data: stale } = await admin
      .from('conversations')
      .select('id, contact_id')
      .eq('account_id', acct.id)
      .eq('status', 'open')
      .eq('last_replied_by', 'customer')
      .is('delayed_auto_reply_sent_at', null)
      .lte('last_message_at', cutoff)
      .limit(20)
    for (const conv of (stale ?? []) as Array<{ id: string; contact_id: string }>) {
      await engineSendText({
        accountId: acct.id,
        userId: acct.owner_user_id,
        conversationId: conv.id,
        contactId: conv.contact_id,
        text: cs.delayed_response_text,
      }).catch(() => {})
      await admin
        .from('conversations')
        .update({ delayed_auto_reply_sent_at: new Date().toISOString(), last_replied_by: 'bot' })
        .eq('id', conv.id)
      delayedRepliesSent++
    }
  }

  const { data: due, error } = await admin
    .from('automation_pending_executions')
    .select('*')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(50)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!due || due.length === 0) {
    return NextResponse.json({ processed: 0, expired, requeued, delayedRepliesSent })
  }

  let processed = 0
  for (const row of due) {
    if (!(await claimPendingExecution(row.id as string))) continue

    await resumePendingExecution({
      id: row.id as string,
      automation_id: row.automation_id as string,
      // account_id is NOT NULL on automation_pending_executions
      // post-017; the engine uses it for tenant-scoped lookups.
      account_id: row.account_id as string,
      user_id: row.user_id as string,
      contact_id: (row.contact_id as string | null) ?? null,
      log_id: (row.log_id as string | null) ?? null,
      parent_step_id: (row.parent_step_id as string | null) ?? null,
      branch: (row.branch as 'yes' | 'no' | null) ?? null,
      next_step_position: row.next_step_position as number,
      parked_step_id: (row.parked_step_id as string | null) ?? null,
      context: (row.context as AutomationContext) ?? {},
    })
    processed++
  }

  return NextResponse.json({ processed, expired, requeued, delayedRepliesSent })
}
