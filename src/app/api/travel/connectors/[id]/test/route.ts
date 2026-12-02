import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  sanitizeConnectorForClient,
  testConnectorConnection,
} from '@/lib/travel/connectors'
import type { TravelConnector } from '@/lib/travel/types'

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('admin')

    const { data: row } = await supabase
      .from('travel_connectors')
      .select('*')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()

    if (!row) {
      return NextResponse.json({ error: 'Connector not found' }, { status: 404 })
    }

    const result = await testConnectorConnection(row as TravelConnector)

    const { data: updated } = await supabase
      .from('travel_connectors')
      .update({
        last_tested_at: new Date().toISOString(),
        last_test_status: result.ok ? 'ok' : 'error',
        last_test_error: result.ok ? null : result.message,
      })
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .single()

    return NextResponse.json({
      ok: result.ok,
      message: result.message,
      connector: updated
        ? sanitizeConnectorForClient(updated as TravelConnector)
        : undefined,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
