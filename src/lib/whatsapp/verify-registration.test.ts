import { describe, expect, it, vi, beforeEach } from 'vitest'
import { runAuthoritativeMetaVerification } from './verify-registration'

const h = vi.hoisted(() => ({
  verifyPhoneNumber: vi.fn(),
  getSubscribedApps: vi.fn(),
}))

vi.mock('./meta-api', () => ({
  verifyPhoneNumber: h.verifyPhoneNumber,
  getSubscribedApps: h.getSubscribedApps,
}))

const PROD_PHONE_RESPONSE = {
  id: '1571598012695024',
  display_phone_number: '+91 96503 88585',
  verified_name: 'Flyongo Travel Private Limited',
  quality_rating: 'GREEN',
  code_verification_status: 'VERIFIED',
  name_status: 'APPROVED',
}

const PROD_WABA_HEALTH = {
  id: '1837201667431153',
  name: 'flyongo.whatsapp',
  health_status: {
    can_send_message: 'AVAILABLE',
    entities: [
      { entity_type: 'WABA', id: '1837201667431153', can_send_message: 'AVAILABLE' },
      { entity_type: 'BUSINESS', id: '1054383163296505', can_send_message: 'AVAILABLE' },
      { entity_type: 'APP', id: '1696046812108402', can_send_message: 'AVAILABLE' },
    ],
  },
}

const PROD_SUBSCRIBED_APPS = [
  {
    whatsapp_business_api_data: {
      link: 'https://www.facebook.com/games/?app_id=1696046812108402',
      name: 'FLYONGOapi',
      id: '1696046812108402',
    },
  },
]

describe('runAuthoritativeMetaVerification', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('verifies healthy PIN-deprecated production account even when registered_at is NULL', async () => {
    h.verifyPhoneNumber.mockResolvedValue(PROD_PHONE_RESPONSE)
    h.getSubscribedApps.mockResolvedValue(PROD_SUBSCRIBED_APPS)

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => PROD_WABA_HEALTH,
    }) as unknown as typeof fetch

    const res = await runAuthoritativeMetaVerification({
      phoneNumberId: '1571598012695024',
      wabaId: '1837201667431153',
      accessToken: 'sanitized-token',
      verifyTokenConfigured: true,
      existingRegisteredAt: null,
      hasInboundMessages: true,
      hasOutboundMessages: true,
      hasConversations: true,
      expectedAppId: '1696046812108402',
      fetchFn,
    })

    expect(res.live).toBe(true)
    expect(res.overall_status).toBe('VERIFIED')
    expect(res.checks.phone_ownership_verification).toBe('PASS')
    expect(res.checks.display_name_approval).toBe('PASS')
    expect(res.checks.messaging_account_health).toBe('PASS')
    expect(res.checks.business_health).toBe('PASS')
    expect(res.checks.application_health).toBe('PASS')
    expect(res.checks.application_subscription).toBe('PASS')
    expect(res.checks.pin_eligibility).toBe('NOT_REQUIRED')
    expect(res.reconciled_registered_at).toBeTruthy()
    expect(res.errors).toHaveLength(0)
  })

  it('marks expired/invalid token as NOT_VERIFIED', async () => {
    h.verifyPhoneNumber.mockRejectedValue(new Error('Error validating access token (190 OAuthException)'))
    h.getSubscribedApps.mockRejectedValue(new Error('OAuthException 190'))

    const fetchFn = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'Invalid OAuth access token',
    }) as unknown as typeof fetch

    const res = await runAuthoritativeMetaVerification({
      phoneNumberId: '1571598012695024',
      wabaId: '1837201667431153',
      accessToken: 'expired-token',
      verifyTokenConfigured: true,
      existingRegisteredAt: null,
      hasInboundMessages: false,
      hasOutboundMessages: false,
      hasConversations: false,
      fetchFn,
    })

    expect(res.live).toBe(false)
    expect(res.overall_status).toBe('NOT_VERIFIED')
    expect(res.checks.access_token_validity).toBe('FAIL')
  })

  it('marks unsubscribed app as PARTIALLY_VERIFIED', async () => {
    h.verifyPhoneNumber.mockResolvedValue(PROD_PHONE_RESPONSE)
    h.getSubscribedApps.mockResolvedValue([])

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => PROD_WABA_HEALTH,
    }) as unknown as typeof fetch

    const res = await runAuthoritativeMetaVerification({
      phoneNumberId: '1571598012695024',
      wabaId: '1837201667431153',
      accessToken: 'sanitized-token',
      verifyTokenConfigured: true,
      existingRegisteredAt: null,
      hasInboundMessages: true,
      hasOutboundMessages: true,
      hasConversations: true,
      fetchFn,
    })

    expect(res.live).toBe(false)
    expect(res.overall_status).toBe('PARTIALLY_VERIFIED')
    expect(res.checks.application_subscription).toBe('FAIL')
  })

  it('verifies a non-FLYONGO business when expectedAppId is null (any subscribed app) or matches its own Meta App ID', async () => {
    h.verifyPhoneNumber.mockResolvedValue(PROD_PHONE_RESPONSE)
    h.getSubscribedApps.mockResolvedValue([
      { whatsapp_business_api_data: { id: '222333444555666', name: 'RefareTourismApp' } },
    ])

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => PROD_WABA_HEALTH,
    }) as unknown as typeof fetch

    const withNullExpected = await runAuthoritativeMetaVerification({
      phoneNumberId: '1423996020806047',
      wabaId: '987654321000',
      accessToken: 'sanitized-token',
      verifyTokenConfigured: true,
      existingRegisteredAt: null,
      hasInboundMessages: false,
      hasOutboundMessages: false,
      hasConversations: false,
      expectedAppId: null,
      fetchFn,
    })

    expect(withNullExpected.live).toBe(true)
    expect(withNullExpected.overall_status).toBe('VERIFIED')
    expect(withNullExpected.checks.application_subscription).toBe('PASS')

    const withOwnAppId = await runAuthoritativeMetaVerification({
      phoneNumberId: '1423996020806047',
      wabaId: '987654321000',
      accessToken: 'sanitized-token',
      verifyTokenConfigured: true,
      existingRegisteredAt: null,
      hasInboundMessages: false,
      hasOutboundMessages: false,
      hasConversations: false,
      expectedAppId: '222333444555666',
      fetchFn,
    })

    expect(withOwnAppId.live).toBe(true)
    expect(withOwnAppId.overall_status).toBe('VERIFIED')
    expect(withOwnAppId.checks.application_subscription).toBe('PASS')
  })

  it('fails when wrong app is subscribed to WABA', async () => {
    h.verifyPhoneNumber.mockResolvedValue(PROD_PHONE_RESPONSE)
    h.getSubscribedApps.mockResolvedValue([
      { whatsapp_business_api_data: { id: '999999999999', name: 'OtherApp' } },
    ])

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => PROD_WABA_HEALTH,
    }) as unknown as typeof fetch

    const res = await runAuthoritativeMetaVerification({
      phoneNumberId: '1571598012695024',
      wabaId: '1837201667431153',
      accessToken: 'sanitized-token',
      verifyTokenConfigured: true,
      existingRegisteredAt: null,
      hasInboundMessages: true,
      hasOutboundMessages: true,
      hasConversations: true,
      expectedAppId: '1696046812108402',
      fetchFn,
    })

    expect(res.live).toBe(false)
    expect(res.checks.application_subscription).toBe('FAIL')
  })
})
