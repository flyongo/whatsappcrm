import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { META_API_BASE } from '@/lib/whatsapp/meta-api'

const ALLOWED_CHANNELS = ['messenger', 'instagram', 'meta_lead_ads', 'meta_ads', 'webchat'] as const

function normalizeChannelRow<T extends { channel: string; config?: Record<string, unknown> | null }>(row: T): T {
  const logical = row.config && typeof row.config.logical_channel === 'string' ? row.config.logical_channel : null
  if (logical && ALLOWED_CHANNELS.includes(logical as (typeof ALLOWED_CHANNELS)[number])) {
    return { ...row, channel: logical }
  }
  return row
}

async function verifyMetaGraphEndpoint(args: {
  channel: string
  externalId: string
  accessToken: string
}) {
  const cleanId = args.externalId.trim()
  if (!args.accessToken) {
    return { ok: false, error: 'Access token is required to verify against Meta Graph API' }
  }

  let url = ''
  if (args.channel === 'meta_ads') {
    const actId = cleanId.startsWith('act_') ? cleanId : `act_${cleanId}`
    url = `${META_API_BASE}/${encodeURIComponent(actId)}?fields=id,name,account_status,currency,amount_spent`
  } else if (args.channel === 'instagram') {
    url = `${META_API_BASE}/${encodeURIComponent(cleanId)}?fields=id,username,name,followers_count`
  } else {
    url = `${META_API_BASE}/${encodeURIComponent(cleanId)}?fields=id,name,category`
  }

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${args.accessToken}` },
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
    error?: { message?: string }
  }
  if (!res.ok) {
    return {
      ok: false,
      error: json.error?.message || `Meta Graph HTTP ${res.status}`,
    }
  }
  const label = String(json.username ? `@${json.username}` : json.name || json.id || cleanId)
  return { ok: true, detail: `Verified on Meta Graph: ${label}`, meta: json }
}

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
      channels: (channelsRes.data ?? []).map(normalizeChannelRow),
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

    // Live Meta Graph API verification (either for unsaved form or saved channel id)
    if (body.action === 'test' || body.action === 'subscribe_webhook') {
      let channel = String(body.channel || '')
      let externalId = String(body.external_account_id || '').trim()
      let token = typeof body.access_token === 'string' ? body.access_token.trim() : ''

      if (body.id) {
        const { data: existing } = await supabase
          .from('meta_channels')
          .select('channel, external_account_id, page_id, access_token_enc, config')
          .eq('id', String(body.id))
          .eq('account_id', accountId)
          .maybeSingle()

        if (!existing) return NextResponse.json({ error: 'Channel not found' }, { status: 404 })
        const norm = normalizeChannelRow(existing)
        channel = norm.channel
        externalId = existing.page_id || existing.external_account_id
        if (!token && existing.access_token_enc) {
          token = decrypt(existing.access_token_enc)
        }
      }

      if (body.action === 'subscribe_webhook') {
        if (!externalId || !token) {
          return NextResponse.json({ error: 'Page/Account ID and Access Token are required' }, { status: 400 })
        }
        const subscribedFields =
          channel === 'instagram'
            ? 'messages,messaging_postbacks,comments'
            : 'messages,messaging_postbacks,leadgen,feed'
        const subRes = await fetch(
          `${META_API_BASE}/${encodeURIComponent(externalId)}/subscribed_apps?subscribed_fields=${encodeURIComponent(subscribedFields)}`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          },
        )
        const subJson = (await subRes.json().catch(() => ({}))) as { success?: boolean; error?: { message?: string } }
        if (!subRes.ok || subJson.success === false) {
          return NextResponse.json(
            { ok: false, error: subJson.error?.message || `Webhook subscribe failed (${subRes.status})` },
            { status: 400 },
          )
        }
        return NextResponse.json({
          ok: true,
          detail: `Subscribed Meta webhook fields (${subscribedFields}) for ${externalId}`,
        })
      }

      const verified = await verifyMetaGraphEndpoint({ channel, externalId, accessToken: token })
      return NextResponse.json(verified, { status: verified.ok ? 200 : 400 })
    }

    const channel = String(body.channel || '')
    if (!ALLOWED_CHANNELS.includes(channel as (typeof ALLOWED_CHANNELS)[number])) {
      return NextResponse.json({ error: 'Unsupported Meta channel' }, { status: 400 })
    }

    const displayName = String(body.display_name || '').trim()
    const externalAccountId = String(body.external_account_id || '').trim()
    if (!displayName || !externalAccountId) {
      return NextResponse.json({ error: 'display_name and external_account_id are required' }, { status: 400 })
    }

    const rawToken = typeof body.access_token === 'string' ? body.access_token.trim() : ''
    const baseConfig = (body.config as Record<string, unknown>) ?? {}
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
      config: baseConfig,
    }
    if (rawToken) {
      payload.access_token_enc = encrypt(rawToken)
    }

    let { data, error } = await supabase
      .from('meta_channels')
      .upsert(payload, { onConflict: 'account_id,channel,external_account_id' })
      .select('id, account_id, channel, display_name, external_account_id, page_id, verify_token, auto_welcome_enabled, auto_welcome_text, default_flow_id, is_active, config, last_webhook_at, created_at')
      .single()

    // Graceful fallback if live Supabase still has migration 070 constraint before 072 is applied
    if (
      error &&
      channel === 'meta_ads' &&
      (error.code === '23514' || error.message?.includes('meta_channels_channel_check'))
    ) {
      const retry = await supabase
        .from('meta_channels')
        .upsert(
          {
            ...payload,
            channel: 'meta_lead_ads',
            config: { ...baseConfig, logical_channel: 'meta_ads' },
          },
          { onConflict: 'account_id,channel,external_account_id' },
        )
        .select('id, account_id, channel, display_name, external_account_id, page_id, verify_token, auto_welcome_enabled, auto_welcome_text, default_flow_id, is_active, config, last_webhook_at, created_at')
        .single()
      data = retry.data
      error = retry.error
    }

    if (error || !data) return NextResponse.json({ error: error?.message ?? 'Failed to save Meta channel' }, { status: 500 })
    return NextResponse.json({ channel: normalizeChannelRow(data) }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const id = body?.id ? String(body.id) : ''
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    if (typeof body?.is_active === 'boolean') patch.is_active = body.is_active
    if (typeof body?.auto_welcome_enabled === 'boolean') patch.auto_welcome_enabled = body.auto_welcome_enabled
    if (typeof body?.auto_welcome_text === 'string') patch.auto_welcome_text = body.auto_welcome_text.trim()
    if (typeof body?.display_name === 'string' && body.display_name.trim()) {
      patch.display_name = body.display_name.trim()
    }
    if ('default_flow_id' in (body ?? {})) {
      patch.default_flow_id = body?.default_flow_id ? String(body.default_flow_id) : null
    }

    const { data, error } = await supabase
      .from('meta_channels')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('id, account_id, channel, display_name, external_account_id, page_id, verify_token, auto_welcome_enabled, auto_welcome_text, default_flow_id, is_active, config, last_webhook_at, created_at')
      .single()

    if (error || !data) return NextResponse.json({ error: error?.message ?? 'Update failed' }, { status: 500 })
    return NextResponse.json({ channel: normalizeChannelRow(data) })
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
