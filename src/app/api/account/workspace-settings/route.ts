import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  normalizeBusinessType,
  normalizeCampaignSettings,
  normalizeChatSettings,
  normalizeEnabledModules,
  normalizeOptinSettings,
  normalizeWaPayConfig,
} from '@/lib/settings/workspace-settings'
import { normalizeBrandTheme } from '@/lib/themes'

export async function GET() {
  try {
    const { supabase, accountId, role } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('accounts')
      .select('business_type, enabled_modules, optin_settings, chat_settings, campaign_settings, wa_pay_config, default_currency, default_timezone, default_country_code, brand_theme')
      .eq('id', accountId)
      .maybeSingle()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const businessType = normalizeBusinessType(data?.business_type)
    return NextResponse.json({
      role,
      business_type: businessType,
      enabled_modules: normalizeEnabledModules(data?.enabled_modules, businessType),
      optin_settings: normalizeOptinSettings(data?.optin_settings),
      chat_settings: normalizeChatSettings(data?.chat_settings),
      campaign_settings: normalizeCampaignSettings(data?.campaign_settings),
      wa_pay_config: normalizeWaPayConfig(data?.wa_pay_config),
      default_currency: data?.default_currency ?? 'INR',
      default_timezone: data?.default_timezone ?? 'Asia/Kolkata',
      default_country_code: data?.default_country_code ?? '91',
      brand_theme: normalizeBrandTheme((data as { brand_theme?: unknown } | null)?.brand_theme),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, role } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    if (('business_type' in body || 'enabled_modules' in body) && role !== 'owner') {
      return NextResponse.json(
        { error: 'Only the account owner can update business type or enabled modules.' },
        { status: 403 },
      )
    }

    const update: Record<string, unknown> = {}
    if ('business_type' in body) {
      update.business_type = normalizeBusinessType(body.business_type)
    }
    if ('enabled_modules' in body) {
      const targetType = normalizeBusinessType(body.business_type ?? 'travel')
      update.enabled_modules = normalizeEnabledModules(body.enabled_modules, targetType)
    }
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
    if ('brand_theme' in body) {
      update.brand_theme = body.brand_theme === null ? null : normalizeBrandTheme(body.brand_theme)
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'No settings fields supplied' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('accounts')
      .update(update)
      .eq('id', accountId)
      .select('business_type, enabled_modules, optin_settings, chat_settings, campaign_settings, wa_pay_config')
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const businessType = normalizeBusinessType(data?.business_type)
    return NextResponse.json({
      business_type: businessType,
      enabled_modules: normalizeEnabledModules(data?.enabled_modules, businessType),
      optin_settings: normalizeOptinSettings(data?.optin_settings),
      chat_settings: normalizeChatSettings(data?.chat_settings),
      campaign_settings: normalizeCampaignSettings(data?.campaign_settings),
      wa_pay_config: normalizeWaPayConfig(data?.wa_pay_config),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
