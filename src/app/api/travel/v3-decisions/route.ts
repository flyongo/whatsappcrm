import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

type WorkflowType = 'quote_recovery' | 'trip_radar' | 'money_to_ticket'
type CaseState =
  | 'DRAFT'
  | 'APPROVED'
  | 'DISPATCHING'
  | 'PENDING_UNKNOWN'
  | 'VERIFIED'
  | 'DENIED'
  | 'CANCELLED'

const VALID_WORKFLOWS = new Set<WorkflowType>(['quote_recovery', 'trip_radar', 'money_to_ticket'])
const VALID_STATES = new Set<CaseState>([
  'DRAFT',
  'APPROVED',
  'DISPATCHING',
  'PENDING_UNKNOWN',
  'VERIFIED',
  'DENIED',
  'CANCELLED',
])

/**
 * GET /api/travel/v3-decisions
 * Lists V3 decision cases (Quote Recovery, Trip Radar, Money-to-Ticket).
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const workflow = new URL(request.url).searchParams.get('workflow')

    let query = supabase
      .from('v3_decision_cases')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(100)

    if (workflow && VALID_WORKFLOWS.has(workflow as WorkflowType)) {
      query = query.eq('workflow_type', workflow)
    }

    const { data, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ cases: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/travel/v3-decisions
 * Idempotent V3 decision proposal creator & state transition handler.
 * Enforces:
 * - DEL / DXN / HDO are never silently swapped
 * - "paid" (payment_state='captured') is kept separate from "ticketed" (ticket_state)
 * - Duplicate idempotency_key returns existing case without creating duplicates
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    if (body.action === 'transition' && body.id && body.state) {
      const nextState = String(body.state) as CaseState
      if (!VALID_STATES.has(nextState)) {
        return NextResponse.json({ error: 'Invalid V3 decision state' }, { status: 400 })
      }
      const patch: Record<string, unknown> = { state: nextState, updated_at: new Date().toISOString() }
      if (typeof body.payment_state === 'string') patch.payment_state = body.payment_state
      if (typeof body.ticket_state === 'string') patch.ticket_state = body.ticket_state

      const { data, error } = await supabase
        .from('v3_decision_cases')
        .update(patch)
        .eq('id', String(body.id))
        .eq('account_id', accountId)
        .select('*')
        .single()

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ case: data })
    }

    const workflow = String(body.workflow_type || '') as WorkflowType
    if (!VALID_WORKFLOWS.has(workflow)) {
      return NextResponse.json({ error: 'Invalid workflow_type' }, { status: 400 })
    }

    const idempotencyKey = String(body.idempotency_key || '').trim()
    if (!idempotencyKey) {
      return NextResponse.json({ error: 'idempotency_key is required' }, { status: 400 })
    }

    const { data: existing } = await supabase
      .from('v3_decision_cases')
      .select('*')
      .eq('account_id', accountId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle()

    if (existing) {
      return NextResponse.json({ case: existing, deduplicated: true })
    }

    const { data, error } = await supabase
      .from('v3_decision_cases')
      .insert({
        account_id: accountId,
        contact_id: body.contact_id ? String(body.contact_id) : null,
        conversation_id: body.conversation_id ? String(body.conversation_id) : null,
        workflow_type: workflow,
        state: 'DRAFT',
        payment_state: typeof body.payment_state === 'string' ? body.payment_state : 'unpaid',
        ticket_state: typeof body.ticket_state === 'string' ? body.ticket_state : 'unissued',
        idempotency_key: idempotencyKey,
        quote_hash: body.quote_hash ? String(body.quote_hash) : null,
        route_code: body.route_code ? String(body.route_code) : null,
        airport_origin: body.airport_origin ? String(body.airport_origin).toUpperCase() : null,
        airport_destination: body.airport_destination
          ? String(body.airport_destination).toUpperCase()
          : null,
        amount_inr: typeof body.amount_inr === 'number' ? body.amount_inr : null,
        owner_user_id: userId,
        evidence: (body.evidence as Record<string, unknown>) ?? {},
        expires_at: body.expires_at ? String(body.expires_at) : null,
      })
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ case: data, deduplicated: false }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
