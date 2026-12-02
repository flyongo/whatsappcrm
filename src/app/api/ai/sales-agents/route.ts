import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import type { AiSalesAgentRole, AiSalesAgentTone, QualificationFieldSpec } from '@/lib/connectors/types'

const VALID_ROLES: readonly AiSalesAgentRole[] = [
  'sales_qualifier',
  'travel_concierge',
  'support_resolver',
  'cart_booking_recovery',
  'appointment_scheduler',
]

const VALID_TONES: readonly AiSalesAgentTone[] = [
  'professional',
  'friendly',
  'luxury_concierge',
  'multilingual_indian',
]

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { data, error } = await supabase
      .from('ai_sales_agents')
      .select('*')
      .eq('account_id', accountId)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false })

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ agents: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      name?: string
      role_type?: string
      is_active?: boolean
      is_default?: boolean
      goal_prompt?: string
      tone?: string
      qualification_fields?: QualificationFieldSpec[]
      allowed_tools?: string[]
      hot_lead_threshold?: number
      auto_sync_crm?: boolean
      auto_create_deal?: boolean
    } | null

    const name = body?.name?.trim()
    if (!name) {
      return NextResponse.json({ error: 'Agent name is required' }, { status: 400 })
    }

    const roleType: AiSalesAgentRole = VALID_ROLES.includes(body?.role_type as AiSalesAgentRole)
      ? (body!.role_type as AiSalesAgentRole)
      : 'sales_qualifier'
    const tone: AiSalesAgentTone = VALID_TONES.includes(body?.tone as AiSalesAgentTone)
      ? (body!.tone as AiSalesAgentTone)
      : 'multilingual_indian'

    if (body?.is_default) {
      await supabase
        .from('ai_sales_agents')
        .update({ is_default: false })
        .eq('account_id', accountId)
    }

    const { data, error } = await supabase
      .from('ai_sales_agents')
      .insert({
        account_id: accountId,
        created_by: userId,
        name,
        role_type: roleType,
        is_active: body?.is_active !== false,
        is_default: body?.is_default === true,
        goal_prompt:
          body?.goal_prompt?.trim() ||
          'Qualify travel intent, search best fares/packages, share instant quotes in the customer language, and close with payment links.',
        tone,
        qualification_fields: Array.isArray(body?.qualification_fields)
          ? body.qualification_fields
          : [
              { key: 'origin', label: 'Origin City / Airport', required: true },
              { key: 'destination', label: 'Destination', required: true },
              { key: 'travel_date', label: 'Travel Date', required: true },
              { key: 'passengers', label: 'Passengers', required: true },
              { key: 'budget', label: 'Budget Range', required: false },
            ],
        allowed_tools: Array.isArray(body?.allowed_tools)
          ? body.allowed_tools
          : ['qualify_lead', 'flight_search', 'negotiate_fare', 'tour_catalog', 'search_web'],
        hot_lead_threshold: Math.max(
          10,
          Math.min(100, Number(body?.hot_lead_threshold ?? 70) || 70),
        ),
        auto_sync_crm: body?.auto_sync_crm !== false,
        auto_create_deal: body?.auto_create_deal === true,
      })
      .select('*')
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? 'Failed to create sales agent' },
        { status: 500 },
      )
    }

    return NextResponse.json({ agent: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
