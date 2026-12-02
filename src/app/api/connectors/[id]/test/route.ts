import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  sanitizeCrmConnectorForClient,
  testCrmConnectorConnection,
} from '@/lib/connectors/crm-connectors'
import type { CrmConnectorRow } from '@/lib/connectors/types'

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')

    const { data: existing, error: loadErr } = await supabase
      .from('crm_connectors')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()

    if (loadErr || !existing) {
      return NextResponse.json({ error: 'Connector not found' }, { status: 404 })
    }

    const result = await testCrmConnectorConnection(existing as CrmConnectorRow)
    const nowIso = new Date().toISOString()

    const { data: updated } = await supabase
      .from('crm_connectors')
      .update({
        last_tested_at: nowIso,
        last_test_status: result.ok ? 'ok' : 'error',
        last_test_error: result.ok ? null : result.error ?? 'Unknown test failure',
      })
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .single()

    return NextResponse.json({
      ok: result.ok,
      detail: result.detail,
      error: result.error,
      connector: updated
        ? sanitizeCrmConnectorForClient(updated as CrmConnectorRow)
        : null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
