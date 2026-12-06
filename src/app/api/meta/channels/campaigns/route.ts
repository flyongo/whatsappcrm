import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { META_API_BASE } from '@/lib/whatsapp/meta-api'

/**
 * GET /api/meta/channels/campaigns?channelId=...
 * Pulls live Meta Marketing API campaigns + 30d insights for a connected Meta Ads account.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const channelId = new URL(request.url).searchParams.get('channelId')

    let query = supabase
      .from('meta_channels')
      .select('id, display_name, channel, external_account_id, access_token_enc, config')
      .eq('account_id', accountId)
      .eq('is_active', true)

    if (channelId) {
      query = query.eq('id', channelId)
    }

    const { data: rows, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const adAccount = (rows ?? []).find((r) => {
      const cfg = (r.config ?? {}) as { logical_channel?: string }
      return r.channel === 'meta_ads' || cfg.logical_channel === 'meta_ads'
    })

    if (!adAccount) {
      return NextResponse.json({ connected: false, campaigns: [] })
    }
    if (!adAccount.access_token_enc) {
      return NextResponse.json({ error: 'Meta Ads account is missing an access token' }, { status: 400 })
    }

    const token = decrypt(adAccount.access_token_enc)
    const rawId = adAccount.external_account_id.trim()
    const actId = rawId.startsWith('act_') ? rawId : `act_${rawId}`

    const fields =
      'id,name,status,effective_status,objective,daily_budget,lifetime_budget,insights.date_preset(last_30d){impressions,clicks,spend,cpc,ctr,actions}'
    const res = await fetch(
      `${META_API_BASE}/${encodeURIComponent(actId)}/campaigns?fields=${encodeURIComponent(fields)}&limit=25`,
      { headers: { Authorization: `Bearer ${token}` } },
    )
    const json = (await res.json().catch(() => ({}))) as {
      data?: unknown[]
      error?: { message?: string }
    }

    if (!res.ok) {
      return NextResponse.json(
        { error: json.error?.message || `Meta Marketing API HTTP ${res.status}` },
        { status: 400 },
      )
    }

    return NextResponse.json({
      connected: true,
      accountName: adAccount.display_name,
      actId,
      campaigns: json.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
