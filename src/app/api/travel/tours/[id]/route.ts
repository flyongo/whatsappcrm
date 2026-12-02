import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const patch: Record<string, unknown> = {}
    if (typeof body.title === 'string' && body.title.trim()) {
      patch.title = body.title.trim()
    }
    if (typeof body.destination === 'string' && body.destination.trim()) {
      patch.destination = body.destination.trim()
    }
    if (body.duration_days !== undefined) {
      patch.duration_days = Math.max(1, Number(body.duration_days) || 1)
    }
    if (body.duration_nights !== undefined) {
      patch.duration_nights = Math.max(0, Number(body.duration_nights) || 0)
    }
    if (body.price_amount !== undefined) {
      patch.price_amount = Math.max(0, Number(body.price_amount) || 0)
    }
    if (typeof body.currency === 'string' && body.currency.trim()) {
      patch.currency = body.currency.trim().toUpperCase()
    }
    if (body.short_description !== undefined) {
      patch.short_description =
        typeof body.short_description === 'string'
          ? body.short_description.trim() || null
          : null
    }
    if (body.inclusions !== undefined) {
      patch.inclusions =
        typeof body.inclusions === 'string' ? body.inclusions.trim() || null : null
    }
    if (Array.isArray(body.itinerary)) patch.itinerary = body.itinerary
    if (Array.isArray(body.highlights)) patch.highlights = body.highlights
    if (typeof body.is_active === 'boolean') patch.is_active = body.is_active

    const { data, error } = await supabase
      .from('tour_packages')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .maybeSingle()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    if (!data) {
      return NextResponse.json({ error: 'Tour package not found' }, { status: 404 })
    }
    return NextResponse.json({ package: data })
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
    const { supabase, accountId } = await requireRole('agent')
    const { error } = await supabase
      .from('tour_packages')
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
