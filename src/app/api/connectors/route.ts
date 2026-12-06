import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  encryptCrmSecrets,
  isValidCrmCategory,
  isValidCrmProvider,
  sanitizeCrmConnectorForClient,
} from '@/lib/connectors/crm-connectors'
import type { CrmConnectorRow } from '@/lib/connectors/types'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { data, error } = await supabase
      .from('crm_connectors')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({
      connectors: ((data ?? []) as CrmConnectorRow[]).map(sanitizeCrmConnectorForClient),
    })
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
      config?: Record<string, unknown>
      secrets?: Record<string, unknown>
    } | null

    if (!body || !isValidCrmCategory(body.category)) {
      return NextResponse.json({ error: 'Invalid connector category' }, { status: 400 })
    }
    if (!isValidCrmProvider(body.category, body.provider)) {
      return NextResponse.json(
        { error: 'Invalid provider for selected category' },
        { status: 400 },
      )
    }
    const name = body.name?.trim()
    if (!name) {
      return NextResponse.json({ error: 'Connector name is required' }, { status: 400 })
    }

    let { data, error } = await supabase
      .from('crm_connectors')
      .insert({
        account_id: accountId,
        created_by: userId,
        category: body.category,
        provider: body.provider,
        name,
        is_active: body.is_active !== false,
        config: body.config ?? {},
        secrets_encrypted: encryptCrmSecrets(body.secrets),
      })
      .select('*')
      .single()

    // Graceful fallback when live Supabase still has an older crm_connectors_provider_check
    // constraint (before migration 071 is applied): persist as custom_openai while preserving
    // the exact logical_provider inside config.
    if (
      error &&
      body.category === 'llm_fallback' &&
      (error.code === '23514' || error.message?.includes('crm_connectors_provider_check'))
    ) {
      const retry = await supabase
        .from('crm_connectors')
        .insert({
          account_id: accountId,
          created_by: userId,
          category: body.category,
          provider: 'custom_openai',
          name,
          is_active: body.is_active !== false,
          config: { ...(body.config ?? {}), logical_provider: body.provider },
          secrets_encrypted: encryptCrmSecrets(body.secrets),
        })
        .select('*')
        .single()
      data = retry.data
      error = retry.error
    }

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? 'Failed to save connector' },
        { status: 500 },
      )
    }

    return NextResponse.json(
      { connector: sanitizeCrmConnectorForClient(data as CrmConnectorRow) },
      { status: 201 },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}
