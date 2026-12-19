import { after, NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { deliverBroadcast, BroadcastError } from '@/lib/whatsapp/broadcast-core'
import {
  claimBroadcastDelivery,
  markBroadcastSending,
  planBroadcastResume,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume'

export const maxDuration = 300

/**
 * PRO Feature: Retry all failed/undelivered recipients on a broadcast campaign.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { id: broadcastId } = await params

    const claimed = await claimBroadcastDelivery(supabase, accountId, broadcastId)
    if (!claimed) {
      return NextResponse.json(
        { error: 'Broadcast delivery is already in progress or not found' },
        { status: 409 },
      )
    }

    let resumePlan
    try {
      resumePlan = await planBroadcastResume(supabase, accountId, broadcastId, 'failed')
    } catch (err) {
      await releaseBroadcastDelivery(supabase, broadcastId)
      if (err instanceof BroadcastError) {
        return NextResponse.json({ error: err.message }, { status: err.status })
      }
      throw err
    }

    if (resumePlan.plan.planned.length === 0) {
      await releaseBroadcastDelivery(supabase, broadcastId)
      return NextResponse.json({
        retried: 0,
        message: 'No retryable failed recipients found',
      })
    }

    const { data: bRow } = await supabase
      .from('broadcasts')
      .select('retry_count')
      .eq('id', broadcastId)
      .maybeSingle()

    await supabase
      .from('broadcasts')
      .update({
        status: 'sending',
        retry_count: ((bRow?.retry_count as number | undefined) ?? 0) + 1,
      })
      .eq('id', broadcastId)

    await markBroadcastSending(supabase, broadcastId)

    after(async () => {
      try {
        await deliverBroadcast(supabase, resumePlan.plan, Date.now() + 240_000)
      } catch (err) {
        console.error('[broadcast-retry] deliverBroadcast failed:', err)
      } finally {
        await releaseBroadcastDelivery(supabase, broadcastId)
      }
    })

    return NextResponse.json(
      {
        status: 'retrying',
        queued: resumePlan.plan.planned.length,
        remaining: resumePlan.remaining,
      },
      { status: 202 },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}
