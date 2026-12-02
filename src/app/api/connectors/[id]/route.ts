import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  decryptCrmSecrets,
  encryptCrmSecrets,
  sanitizeCrmConnectorForClient,
} from '@/lib/connectors/crm-connectors'
import type { CrmConnectorRow } from '@/lib/connectors/types'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      name?: string
      is_active?: boolean
      config?: Record<string, unknown>
      secrets?: Record<string, unknown>
    } | null

    const { data: existing, error: loadErr } = await supabase
      .from('crm_connectors')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()

    if (loadErr || !existing) {
      return NextResponse.json({ error: 'Connector not found' }, { status: 404 })
    }

    const patch: Record<string, unknown> = {}
    if (body?.name !== undefined && body.name.trim()) patch.name = body.name.trim()
    if (body?.is_active !== undefined) patch.is_active = Boolean(body.is_active)
    if (body?.config !== undefined) patch.config = body.config
    if (body?.secrets !== undefined) {
      const merged = {
        ...decryptCrmSecrets(existing as CrmConnectorRow),
        ...Object.fromEntries(
          Object.entries(body.secrets).filter(
            ([, v]) => typeof v === 'string' && v.trim(),
          ),
        ),
      }
      patch.secrets_encrypted = encryptCrmSecrets(merged)
    }

    const { data: updated, error: updErr } = await supabase
      .from('crm_connectors')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .single()

    if (updErr || !updated) {
      return NextResponse.json(
        { error: updErr?.message ?? 'Update failed' },
        { status: 500 },
      )
    }

    return NextResponse.json({
      connector: sanitizeCrmConnectorForClient(updated as CrmConnectorRow),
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
      .from('crm_connectors')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
