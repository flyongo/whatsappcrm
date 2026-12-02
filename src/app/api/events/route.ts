import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { trackCustomEvent } from '@/lib/events/engine'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const [defsRes, logsRes, flowsRes, broadcastsRes] = await Promise.all([
      supabase
        .from('custom_events')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('custom_event_logs')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.from('flows').select('id, name, status').eq('account_id', accountId),
      supabase.from('broadcasts').select('id, name, status').eq('account_id', accountId),
    ])

    if (defsRes.error) return NextResponse.json({ error: defsRes.error.message }, { status: 500 })
    return NextResponse.json({
      events: defsRes.data ?? [],
      logs: logsRes.data ?? [],
      flows: flowsRes.data ?? [],
      broadcasts: broadcastsRes.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    if (body.action === 'track') {
      const eventKey = String(body.event_key || '').trim()
      if (!eventKey) return NextResponse.json({ error: 'event_key required' }, { status: 400 })
      const res = await trackCustomEvent({
        admin: supabase,
        accountId,
        contactId: body.contact_id ? String(body.contact_id) : null,
        eventKey,
        payload: (body.payload as Record<string, unknown>) ?? {},
        source: 'crm_manual',
      })
      return NextResponse.json({ ok: true, ...res })
    }

    const eventKey = String(body.event_key || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_.-]+/g, '_')
    const label = String(body.label || eventKey).trim()
    if (!eventKey || !label) {
      return NextResponse.json({ error: 'event_key and label required' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('custom_events')
      .upsert(
        {
          account_id: accountId,
          event_key: eventKey,
          label,
          description: typeof body.description === 'string' ? body.description.trim() || null : null,
          schema_fields: Array.isArray(body.schema_fields) ? body.schema_fields : [],
          trigger_flow_id: body.trigger_flow_id ? String(body.trigger_flow_id) : null,
          trigger_campaign_id: body.trigger_campaign_id ? String(body.trigger_campaign_id) : null,
        },
        { onConflict: 'account_id,event_key' },
      )
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ event: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
    const { error } = await supabase.from('custom_events').delete().eq('id', id).eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
