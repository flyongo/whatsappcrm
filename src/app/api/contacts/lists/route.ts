import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data: lists, error } = await supabase
      .from('contact_lists')
      .select('*, contact_list_members(count)')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const formatted = (lists ?? []).map((row) => {
      const counts = (row as { contact_list_members?: Array<{ count: number }> }).contact_list_members
      return {
        id: row.id,
        account_id: row.account_id,
        name: row.name,
        description: row.description,
        created_at: row.created_at,
        member_count: counts?.[0]?.count ?? 0,
      }
    })
    return NextResponse.json({ lists: formatted })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      name?: string
      description?: string | null
      contactIds?: string[]
    } | null

    const name = body?.name?.trim() ?? ''
    if (!name) return NextResponse.json({ error: 'List name is required' }, { status: 400 })

    const { data: list, error } = await supabase
      .from('contact_lists')
      .insert({
        account_id: accountId,
        created_by: userId,
        name,
        description: body?.description?.trim() || null,
      })
      .select()
      .single()

    if (error || !list) {
      return NextResponse.json({ error: error?.message ?? 'Failed to create list' }, { status: 500 })
    }

    if (Array.isArray(body?.contactIds) && body.contactIds.length > 0) {
      const members = body.contactIds.map((cid) => ({ list_id: list.id, contact_id: cid }))
      for (let i = 0; i < members.length; i += 500) {
        const { error: memberError } = await supabase
          .from('contact_list_members')
          .upsert(members.slice(i, i + 500), {
            onConflict: 'list_id,contact_id',
            ignoreDuplicates: true,
          })
        if (memberError) {
          return NextResponse.json({ error: memberError.message }, { status: 500 })
        }
      }
    }

    return NextResponse.json({ list }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      listId?: string
      contactIds?: string[]
    } | null

    if (!body?.listId || !Array.isArray(body.contactIds) || body.contactIds.length === 0) {
      return NextResponse.json({ error: 'listId and contactIds are required' }, { status: 400 })
    }

    const { data: owned } = await supabase
      .from('contact_lists')
      .select('id')
      .eq('id', body.listId)
      .eq('account_id', accountId)
      .maybeSingle()

    if (!owned) return NextResponse.json({ error: 'List not found' }, { status: 404 })

    const rows = body.contactIds.map((cid) => ({ list_id: body.listId!, contact_id: cid }))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase
        .from('contact_list_members')
        .upsert(rows.slice(i, i + 500), {
          onConflict: 'list_id,contact_id',
          ignoreDuplicates: true,
        })
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ added: rows.length })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })

    const { error } = await supabase
      .from('contact_lists')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
