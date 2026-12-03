import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { encrypt } from '@/lib/whatsapp/encryption'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const [channelsRes, leadsRes, waRes, flowsRes] = await Promise.all([
      supabase
        .from('meta_channels')
        .select('id, account_id, channel, display_name, external_account_id, page_id, verify_token, auto_welcome_enabled, auto_welcome_text, default_flow_id, is_active, config, last_webhook_at, created_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('meta_lead_submissions')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('whatsapp_config')
        .select('phone_number_id, waba_id, display_name_status')
        .eq('account_id', accountId)
        .maybeSingle(),
      supabase.from('flows').select('id, name, status').eq('account_id', accountId),
    ])

    if (channelsRes.error) return NextResponse.json({ error: channelsRes.error.message }, { status: 500 })

    return NextResponse.json({
      channels: channelsRes.data ?? [],
      leads: leadsRes.data ?? [],
      whatsapp: waRes.data ?? null,
      flows: flowsRes.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const channel = String(body.channel || '')
    if (!['messenger', 'instagram', 'meta_lead_ads', 'webchat'].includes(channel)) {
      return NextResponse.json({ error: 'Unsupported Meta channel' }, { status: 400 })
    }

    const displayName = String(body.display_name || '').trim()
    const externalAccountId = String(body.external_account_id || '').trim()
    if (!displayName || !externalAccountId) {
      return NextResponse.json({ error: 'display_name and external_account_id are required' }, { status: 400 })
    }

    const rawToken = typeof body.access_token === 'string' ? body.access_token.trim() : ''
    const payload: Record<string, unknown> = {
      account_id: accountId,
      channel,
      display_name: displayName,
      external_account_id: externalAccountId,
      page_id: typeof body.page_id === 'string' ? body.page_id.trim() || externalAccountId : externalAccountId,
      verify_token:
        typeof body.verify_token === 'string' && body.verify_token.trim()
          ? body.verify_token.trim()
          : 'flyongo_meta_verify',
      auto_welcome_enabled: body.auto_welcome_enabled !== false,
      auto_welcome_text:
        typeof body.auto_welcome_text === 'string'
          ? body.auto_welcome_text.trim()
          : 'Hi! Thanks for reaching out to FlyOnGo. How can we help you today?',
      default_flow_id: body.default_flow_id ? String(body.default_flow_id) : null,
      is_active: body.is_active !== false,
      config: (body.config as Record<string, unknown>) ?? {},
    }
    if (rawToken) {
      payload.access_token_enc = encrypt(rawToken)
    }

    const { data, error } = await supabase
      .from('meta_channels')
      .upsert(payload, { onConflict: 'account_id,channel,external_account_id' })
      .select('id, account_id, channel, display_name, external_account_id, page_id, verify_token, auto_welcome_enabled, auto_welcome_text, default_flow_id, is_active, config, last_webhook_at, created_at')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ channel: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
    const { error } = await supabase.from('meta_channels').delete().eq('id', id).eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
