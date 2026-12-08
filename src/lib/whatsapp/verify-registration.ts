import {
  getSubscribedApps,
  verifyPhoneNumber,
  type SubscribedApp,
} from './meta-api'

export type CheckStatus = 'PASS' | 'FAIL' | 'UNKNOWN' | 'NOT_REQUIRED'
export type OverallVerificationStatus =
  | 'VERIFIED'
  | 'PARTIALLY_VERIFIED'
  | 'NOT_VERIFIED'
  | 'UNKNOWN'

export interface RegistrationChecks16 {
  access_token_validity: CheckStatus
  application_identity: CheckStatus
  phone_number_identity: CheckStatus
  phone_ownership_verification: CheckStatus
  display_name_approval: CheckStatus
  phone_registration: CheckStatus
  messaging_account_health: CheckStatus
  business_health: CheckStatus
  application_health: CheckStatus
  application_subscription: CheckStatus
  webhook_configuration: CheckStatus
  conversation_routing: CheckStatus
  inbound_messaging_health: CheckStatus
  outbound_messaging_health: CheckStatus
  pin_eligibility: CheckStatus
  last_successful_verification_at: string | null
}

export interface VerifyRegistrationResult {
  live: boolean
  overall_status: OverallVerificationStatus
  checks: RegistrationChecks16
  errors: string[]
  reconciled_registered_at: string | null
  meta_summary: {
    display_phone_number?: string
    verified_name?: string
    quality_rating?: string
    code_verification_status?: string
    name_status?: string
    waba_name?: string
    waba_can_send_message?: string
    subscribed_app_id?: string | null
    subscribed_app_name?: string | null
  }
}

export interface WabaHealthResponse {
  id?: string
  name?: string
  health_status?: {
    can_send_message?: string
    entities?: Array<{
      entity_type?: string
      id?: string
      can_send_message?: string
    }>
  }
}

export async function runAuthoritativeMetaVerification(params: {
  phoneNumberId: string
  wabaId: string | null
  accessToken: string
  verifyTokenConfigured: boolean
  existingRegisteredAt: string | null
  hasInboundMessages: boolean
  hasOutboundMessages: boolean
  hasConversations: boolean
  expectedAppId?: string | null
  graphApiVersion?: string
  fetchFn?: typeof fetch
}): Promise<VerifyRegistrationResult> {
  const {
    phoneNumberId,
    wabaId,
    accessToken,
    verifyTokenConfigured,
    existingRegisteredAt,
    hasInboundMessages,
    hasOutboundMessages,
    hasConversations,
    expectedAppId,
    graphApiVersion = 'v27.0',
    fetchFn = fetch,
  } = params

  const nowIso = new Date().toISOString()
  const checks: RegistrationChecks16 = {
    access_token_validity: 'UNKNOWN',
    application_identity: 'UNKNOWN',
    phone_number_identity: 'UNKNOWN',
    phone_ownership_verification: 'UNKNOWN',
    display_name_approval: 'UNKNOWN',
    phone_registration: 'UNKNOWN',
    messaging_account_health: 'UNKNOWN',
    business_health: 'UNKNOWN',
    application_health: 'UNKNOWN',
    application_subscription: 'UNKNOWN',
    webhook_configuration: verifyTokenConfigured ? 'PASS' : 'UNKNOWN',
    conversation_routing: hasConversations ? 'PASS' : 'UNKNOWN',
    inbound_messaging_health: hasInboundMessages ? 'PASS' : 'UNKNOWN',
    outbound_messaging_health: hasOutboundMessages ? 'PASS' : 'UNKNOWN',
    pin_eligibility: 'UNKNOWN',
    last_successful_verification_at: existingRegisteredAt,
  }

  const errors: string[] = []
  const metaSummary: VerifyRegistrationResult['meta_summary'] = {}

  // 1. Phone Number Identity, Ownership, & Display Name Approval
  try {
    const phoneInfo = await verifyPhoneNumber({ phoneNumberId, accessToken })
    checks.access_token_validity = 'PASS'
    checks.phone_number_identity = phoneInfo?.id ? 'PASS' : 'FAIL'
    metaSummary.display_phone_number = phoneInfo.display_phone_number
    metaSummary.verified_name = phoneInfo.verified_name
    metaSummary.quality_rating = phoneInfo.quality_rating
    metaSummary.code_verification_status = phoneInfo.code_verification_status
    metaSummary.name_status = phoneInfo.name_status

    if (phoneInfo.code_verification_status === 'VERIFIED') {
      checks.phone_ownership_verification = 'PASS'
    } else if (phoneInfo.code_verification_status) {
      checks.phone_ownership_verification = 'FAIL'
      errors.push(
        `Phone ownership status is ${phoneInfo.code_verification_status} (expected VERIFIED).`,
      )
    }

    if (phoneInfo.name_status === 'APPROVED') {
      checks.display_name_approval = 'PASS'
    } else if (phoneInfo.name_status) {
      checks.display_name_approval = 'FAIL'
      errors.push(
        `Display name status is ${phoneInfo.name_status} (expected APPROVED).`,
      )
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/expired|invalid|OAuthException|190/i.test(msg)) {
      checks.access_token_validity = 'FAIL'
    }
    checks.phone_number_identity = 'FAIL'
    errors.push(`Phone check failed: ${msg}`)
  }

  // 2. WABA Health, Business Health, App Health, & Application Subscription
  if (wabaId) {
    try {
      const healthRes = await fetchFn(
        `https://graph.facebook.com/${graphApiVersion}/${wabaId}?fields=id,name,health_status`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      )
      if (healthRes.ok) {
        const healthJson = (await healthRes.json()) as WabaHealthResponse
        metaSummary.waba_name = healthJson.name
        metaSummary.waba_can_send_message = healthJson.health_status?.can_send_message

        const entities = healthJson.health_status?.entities ?? []
        const wabaEnt = entities.find((e) => e.entity_type === 'WABA')
        const bizEnt = entities.find((e) => e.entity_type === 'BUSINESS')
        const appEnt = entities.find((e) => e.entity_type === 'APP')

        const wabaAvail =
          wabaEnt?.can_send_message === 'AVAILABLE' ||
          healthJson.health_status?.can_send_message === 'AVAILABLE'
        checks.messaging_account_health = wabaAvail ? 'PASS' : 'FAIL'
        if (!wabaAvail) {
          errors.push(
            `WABA health_status is ${wabaEnt?.can_send_message || healthJson.health_status?.can_send_message || 'UNAVAILABLE'}.`,
          )
        }

        if (bizEnt) {
          checks.business_health =
            bizEnt.can_send_message === 'AVAILABLE' ? 'PASS' : 'FAIL'
          if (checks.business_health === 'FAIL') {
            errors.push(`Business health is ${bizEnt.can_send_message}.`)
          }
        }

        if (appEnt) {
          checks.application_health =
            appEnt.can_send_message === 'AVAILABLE' ? 'PASS' : 'FAIL'
          checks.application_identity = appEnt.id ? 'PASS' : 'UNKNOWN'
          if (checks.application_health === 'FAIL') {
            errors.push(`Application health is ${appEnt.can_send_message}.`)
          }
        }
      } else {
        const errBody = await healthRes.text().catch(() => '')
        errors.push(`WABA health check failed (${healthRes.status}): ${errBody.slice(0, 120)}`)
      }
    } catch (err) {
      errors.push(`WABA health check error: ${err instanceof Error ? err.message : String(err)}`)
    }

    try {
      const subs: SubscribedApp[] = await getSubscribedApps({ wabaId, accessToken })
      const first = subs[0] as
        | (SubscribedApp & { id?: string; name?: string })
        | undefined
      const subAppId = first?.whatsapp_business_api_data?.id ?? first?.id ?? null
      const subAppName = first?.whatsapp_business_api_data?.name ?? first?.name ?? null
      metaSummary.subscribed_app_id = subAppId
      metaSummary.subscribed_app_name = subAppName

      if (subs.length === 0) {
        checks.application_subscription = 'FAIL'
        errors.push('No Meta app is subscribed to this WABA (/subscribed_apps returned empty).')
      } else if (expectedAppId && subAppId && subAppId !== expectedAppId) {
        checks.application_subscription = 'FAIL'
        errors.push(`WABA is subscribed to app ${subAppId}, expected ${expectedAppId}.`)
      } else {
        checks.application_subscription = 'PASS'
        if (subAppId) checks.application_identity = 'PASS'
      }
    } catch (err) {
      checks.application_subscription = 'FAIL'
      errors.push(
        `WABA subscription check failed: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  } else {
    errors.push('WABA ID is missing in WhatsApp configuration.')
  }

  // 3. Phone Registration & PIN Eligibility (supports Meta PIN-deprecated accounts)
  const authoritativeLive =
    checks.phone_number_identity === 'PASS' &&
    checks.phone_ownership_verification !== 'FAIL' &&
    checks.application_subscription === 'PASS' &&
    checks.messaging_account_health !== 'FAIL' &&
    (checks.messaging_account_health === 'PASS' ||
      checks.phone_ownership_verification === 'PASS' ||
      existingRegisteredAt != null)

  if (authoritativeLive) {
    checks.phone_registration = 'PASS'
    checks.pin_eligibility = existingRegisteredAt ? 'PASS' : 'NOT_REQUIRED'
    checks.last_successful_verification_at = nowIso
  } else if (checks.phone_number_identity === 'PASS') {
    checks.phone_registration = 'FAIL'
    checks.pin_eligibility = 'UNKNOWN'
  } else {
    checks.phone_registration = 'FAIL'
  }

  let overall_status: OverallVerificationStatus = 'NOT_VERIFIED'
  if (authoritativeLive) {
    overall_status = 'VERIFIED'
  } else if (checks.phone_number_identity === 'PASS') {
    overall_status = 'PARTIALLY_VERIFIED'
  }

  return {
    live: authoritativeLive,
    overall_status,
    checks,
    errors,
    reconciled_registered_at: authoritativeLive ? existingRegisteredAt || nowIso : null,
    meta_summary: metaSummary,
  }
}
