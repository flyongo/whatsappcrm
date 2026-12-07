import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')

    const [missionsRes, draftsRes, convsRes] = await Promise.all([
      supabase
        .from('whatsapp_missions')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('whatsapp_mission_drafts')
        .select('*')
        .eq('account_id', accountId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('conversations')
        .select('id, contact:contacts(id, name, phone)')
        .eq('account_id', accountId)
        .order('last_message_at', { ascending: false })
        .limit(30),
    ])

    if (missionsRes.error) {
      return NextResponse.json(
        { error: missionsRes.error.message },
        { status: 500 },
      )
    }

    return NextResponse.json({
      missions: missionsRes.data ?? [],
      drafts: draftsRes.data ?? [],
      conversations: convsRes.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      title?: string
      goal_prompt?: string
      conversation_id?: string | null
      contact_id?: string | null
      follow_up_interval_hours?: number
      max_misses?: number
      require_approval?: boolean
      initial_draft_text?: string
    } | null

    if (!body?.title?.trim() || !body?.goal_prompt?.trim()) {
      return NextResponse.json(
        { error: 'title and goal_prompt are required' },
        { status: 400 },
      )
    }

    const intervalHours = Math.max(
      1,
      Math.min(168, Number(body.follow_up_interval_hours ?? 24) || 24),
    )
    const maxMisses = Math.max(1, Math.min(10, Number(body.max_misses ?? 2) || 2))
    const requireApproval = body.require_approval !== false
    const nextCheckAt = new Date(
      Date.now() + intervalHours * 3600_000,
    ).toISOString()

    const { data: mission, error } = await supabase
      .from('whatsapp_missions')
      .insert({
        account_id: accountId,
        created_by: userId,
        title: body.title.trim(),
        goal_prompt: body.goal_prompt.trim(),
        conversation_id: body.conversation_id || null,
        contact_id: body.contact_id || null,
        status:
          body.initial_draft_text?.trim() && requireApproval
            ? 'needs_approval'
            : 'active',
        follow_up_interval_hours: intervalHours,
        max_misses: maxMisses,
        miss_count: 0,
        require_approval: requireApproval,
        next_check_at: nextCheckAt,
        last_action_summary: 'Mission launched',
      })
      .select('*')
      .single()

    if (error || !mission) {
      return NextResponse.json(
        { error: error?.message || 'Failed to create mission' },
        { status: 500 },
      )
    }

    if (body.initial_draft_text?.trim() && body.conversation_id && requireApproval) {
      await supabase.from('whatsapp_mission_drafts').insert({
        account_id: accountId,
        mission_id: mission.id,
        conversation_id: body.conversation_id,
        draft_text: body.initial_draft_text.trim(),
        status: 'pending',
      })
    }

    return NextResponse.json({ mission }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
