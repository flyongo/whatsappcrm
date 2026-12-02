import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  encryptConnectorSecrets,
  isValidConnectorCategory,
  isValidProviderForCategory,
  sanitizeConnectorForClient,
} from '@/lib/travel/connectors'
import type { TravelConnector, TravelConnectorSecrets } from '@/lib/travel/types'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('travel_connectors')
      .select('*')
      .eq('account_id', accountId)
      .order('category', { ascending: true })
      .order('created_at', { ascending: false })
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    const connectors = ((data ?? []) as TravelConnector[]).map(
      sanitizeConnectorForClient,
    )
    return NextResponse.json({ connectors })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      category?: string
      provider?: string
      name?: string
      is_active?: boolean
      is_default?: boolean
      config?: Record<string, unknown>
      secrets?: TravelConnectorSecrets
    } | null

    if (!body || !isValidConnectorCategory(body.category)) {
      return NextResponse.json(
        { error: 'Invalid connector category (expected flight_api or payment_gateway)' },
        { status: 400 },
      )
    }
    if (!isValidProviderForCategory(body.category, body.provider)) {
      return NextResponse.json(
        { error: 'Invalid provider for the selected connector category' },
        { status: 400 },
      )
    }
    const name = body.name?.trim()
    if (!name) {
      return NextResponse.json(
        { error: 'Connector name is required' },
        { status: 400 },
      )
    }

    const isActive = body.is_active !== false
    const isDefault = Boolean(body.is_default) && isActive

    if (isDefault) {
      await supabase
        .from('travel_connectors')
        .update({ is_default: false })
        .eq('account_id', accountId)
        .eq('category', body.category)
        .eq('is_default', true)
    }

    const { data, error } = await supabase
      .from('travel_connectors')
      .insert({
        account_id: accountId,
        created_by: userId,
        category: body.category,
        provider: body.provider,
        name,
        is_active: isActive,
        is_default: isDefault,
        config: body.config && typeof body.config === 'object' ? body.config : {},
        secrets_encrypted: encryptConnectorSecrets(body.secrets),
      })
      .select('*')
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to create connector' },
        { status: 500 },
      )
    }

    return NextResponse.json(
      { connector: sanitizeConnectorForClient(data as TravelConnector) },
      { status: 201 },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}
