import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getPhoneNumberHealth } from '@/lib/whatsapp/meta-api'
import {
  parseMessagingLimit,
  parseQualityRating,
  type PhoneHealth,
} from '@/lib/whatsapp/phone-health'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

const CACHE_HEADERS = { 'Cache-Control': 'private, max-age=300' }

function reply(body: PhoneHealth) {
  return NextResponse.json(body, { headers: CACHE_HEADERS })
}

const EMPTY: Omit<PhoneHealth, 'state'> = {
  displayPhoneNumber: null,
  quality: 'UNKNOWN',
  callingQuality: 'UNKNOWN',
  limit: null,
}

export async function GET() {
  try {
    const { supabase, accountId, userId } = await getCurrentAccount()

    const limit = checkRateLimit(`whatsapp-health:${userId}`, RATE_LIMITS.whatsappHealth)
    if (!limit.success) return rateLimitResponse(limit)

    const primaryCfg = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token, status, display_phone_number, verified_name')
      .eq('account_id', accountId)
      .maybeSingle()

    let config = primaryCfg.data
    if (primaryCfg.error?.code === '42703') {
      const fallback = await supabase
        .from('whatsapp_config')
        .select('phone_number_id, access_token, status')
        .eq('account_id', accountId)
        .maybeSingle()
      config = fallback.data as typeof config
    }

    if (!config || config.status !== 'connected' || !config.phone_number_id) {
      return reply({ state: 'disconnected', ...EMPTY })
    }

    const cachedDisplayNumber =
      (config as { display_phone_number?: string | null }).display_phone_number ?? null
    const cachedVerifiedName =
      (config as { verified_name?: string | null }).verified_name ?? null

    try {
      const info = await getPhoneNumberHealth({
        phoneNumberId: config.phone_number_id,
        accessToken: decrypt(config.access_token),
      })
      const displayNumber = info.display_phone_number ?? cachedDisplayNumber ?? null
      const verifiedName =
        (info as { verified_name?: string | null }).verified_name ?? cachedVerifiedName ?? null
      const patch: Record<string, string> = {}
      if (info.display_phone_number && info.display_phone_number !== cachedDisplayNumber) {
        patch.display_phone_number = info.display_phone_number
      }
      if (verifiedName && verifiedName !== cachedVerifiedName) {
        patch.verified_name = verifiedName
      }
      if (Object.keys(patch).length > 0) {
        try {
          await supabase
            .from('whatsapp_config')
            .update(patch)
            .eq('account_id', accountId)
        } catch {
          // Best-effort cache; never fail health check if update is unavailable
        }
      }
      return reply({
        state: 'connected',
        displayPhoneNumber: displayNumber,
        quality: parseQualityRating(info.quality_rating),
        callingQuality: parseQualityRating(info.calling_quality_rating),
        limit: parseMessagingLimit(info.whatsapp_business_manager_messaging_limit),
      })
    } catch (err) {
      console.error('[whatsapp/health] lookup failed:', err instanceof Error ? err.message : err)
      return reply({
        state: 'unavailable',
        ...EMPTY,
        displayPhoneNumber: cachedDisplayNumber,
      })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
