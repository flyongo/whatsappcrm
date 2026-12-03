import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('viewer')
    const url = new URL(request.url)
    const scope = url.searchParams.get('scope')
    const status = url.searchParams.get('status')

    let q = supabase
      .from('crm_tasks')
      .select('*, contact:contacts(id, name, phone)')
      .eq('account_id', accountId)
      .order('due_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(250)

    if (scope === 'mine') q = q.eq('assigned_to', userId)
    if (status && status !== 'all') q = q.eq('status', status)

    const [tasksRes, membersRes, contactsRes] = await Promise.all([
      q,
      supabase
        .from('profiles')
        .select('id, user_id, full_name, email, account_role')
        .eq('account_id', accountId),
      supabase
        .from('contacts')
        .select('id, name, phone')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(100),
    ])

    if (tasksRes.error) return NextResponse.json({ error: tasksRes.error.message }, { status: 500 })

    return NextResponse.json({
      tasks: tasksRes.data ?? [],
      members: membersRes.data ?? [],
      contacts: contactsRes.data ?? [],
      currentUserId: userId,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const title = typeof body?.title === 'string' ? body.title.trim() : ''
    if (!title) return NextResponse.json({ error: 'Task title is required' }, { status: 400 })

    const { data, error } = await supabase
      .from('crm_tasks')
      .insert({
        account_id: accountId,
        created_by: userId,
        assigned_to: body?.assigned_to ? String(body.assigned_to) : userId,
        contact_id: body?.contact_id ? String(body.contact_id) : null,
        deal_id: body?.deal_id ? String(body.deal_id) : null,
        conversation_id: body?.conversation_id ? String(body.conversation_id) : null,
        title,
        description: typeof body?.description === 'string' ? body.description.trim() || null : null,
        due_at: typeof body?.due_at === 'string' && body.due_at ? body.due_at : null,
        priority: body?.priority || 'medium',
        status: body?.status || 'todo',
      })
      .select('*, contact:contacts(id, name, phone)')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ task: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body?.id) return NextResponse.json({ error: 'Task id required' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    if (typeof body.title === 'string') patch.title = body.title.trim()
    if (typeof body.description === 'string') patch.description = body.description.trim() || null
    if (body.priority) patch.priority = body.priority
    if (body.assigned_to !== undefined) patch.assigned_to = body.assigned_to || null
    if (body.due_at !== undefined) patch.due_at = body.due_at || null
    if (body.status) {
      patch.status = body.status
      patch.completed_at = body.status === 'completed' ? new Date().toISOString() : null
    }

    const { data, error } = await supabase
      .from('crm_tasks')
      .update(patch)
      .eq('id', String(body.id))
      .eq('account_id', accountId)
      .select('*, contact:contacts(id, name, phone)')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ task: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const url = new URL(request.url)
    const id = url.searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

    const { error } = await supabase.from('crm_tasks').delete().eq('id', id).eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
