import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  normalizeCampaignSettings,
  normalizeChatSettings,
  normalizeOptinSettings,
  normalizeWaPayConfig,
} from '@/lib/settings/workspace-settings'

export async function GET() {
  try {
    const { supabase, accountId, role } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('accounts')
      .select('optin_settings, chat_settings, campaign_settings, wa_pay_config, default_currency, default_timezone, default_country_code')
      .eq('id', accountId)
      .maybeSingle()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({
      role,
      optin_settings: normalizeOptinSettings(data?.optin_settings),
      chat_settings: normalizeChatSettings(data?.chat_settings),
      campaign_settings: normalizeCampaignSettings(data?.campaign_settings),
      wa_pay_config: normalizeWaPayConfig(data?.wa_pay_config),
      default_currency: data?.default_currency ?? 'INR',
      default_timezone: data?.default_timezone ?? 'Asia/Kolkata',
      default_country_code: data?.default_country_code ?? '91',
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const update: Record<string, unknown> = {}
    if ('optin_settings' in body) {
      update.optin_settings = normalizeOptinSettings(body.optin_settings)
    }
    if ('chat_settings' in body) {
      update.chat_settings = normalizeChatSettings(body.chat_settings)
    }
    if ('campaign_settings' in body) {
      update.campaign_settings = normalizeCampaignSettings(body.campaign_settings)
    }
    if ('wa_pay_config' in body) {
      update.wa_pay_config = normalizeWaPayConfig(body.wa_pay_config)
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'No settings fields supplied' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('accounts')
      .update(update)
      .eq('id', accountId)
      .select('optin_settings, chat_settings, campaign_settings, wa_pay_config')
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({
      optin_settings: normalizeOptinSettings(data?.optin_settings),
      chat_settings: normalizeChatSettings(data?.chat_settings),
      campaign_settings: normalizeCampaignSettings(data?.campaign_settings),
      wa_pay_config: normalizeWaPayConfig(data?.wa_pay_config),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
