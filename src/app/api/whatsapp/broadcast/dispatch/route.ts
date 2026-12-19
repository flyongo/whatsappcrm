import { assertBroadcastApproved } from '@/lib/broadcast-approval'
import { after, NextResponse } from 'next/server'
import { externalMutationsBlockedMode } from '@/lib/travel-catalogs/diagnostic-transport'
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
 * Dispatch a persisted broadcast (`sending`) on the server in `after()` so
 * closing the browser tab does not stall the campaign.
 */
export async function POST(request: Request) {
  if (externalMutationsBlockedMode()) {
    return NextResponse.json(
      { error: 'Broadcast dispatch is disabled in META_READ_ONLY_DIAGNOSTIC_MODE.' },
      { status: 403 }
    )
  }
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      broadcast_id?: string
    } | null

    const broadcastId = body?.broadcast_id?.trim()
    if (!broadcastId) {
      return NextResponse.json(
        { error: 'broadcast_id is required' },
        { status: 400 },
      )
    }

    const claimed = await claimBroadcastDelivery(supabase, accountId, broadcastId)
    if (!claimed) {
      return NextResponse.json(
        { error: 'Broadcast delivery is already in progress or not found' },
        { status: 409 },
      )
    }

    let resumePlan
    try {
      resumePlan = await planBroadcastResume(
        supabase,
        accountId,
        broadcastId,
        'pending',
      )
    } catch (err) {
      await releaseBroadcastDelivery(supabase, broadcastId)
      if (err instanceof BroadcastError) {
        return NextResponse.json({ error: err.message }, { status: err.status })
      }
      throw err
    }

    await markBroadcastSending(supabase, broadcastId)

    after(async () => {
      try {
        await deliverBroadcast(supabase, resumePlan.plan, Date.now() + 240_000)
      } catch (err) {
        console.error('[broadcast-dispatch] deliverBroadcast failed:', err)
      } finally {
        await releaseBroadcastDelivery(supabase, broadcastId)
      }
    })

    return NextResponse.json(
      {
        status: 'sending',
        queued: resumePlan.plan.planned.length,
        remaining: resumePlan.remaining,
        unsendable: resumePlan.unsendable,
      },
      { status: 202 },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}
