import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const convId = new URL(request.url).searchParams.get('conversation_id')
    if (!convId) return NextResponse.json({ error: 'conversation_id required' }, { status: 400 })

    const { data, error } = await supabase
      .from('conversation_notes')
      .select('*')
      .eq('account_id', accountId)
      .eq('conversation_id', convId)
      .order('created_at', { ascending: false })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ notes: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      conversation_id?: string
      note?: string
    } | null
    const convId = body?.conversation_id?.trim()
    const note = body?.note?.trim()
    if (!convId || !note) {
      return NextResponse.json({ error: 'conversation_id and note required' }, { status: 400 })
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('user_id', userId)
      .maybeSingle()

    const { data, error } = await supabase
      .from('conversation_notes')
      .insert({
        account_id: accountId,
        conversation_id: convId,
        author_user_id: userId,
        author_name: profile?.full_name || profile?.email || 'Agent',
        note,
      })
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ note: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
    const { error } = await supabase
      .from('conversation_notes')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
