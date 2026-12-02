import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim()
    if (typeof body.is_active === 'boolean') patch.is_active = body.is_active
    if (body.priority !== undefined) patch.priority = Number(body.priority) || 100
    if (typeof body.route_pattern === 'string') {
      patch.route_pattern = body.route_pattern.trim().toUpperCase() || '*'
    }
    if (Array.isArray(body.airline_codes)) {
      patch.airline_codes = body.airline_codes
        .map((c) => String(c).trim().toUpperCase())
        .filter(Boolean)
    }
    if (body.quoted_markup_percent !== undefined) {
      patch.quoted_markup_percent = Number(body.quoted_markup_percent) || 0
    }
    if (body.quoted_markup_fixed !== undefined) {
      patch.quoted_markup_fixed = Number(body.quoted_markup_fixed) || 0
    }
    if (body.negotiated_markup_percent !== undefined) {
      patch.negotiated_markup_percent = Number(body.negotiated_markup_percent) || 0
    }
    if (body.negotiated_markup_fixed !== undefined) {
      patch.negotiated_markup_fixed = Number(body.negotiated_markup_fixed) || 0
    }
    if (body.min_profit_floor !== undefined) {
      patch.min_profit_floor = Number(body.min_profit_floor) || 0
    }
    if (typeof body.negotiation_mode === 'string') {
      patch.negotiation_mode = body.negotiation_mode
    }

    const { data, error } = await supabase
      .from('travel_fare_rules')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .maybeSingle()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Fare rule not found' }, { status: 404 })
    return NextResponse.json({ rule: data })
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
      .from('travel_fare_rules')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ deleted: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
