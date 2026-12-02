import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  decryptConnectorSecrets,
  encryptConnectorSecrets,
  sanitizeConnectorForClient,
} from '@/lib/travel/connectors'
import type { TravelConnector, TravelConnectorSecrets } from '@/lib/travel/types'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')

    const { data: existing } = await supabase
      .from('travel_connectors')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()

    if (!existing) {
      return NextResponse.json({ error: 'Connector not found' }, { status: 404 })
    }
    const cur = existing as TravelConnector

    const body = (await request.json().catch(() => null)) as {
      name?: string
      is_active?: boolean
      is_default?: boolean
      config?: Record<string, unknown>
      secrets?: TravelConnectorSecrets
    } | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const nextActive =
      body.is_active !== undefined ? Boolean(body.is_active) : cur.is_active
    const nextDefault =
      body.is_default !== undefined
        ? Boolean(body.is_default) && nextActive
        : cur.is_default && nextActive

    if (nextDefault && !cur.is_default) {
      await supabase
        .from('travel_connectors')
        .update({ is_default: false })
        .eq('account_id', accountId)
        .eq('category', cur.category)
        .eq('is_default', true)
        .neq('id', id)
    }

    let nextSecretsEncrypted = cur.secrets_encrypted
    if (body.secrets && typeof body.secrets === 'object') {
      const merged: TravelConnectorSecrets = {
        ...decryptConnectorSecrets(cur),
        ...body.secrets,
      }
      nextSecretsEncrypted = encryptConnectorSecrets(merged)
    }

    const { data, error } = await supabase
      .from('travel_connectors')
      .update({
        name: body.name !== undefined ? body.name.trim() || cur.name : cur.name,
        is_active: nextActive,
        is_default: nextDefault,
        config:
          body.config && typeof body.config === 'object'
            ? { ...(cur.config ?? {}), ...body.config }
            : cur.config,
        secrets_encrypted: nextSecretsEncrypted,
      })
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to update connector' },
        { status: 500 },
      )
    }

    return NextResponse.json({
      connector: sanitizeConnectorForClient(data as TravelConnector),
    })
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
      .from('travel_connectors')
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
