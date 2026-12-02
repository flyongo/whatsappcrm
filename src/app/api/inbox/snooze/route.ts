import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      conversation_id?: string
      snoozed_until?: string | null
    } | null
    if (!body?.conversation_id) {
      return NextResponse.json({ error: 'conversation_id required' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('conversations')
      .update({ snoozed_until: body.snoozed_until ?? null })
      .eq('id', body.conversation_id)
      .eq('account_id', accountId)
      .select('id, snoozed_until')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ conversation: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
