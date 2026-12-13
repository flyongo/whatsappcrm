import { describe, expect, it } from 'vitest'
import {
  FLYONGO_PHONE_NUMBER_IDS,
  FLYONGO_WABA_IDS,
  PROPOSED_FLYONGO_STOREFRONT_CONFIG,
  draftLegacyCatalogSupportEscalation,
  readWabaCommerceSettings,
  verifyWhatsAppStorefront,
} from './storefront-client'
import {
  buildCatalogMessage,
  buildFlightSearchPrompt,
  buildHolidayPackagesMenu,
  buildHotelSearchPrompt,
  buildQuotationConfirmationPrompt,
  buildTravelWelcomeMenu,
  handleTravelMenuInbound,
  routeTravelMenuReply,
} from '@/lib/whatsapp/travel-menu'

describe('WhatsApp Storefront Client (Meta Graph API v27.0)', () => {
  it('queries /{phone_number_id}/whatsapp_commerce_settings and parses is_catalog_visible & is_cart_enabled', async () => {
    const calledUrls: string[] = []
    const mockFetch = (async (url: string) => {
      calledUrls.push(url)
      if (url.includes('/whatsapp_commerce_settings')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: FLYONGO_PHONE_NUMBER_IDS.primary,
                is_catalog_visible: true,
                is_cart_enabled: false,
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.includes('/product_catalogs')) {
        return new Response(
          JSON.stringify({
            data: [{ id: '999888777', name: 'FLYONGO Travel Storefront', vertical: 'commerce' }],
          }),
          { status: 200 },
        )
      }
      return new Response('{}', { status: 404 })
    }) as unknown as typeof fetch

    const res = await verifyWhatsAppStorefront({
      wabaId: FLYONGO_WABA_IDS.primary,
      accessToken: 'EAA_FAKE_TEST_TOKEN_123456',
      fetchFn: mockFetch,
    })

    expect(calledUrls.some((u) => u.includes(`/${FLYONGO_PHONE_NUMBER_IDS.primary}/whatsapp_commerce_settings`))).toBe(true)
    expect(calledUrls.some((u) => u.includes(`/${FLYONGO_WABA_IDS.primary}/product_catalogs`))).toBe(true)
    expect(res.overall_status).toBe('connected')
    expect(res.commerce_settings.storefront_enabled).toBe(true)
    expect(res.commerce_settings.cart_enabled).toBe(false)
    expect(res.commerce_settings.linked_catalog_id).toBe('999888777')
  })

  it('detects legacy catalog conflict (643257817184779) without mutating or leaking tokens', async () => {
    const mockFetch = (async (url: string) => {
      if (url.includes('/whatsapp_commerce_settings')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 })
      }
      return new Response(
        JSON.stringify({
          data: [{ id: '643257817184779', name: 'Legacy Catalog', vertical: 'commerce' }],
        }),
        { status: 200 },
      )
    }) as unknown as typeof fetch

    const res = await verifyWhatsAppStorefront({
      wabaId: FLYONGO_WABA_IDS.primary,
      accessToken: 'EAA_FAKE_TEST_TOKEN_123456',
      fetchFn: mockFetch,
    })

    expect(res.overall_status).toBe('existing_catalog_conflict')
    expect(res.legacy_conflict_noted).toBe(true)
    expect(JSON.stringify(res)).not.toContain('EAA_FAKE_TEST_TOKEN_123456')
  })

  it('flags secondary WABA SMB restriction and redacts token strings in errors', async () => {
    const res = await readWabaCommerceSettings({
      wabaId: FLYONGO_WABA_IDS.secondary,
      accessToken: 'EAA_SECRET_TOKEN_XYZ',
    })
    expect(res.eligibility_status).toBe('unsupported_smb_operation')

    const mockDenied = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 190,
            message: 'Invalid OAuth access_token=EAA_SECRET_TOKEN_XYZ',
          },
        }),
        { status: 401 },
      )) as unknown as typeof fetch

    const deniedRes = await readWabaCommerceSettings({
      wabaId: FLYONGO_WABA_IDS.primary,
      phoneNumberId: FLYONGO_PHONE_NUMBER_IDS.primary,
      accessToken: 'EAA_SECRET_TOKEN_XYZ',
      fetchFn: mockDenied,
    })
    expect(deniedRes.eligibility_status).toBe('permission_denied')
    expect(deniedRes.error).not.toContain('EAA_SECRET_TOKEN_XYZ')
  })

  it('provides redacted escalation template and safe proposed storefront defaults', () => {
    const escalation = draftLegacyCatalogSupportEscalation()
    expect(escalation).toContain('1054383163296505')
    expect(escalation).toContain('643257817184779')
    expect(escalation).toContain('1436591104894273')
    expect(PROPOSED_FLYONGO_STOREFRONT_CONFIG.catalogName).toBe('FLYONGO Travel Storefront')
    expect(PROPOSED_FLYONGO_STOREFRONT_CONFIG.commerceSettings.is_cart_enabled).toBe(false)
  })
})

describe('WhatsApp Travel Interactive Menu & Routing', () => {
  it('builds welcome list, flight/hotel prompts, holiday packages, and confirmation buttons', () => {
    const welcome = buildTravelWelcomeMenu({ customerName: 'Aarav' })
    expect(welcome.interactive.type).toBe('list')
    expect(welcome.interactive.body.text).toContain('Aarav')
    expect(welcome.interactive.action.sections.length).toBeGreaterThanOrEqual(2)

    const flightPrompt = buildFlightSearchPrompt()
    expect(flightPrompt.interactive.type).toBe('button')
    expect(flightPrompt.interactive.action.buttons.length).toBeLessThanOrEqual(3)

    const hotelPrompt = buildHotelSearchPrompt()
    expect(hotelPrompt.interactive.type).toBe('button')

    const holidays = buildHolidayPackagesMenu()
    expect(holidays.interactive.type).toBe('list')

    const confirm = buildQuotationConfirmationPrompt({
      description: 'DEL to DXB non-stop',
      quotedPrice: '14,500',
      currency: 'INR',
      validUntilMinutes: 30,
      quotationRef: 'Q-101',
    })
    expect(confirm.interactive.body.text).toContain('Q-101')

    const catalogMsg = buildCatalogMessage({
      bodyText: 'Browse FLYONGO Travel Storefront',
      thumbnailProductRetailerId: 'PKG-GOA-01',
    })
    expect(catalogMsg.interactive.type).toBe('catalog_message')
  })

  it('routes interactive reply IDs accurately without auto-confirming bookings', () => {
    expect(routeTravelMenuReply('TRAVEL_MENU_FLIGHTS')).toBe('show_flight_search')
    expect(routeTravelMenuReply('TRAVEL_MENU_PACKAGES')).toBe('show_packages_menu')
    expect(routeTravelMenuReply('TRAVEL_MENU_HOTELS')).toBe('show_hotel_search')
    expect(routeTravelMenuReply('TRAVEL_MENU_EXPERT')).toBe('connect_expert')
    expect(routeTravelMenuReply('CONFIRM_BOOKING_Q-101')).toBe('unknown')
  })

  it('executes inbound routing -> outbound interactive flows for Flights, Packages, Hotels, Expert & Quotation without auto-confirming', async () => {
    const sentLists: unknown[] = []
    const sentButtons: unknown[] = []
    const sentTexts: unknown[] = []

    const sendListFn = (async (args: unknown) => {
      sentLists.push(args)
      return { messageId: 'wamid.list' }
    }) as never
    const sendButtonsFn = (async (args: unknown) => {
      sentButtons.push(args)
      return { messageId: 'wamid.btn' }
    }) as never
    const sendTextFn = (async (args: unknown) => {
      sentTexts.push(args)
      return { messageId: 'wamid.txt' }
    }) as never

    const base = {
      phoneNumberId: FLYONGO_PHONE_NUMBER_IDS.primary,
      accessToken: 'EAA_TEST',
      to: '919876543210',
      customerName: 'Aarav',
      sendListFn,
      sendButtonsFn,
      sendTextFn,
    }

    const r1 = await handleTravelMenuInbound({ ...base, inboundText: 'travel menu' })
    expect(r1).toMatchObject({ handled: true, action: 'welcome_menu', bookingConfirmed: false })

    const r2 = await handleTravelMenuInbound({ ...base, interactiveReplyId: 'TRAVEL_MENU_FLIGHTS' })
    expect(r2).toMatchObject({ handled: true, action: 'show_flight_search', bookingConfirmed: false })

    const r3 = await handleTravelMenuInbound({ ...base, interactiveReplyId: 'TRAVEL_MENU_PACKAGES' })
    expect(r3).toMatchObject({ handled: true, action: 'show_packages_menu', bookingConfirmed: false })

    const r4 = await handleTravelMenuInbound({ ...base, interactiveReplyId: 'TRAVEL_MENU_HOTELS' })
    expect(r4).toMatchObject({ handled: true, action: 'show_hotel_search', bookingConfirmed: false })

    const r5 = await handleTravelMenuInbound({ ...base, interactiveReplyId: 'TRAVEL_MENU_EXPERT' })
    expect(r5).toMatchObject({
      handled: true,
      action: 'connect_expert',
      bookingConfirmed: false,
      handoffToExpert: true,
    })

    const r6 = await handleTravelMenuInbound({ ...base, interactiveReplyId: 'CONFIRM_BOOKING_Q-101' })
    expect(r6).toMatchObject({
      handled: true,
      action: 'quotation_confirmation_requested',
      bookingConfirmed: false,
      handoffToExpert: true,
    })

    expect(sentLists).toHaveLength(2)
    expect(sentButtons).toHaveLength(2)
    expect(sentTexts).toHaveLength(2)
  })
})
