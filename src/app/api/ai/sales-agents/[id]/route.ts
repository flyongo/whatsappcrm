import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
    }

    if (body.is_default === true) {
      await supabase
        .from('ai_sales_agents')
        .update({ is_default: false })
        .eq('account_id', accountId)
    }

    const patch: Record<string, unknown> = {}
    if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim()
    if (typeof body.role_type === 'string') patch.role_type = body.role_type
    if (typeof body.is_active === 'boolean') patch.is_active = body.is_active
    if (typeof body.is_default === 'boolean') patch.is_default = body.is_default
    if (typeof body.goal_prompt === 'string') patch.goal_prompt = body.goal_prompt
    if (typeof body.tone === 'string') patch.tone = body.tone
    if (Array.isArray(body.qualification_fields)) {
      patch.qualification_fields = body.qualification_fields
    }
    if (Array.isArray(body.allowed_tools)) patch.allowed_tools = body.allowed_tools
    if (typeof body.hot_lead_threshold === 'number') {
      patch.hot_lead_threshold = Math.max(10, Math.min(100, body.hot_lead_threshold))
    }
    if (typeof body.auto_sync_crm === 'boolean') patch.auto_sync_crm = body.auto_sync_crm
    if (typeof body.auto_create_deal === 'boolean') {
      patch.auto_create_deal = body.auto_create_deal
    }

    const { data, error } = await supabase
      .from('ai_sales_agents')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? 'Sales agent not found' },
        { status: 404 },
      )
    }

    return NextResponse.json({ agent: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')
    const { error } = await supabase
      .from('ai_sales_agents')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ deleted: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
