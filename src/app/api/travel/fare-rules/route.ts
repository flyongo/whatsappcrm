import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('travel_fare_rules')
      .select('*')
      .eq('account_id', accountId)
      .order('priority', { ascending: true })
      .order('created_at', { ascending: false })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ rules: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      name?: string
      is_active?: boolean
      priority?: number
      route_pattern?: string
      route_scope?: 'all' | 'domestic' | 'international'
      airline_codes?: string[]
      quoted_markup_percent?: number
      quoted_markup_fixed?: number
      negotiated_markup_percent?: number
      negotiated_markup_fixed?: number
      min_profit_floor?: number
      negotiation_mode?:
        | 'lowest_net_across_apis'
        | 'travelogy_net_only'
        | 'discount_from_quote'
      domestic_adult_platform_fee?: number
      domestic_child_platform_fee?: number
      domestic_infant_platform_fee?: number
      international_adult_platform_fee?: number
      international_child_platform_fee?: number
      international_infant_platform_fee?: number
      platform_fee_mode?: 'full' | 'percentage' | 'custom_amount' | 'waive'
      platform_fee_percent?: number
      custom_adult_platform_fee?: number
      custom_child_platform_fee?: number
      custom_infant_platform_fee?: number
    } | null

    if (!body?.name?.trim()) {
      return NextResponse.json({ error: 'Rule name is required' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('travel_fare_rules')
      .insert({
        account_id: accountId,
        created_by: userId,
        name: body.name.trim(),
        is_active: body.is_active !== false,
        priority: Number(body.priority ?? 100) || 100,
        route_pattern: body.route_pattern?.trim().toUpperCase() || '*',
        route_scope: body.route_scope || 'all',
        airline_codes: Array.isArray(body.airline_codes)
          ? body.airline_codes.map((c) => c.trim().toUpperCase()).filter(Boolean)
          : [],
        quoted_markup_percent: Number(body.quoted_markup_percent ?? 0) || 0,
        quoted_markup_fixed: Number(body.quoted_markup_fixed ?? 0) || 0,
        negotiated_markup_percent: Number(body.negotiated_markup_percent ?? 2) || 0,
        negotiated_markup_fixed: Number(body.negotiated_markup_fixed ?? 150) || 0,
        min_profit_floor: Number(body.min_profit_floor ?? 100) || 0,
        negotiation_mode: body.negotiation_mode || 'lowest_net_across_apis',
        domestic_adult_platform_fee: Number(body.domestic_adult_platform_fee ?? 599),
        domestic_child_platform_fee: Number(body.domestic_child_platform_fee ?? 599),
        domestic_infant_platform_fee: Number(body.domestic_infant_platform_fee ?? 199),
        international_adult_platform_fee: Number(body.international_adult_platform_fee ?? 799),
        international_child_platform_fee: Number(body.international_child_platform_fee ?? 799),
        international_infant_platform_fee: Number(body.international_infant_platform_fee ?? 799),
        platform_fee_mode: body.platform_fee_mode || 'full',
        platform_fee_percent: Number(body.platform_fee_percent ?? 100),
        custom_adult_platform_fee: Number(body.custom_adult_platform_fee ?? 0) || 0,
        custom_child_platform_fee: Number(body.custom_child_platform_fee ?? 0) || 0,
        custom_infant_platform_fee: Number(body.custom_infant_platform_fee ?? 0) || 0,
      })
      .select('*')
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to create fare rule' },
        { status: 500 },
      )
    }
    return NextResponse.json({ rule: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
