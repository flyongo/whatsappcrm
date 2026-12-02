import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  DEFAULT_TRAVEL_SCHEDULER_SETTINGS,
  runTravelSchedulerSweep,
} from '@/lib/travel/scheduler'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { data, error } = await supabase
      .from('travel_scheduler_settings')
      .select('*')
      .eq('account_id', accountId)
      .maybeSingle()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({
      settings: data ?? { account_id: accountId, ...DEFAULT_TRAVEL_SCHEDULER_SETTINGS },
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const row = {
      account_id: accountId,
      created_by: userId,
      quote_followup_enabled: Boolean(body.quote_followup_enabled),
      quote_followup_hours: Math.max(1, Number(body.quote_followup_hours) || 6),
      pre_departure_enabled: Boolean(body.pre_departure_enabled),
      pre_departure_hours: Math.max(1, Number(body.pre_departure_hours) || 24),
      post_trip_csat_enabled: Boolean(body.post_trip_csat_enabled),
      post_trip_csat_hours: Math.max(1, Number(body.post_trip_csat_hours) || 24),
      include_negotiation_nudge: body.include_negotiation_nudge !== false,
      google_review_url:
        typeof body.google_review_url === 'string' && body.google_review_url.trim()
          ? body.google_review_url.trim()
          : null,
    }

    const { data, error } = await supabase
      .from('travel_scheduler_settings')
      .upsert(row, { onConflict: 'account_id' })
      .select('*')
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ settings: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Allow Travel Desk agents to manually run due reminders on demand. */
export async function POST() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const result = await runTravelSchedulerSweep(supabase, { accountId })
    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
