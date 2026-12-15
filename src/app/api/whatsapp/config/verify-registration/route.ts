import { NextResponse } from 'next/server'
import { externalMutationsBlockedMode } from '@/lib/travel-catalogs/diagnostic-transport'
import { createClient } from '@/lib/supabase/server'
import { decrypt } from '@/lib/whatsapp/encryption'
import { runAuthoritativeMetaVerification } from '@/lib/whatsapp/verify-registration'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET /api/whatsapp/config/verify-registration
 *
 * Authoritative 16-point diagnostic & reconciliation endpoint.
 * Confirms phone identity, ownership, display name, WABA/Business/App health,
 * subscribed_apps, webhook configuration, and inbound/outbound messaging health.
 * Supports PIN-deprecated Cloud API numbers and reconciles stale registered_at=NULL.
 */
export async function GET() {
  if (externalMutationsBlockedMode()) {
    return NextResponse.json(
      { error: 'Registration verification is disabled in META_READ_ONLY_DIAGNOSTIC_MODE.' },
      { status: 403 }
    )
  }
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: t('common.unauthorized') }, { status: 401 })
  }

  const limit = checkRateLimit(`whatsapp-admin:${user.id}`, RATE_LIMITS.whatsappAdmin)
  if (!limit.success) return rateLimitResponse(limit)

  const { data: profile } = await supabase
    .from('profiles')
    .select('account_id')
    .eq('user_id', user.id)
    .maybeSingle()
  const accountId = profile?.account_id as string | undefined
  if (!accountId) {
    return NextResponse.json({
      live: false,
      overall_status: 'UNKNOWN',
      checks: { config_exists: 'FAIL' },
      message: t('common.profileNotLinked'),
    })
  }

  const { data: config } = await supabase
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle()

  if (!config) {
    return NextResponse.json({
      live: false,
      overall_status: 'NOT_VERIFIED',
      checks: { config_exists: 'FAIL' },
      message: t('whatsappConfig.noConfigShort'),
    })
  }

  let accessToken: string
  try {
    accessToken = decrypt(config.access_token)
  } catch {
    return NextResponse.json({
      live: false,
      overall_status: 'NOT_VERIFIED',
      checks: {
        access_token_validity: 'FAIL',
      },
      errors: [t('whatsappConfig.tokenUndecryptable')],
      message: t('whatsappConfig.tokenUndecryptable'),
    })
  }

  // Gather local conversation & messaging evidence in parallel
  const [convRes, inboundRes, outboundRes] = await Promise.all([
    supabase
      .from('conversations')
      .select('id')
      .eq('account_id', accountId)
      .limit(1),
    supabase
      .from('messages')
      .select('id')
      .eq('account_id', accountId)
      .eq('sender_type', 'customer')
      .limit(1),
    supabase
      .from('messages')
      .select('id')
      .eq('account_id', accountId)
      .in('sender_type', ['agent', 'ai'])
      .limit(1),
  ])

  const result = await runAuthoritativeMetaVerification({
    phoneNumberId: config.phone_number_id,
    wabaId: config.waba_id ?? null,
    accessToken,
    verifyTokenConfigured: Boolean(config.verify_token),
    existingRegisteredAt: config.registered_at ?? null,
    hasConversations: (convRes.data?.length ?? 0) > 0,
    hasInboundMessages: (inboundRes.data?.length ?? 0) > 0,
    hasOutboundMessages: (outboundRes.data?.length ?? 0) > 0,
    expectedAppId: (config as { meta_app_id?: string | null }).meta_app_id || null,
  })

  // Reconcile stale registered_at=NULL when authoritative Meta API evidence proves live
  let effectiveRegisteredAt = config.registered_at ?? null
  let effectiveLastError = config.last_registration_error ?? null

  if (result.live && !config.registered_at && result.reconciled_registered_at) {
    const { error: updateErr } = await supabase
      .from('whatsapp_config')
      .update({
        registered_at: result.reconciled_registered_at,
        last_registration_error: null,
      })
      .eq('account_id', accountId)
    if (!updateErr) {
      effectiveRegisteredAt = result.reconciled_registered_at
      effectiveLastError = null
    }
  }

  return NextResponse.json({
    live: result.live,
    overall_status: result.overall_status,
    checks: result.checks,
    errors: result.errors,
    meta_summary: result.meta_summary,
    last_registration_error: effectiveLastError,
    registered_at: effectiveRegisteredAt,
  })
}
