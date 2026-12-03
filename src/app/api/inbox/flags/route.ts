import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      conversation_id?: string
      is_favorite?: boolean
      is_blocked?: boolean
    } | null
    if (!body?.conversation_id) {
      return NextResponse.json({ error: 'conversation_id required' }, { status: 400 })
    }

    const patch: Record<string, unknown> = {}
    if (typeof body.is_favorite === 'boolean') patch.is_favorite = body.is_favorite
    if (typeof body.is_blocked === 'boolean') patch.is_blocked = body.is_blocked

    const { data, error } = await supabase
      .from('conversations')
      .update(patch)
      .eq('id', body.conversation_id)
      .eq('account_id', accountId)
      .select('id, is_favorite, is_blocked')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ conversation: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
