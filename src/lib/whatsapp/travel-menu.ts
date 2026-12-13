/**
 * src/lib/whatsapp/travel-menu.ts
 *
 * Builds WhatsApp interactive list messages and button messages
 * for the FLYONGO Travel Concierge customer experience.
 *
 * Supported by Cloud API v27.0 interactive message types:
 *  - Interactive list messages (up to 10 sections, 10 rows each)
 *  - Interactive reply buttons (up to 3 buttons)
 *  - Catalog messages (requires linked catalog)
 *
 * IMPORTANT:
 *  - These are message PAYLOAD BUILDERS only. No messages are sent here.
 *  - Actual sending uses the existing sendTextMessage / sendTemplateMessage
 *    functions in meta-api.ts.
 *  - A catalog item or submitted cart does NOT automatically become a
 *    confirmed travel reservation. Fresh availability, final quotation
 *    and customer confirmation are required before payment or booking.
 */

import {
  sendInteractiveButtons,
  sendInteractiveList,
  sendTextMessage,
} from './meta-api'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface InteractiveListRow {
  id: string
  title: string
  description?: string
}

export interface InteractiveListSection {
  title: string
  rows: InteractiveListRow[]
}

export interface InteractiveListPayload {
  type: 'interactive'
  interactive: {
    type: 'list'
    header?: { type: 'text'; text: string }
    body: { text: string }
    footer?: { text: string }
    action: {
      button: string
      sections: InteractiveListSection[]
    }
  }
}

export interface InteractiveButtonPayload {
  type: 'interactive'
  interactive: {
    type: 'button'
    header?: { type: 'text'; text: string }
    body: { text: string }
    footer?: { text: string }
    action: {
      buttons: Array<{
        type: 'reply'
        reply: { id: string; title: string }
      }>
    }
  }
}

export interface CatalogMessagePayload {
  type: 'interactive'
  interactive: {
    type: 'catalog_message'
    body: { text: string }
    footer?: { text: string }
    action: {
      name: 'catalog_message'
      parameters: {
        thumbnail_product_retailer_id?: string
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main travel welcome menu
// ---------------------------------------------------------------------------

/**
 * Builds the FLYONGO Travel Concierge welcome interactive list message.
 *
 * Section A: Travel Search
 *   - Search Flights
 *   - Explore Holiday Packages
 *   - Book Hotels
 *
 * Section B: Planning & Support
 *   - Weekend Getaways
 *   - Group Travel
 *   - Speak to a Travel Expert
 */
export function buildTravelWelcomeMenu(params: {
  customerName?: string
}): InteractiveListPayload {
  const greeting = params.customerName
    ? `Hello ${params.customerName}! 👋\n\n`
    : ''

  return {
    type: 'interactive',
    interactive: {
      type: 'list',
      header: {
        type: 'text',
        text: 'FLYONGO ✈️',
      },
      body: {
        text:
          `${greeting}Welcome to FLYONGO — Your AI Travel Concierge.\n\n` +
          'How can we help you travel today?',
      },
      footer: {
        text: 'Powered by FLYONGO Travel · flyongo.travel',
      },
      action: {
        button: 'Explore Options',
        sections: [
          {
            title: '✈️ Travel Search',
            rows: [
              {
                id: 'TRAVEL_MENU_FLIGHTS',
                title: 'Search Flights',
                description: 'Domestic & international flights with best fares',
              },
              {
                id: 'TRAVEL_MENU_PACKAGES',
                title: 'Holiday Packages',
                description: 'Curated domestic & international holiday packages',
              },
              {
                id: 'TRAVEL_MENU_HOTELS',
                title: 'Book Hotels',
                description: 'Hotels for your destination',
              },
            ],
          },
          {
            title: '🌍 Explore & Plan',
            rows: [
              {
                id: 'TRAVEL_MENU_DESTINATIONS',
                title: 'Destinations',
                description: 'Explore popular destinations worldwide',
              },
              {
                id: 'TRAVEL_MENU_WEEKEND',
                title: 'Weekend Getaways',
                description: 'Quick escapes from your city',
              },
              {
                id: 'TRAVEL_MENU_GROUP',
                title: 'Group Travel',
                description: 'Group tours, MICE & corporate travel',
              },
            ],
          },
          {
            title: '👤 Expert Support',
            rows: [
              {
                id: 'TRAVEL_MENU_EXPERT',
                title: 'Speak to a Travel Expert',
                description: 'Connect with our human travel consultant',
              },
            ],
          },
        ],
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Flight search prompt
// ---------------------------------------------------------------------------

/**
 * Builds a button message to collect flight search parameters.
 */
export function buildFlightSearchPrompt(): InteractiveButtonPayload {
  return {
    type: 'interactive',
    interactive: {
      type: 'button',
      body: {
        text:
          '✈️ *Flight Search*\n\n' +
          'Please tell us your travel details:\n\n' +
          '• *From* — Origin city or airport\n' +
          '• *To* — Destination city or airport\n' +
          '• *Date* — Preferred departure date\n' +
          '• *Passengers* — Number of travellers\n\n' +
          '_Example: DEL to DXB, 15 Jan, 2 adults_\n\n' +
          '⚠️ All fares shown are estimates. Final price and availability ' +
          'will be confirmed before any booking is made.',
      },
      footer: {
        text: 'FLYONGO ✈️ · Fresh fares only',
      },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'FLIGHT_SEARCH_START', title: 'Enter Details' } },
          { type: 'reply', reply: { id: 'TRAVEL_MENU_BACK', title: '← Back to Menu' } },
        ],
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Hotel search prompt
// ---------------------------------------------------------------------------

export function buildHotelSearchPrompt(): InteractiveButtonPayload {
  return {
    type: 'interactive',
    interactive: {
      type: 'button',
      body: {
        text:
          '🏨 *Hotel Search*\n\n' +
          'Please tell us your hotel requirements:\n\n' +
          '• *City* — Where you need a hotel\n' +
          '• *Check-in* — Arrival date\n' +
          '• *Check-out* — Departure date\n' +
          '• *Guests* — Number of guests & rooms\n\n' +
          '_Example: Dubai, 15–18 Jan, 2 guests, 1 room_\n\n' +
          '⚠️ Hotel availability and rates are subject to change. ' +
          'A verified quotation will be provided before confirmation.',
      },
      footer: {
        text: 'FLYONGO 🏨 · Verified availability only',
      },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'HOTEL_SEARCH_START', title: 'Enter Details' } },
          { type: 'reply', reply: { id: 'TRAVEL_MENU_BACK', title: '← Back to Menu' } },
        ],
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Holiday packages menu
// ---------------------------------------------------------------------------

export function buildHolidayPackagesMenu(): InteractiveListPayload {
  return {
    type: 'interactive',
    interactive: {
      type: 'list',
      header: { type: 'text', text: '🌴 Holiday Packages' },
      body: {
        text: 'Choose the type of holiday package you are interested in:',
      },
      footer: { text: 'FLYONGO Travel · All packages subject to availability' },
      action: {
        button: 'Select Package Type',
        sections: [
          {
            title: '🇮🇳 Domestic Holidays',
            rows: [
              { id: 'PKG_DOMESTIC', title: 'Domestic Holidays', description: 'Explore India — Goa, Kerala, Rajasthan & more' },
              { id: 'PKG_WEEKEND', title: 'Weekend Trips', description: 'Short breaks from your city' },
            ],
          },
          {
            title: '🌍 International Holidays',
            rows: [
              { id: 'PKG_INTERNATIONAL', title: 'International Holidays', description: 'Dubai, Thailand, Bali, Europe & more' },
              { id: 'PKG_GROUP_TOUR', title: 'Group Tours', description: 'Guided group departures' },
              { id: 'PKG_CRUISE', title: 'Cruise Packages', description: 'Cruise-inclusive holiday packages' },
            ],
          },
          {
            title: '👤 Expert Support',
            rows: [
              { id: 'TRAVEL_MENU_EXPERT', title: 'Custom Itinerary', description: 'Talk to our expert for a tailored package' },
            ],
          },
        ],
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Quotation confirmation prompt
// ---------------------------------------------------------------------------

/**
 * Builds a confirmation prompt after a fresh quotation has been prepared.
 * Customer must confirm before any booking action is initiated.
 *
 * NEVER use stale fares. The caller must ensure the quotation is fresh.
 */
export function buildQuotationConfirmationPrompt(params: {
  description: string
  quotedPrice: string
  currency: string
  validUntilMinutes: number
  quotationRef: string
}): InteractiveButtonPayload {
  return {
    type: 'interactive',
    interactive: {
      type: 'button',
      header: { type: 'text', text: '📋 Confirmed Quotation' },
      body: {
        text:
          `*${params.description}*\n\n` +
          `💰 *Price:* ${params.quotedPrice} ${params.currency}\n` +
          `⏰ *Valid for:* ${params.validUntilMinutes} minutes\n` +
          `🔖 *Ref:* \`${params.quotationRef}\`\n\n` +
          '⚠️ This is a live quotation, not a confirmed booking. ' +
          'Please confirm to proceed, or let us know if you need changes.',
      },
      footer: { text: 'Price subject to availability · FLYONGO Travel' },
      action: {
        buttons: [
          { type: 'reply', reply: { id: `CONFIRM_BOOKING_${params.quotationRef}`, title: '✅ Confirm' } },
          { type: 'reply', reply: { id: `REQUEST_CHANGES_${params.quotationRef}`, title: '✏️ Request Changes' } },
          { type: 'reply', reply: { id: 'TRAVEL_MENU_EXPERT', title: '👤 Talk to Expert' } },
        ],
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Catalog message payload builder (requires linked catalog)
// ---------------------------------------------------------------------------

/**
 * Builds a catalog message payload for sending product catalog cards.
 *
 * REQUIREMENT: A catalog must be linked to the WABA for this to work.
 * If no catalog is linked, the message will fail on the Meta side.
 *
 * Travel catalogs (flights/hotels/destinations) have limited native
 * WhatsApp storefront rendering. This is best used with a commerce catalog.
 */
export function buildCatalogMessage(params: {
  bodyText: string
  footerText?: string
  thumbnailProductRetailerId?: string
}): CatalogMessagePayload {
  return {
    type: 'interactive',
    interactive: {
      type: 'catalog_message',
      body: { text: params.bodyText },
      ...(params.footerText ? { footer: { text: params.footerText } } : {}),
      action: {
        name: 'catalog_message',
        parameters: {
          ...(params.thumbnailProductRetailerId
            ? { thumbnail_product_retailer_id: params.thumbnailProductRetailerId }
            : {}),
        },
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Travel menu router: maps reply ID to next action
// ---------------------------------------------------------------------------

export type TravelMenuAction =
  | 'show_flight_search'
  | 'show_hotel_search'
  | 'show_packages_menu'
  | 'show_destinations'
  | 'show_weekend_getaways'
  | 'show_group_travel'
  | 'connect_expert'
  | 'back_to_menu'
  | 'unknown'

const MENU_ROUTER: Record<string, TravelMenuAction> = {
  TRAVEL_MENU_FLIGHTS:      'show_flight_search',
  TRAVEL_MENU_PACKAGES:     'show_packages_menu',
  TRAVEL_MENU_HOTELS:       'show_hotel_search',
  TRAVEL_MENU_DESTINATIONS: 'show_destinations',
  TRAVEL_MENU_WEEKEND:      'show_weekend_getaways',
  TRAVEL_MENU_GROUP:        'show_group_travel',
  TRAVEL_MENU_EXPERT:       'connect_expert',
  TRAVEL_MENU_BACK:         'back_to_menu',
  FLIGHT_SEARCH_START:      'show_flight_search',
  HOTEL_SEARCH_START:       'show_hotel_search',
  PKG_DOMESTIC:             'show_packages_menu',
  PKG_WEEKEND:              'show_weekend_getaways',
  PKG_INTERNATIONAL:        'show_packages_menu',
  PKG_GROUP_TOUR:           'show_group_travel',
  PKG_CRUISE:               'show_packages_menu',
}

/**
 * Routes an interactive reply ID to the appropriate next action.
 * Returns 'unknown' for unrecognized reply IDs or booking confirmation IDs
 * (which are handled by the booking flow, not the menu router).
 */
export function routeTravelMenuReply(replyId: string): TravelMenuAction {
  if (MENU_ROUTER[replyId]) return MENU_ROUTER[replyId]
  // Booking confirmation replies have dynamic IDs
  if (replyId.startsWith('CONFIRM_BOOKING_') || replyId.startsWith('REQUEST_CHANGES_')) {
    return 'unknown' // handled by quotation flow
  }
  return 'unknown'
}

export interface TravelMenuInboundResult {
  handled: boolean
  action: TravelMenuAction | 'quotation_confirmation_requested' | 'quotation_changes_requested' | 'welcome_menu'
  bookingConfirmed: false
  handoffToExpert: boolean
}

export async function handleTravelMenuInbound(params: {
  phoneNumberId: string
  accessToken: string
  to: string
  interactiveReplyId?: string | null
  inboundText?: string | null
  customerName?: string | null
  sendListFn?: typeof sendInteractiveList
  sendButtonsFn?: typeof sendInteractiveButtons
  sendTextFn?: typeof sendTextMessage
}): Promise<TravelMenuInboundResult> {
  const {
    phoneNumberId,
    accessToken,
    to,
    interactiveReplyId,
    inboundText,
    customerName,
    sendListFn = sendInteractiveList,
    sendButtonsFn = sendInteractiveButtons,
    sendTextFn = sendTextMessage,
  } = params

  const replyId = interactiveReplyId?.trim() ?? ''
  const textLower = (inboundText ?? '').trim().toLowerCase()
  const isWelcomeTrigger = textLower === 'travel menu' || textLower === 'flyongo menu'

  if (!replyId && !isWelcomeTrigger) {
    return { handled: false, action: 'unknown', bookingConfirmed: false, handoffToExpert: false }
  }

  if (replyId.startsWith('CONFIRM_BOOKING_')) {
    const quotationRef = replyId.replace('CONFIRM_BOOKING_', '')
    await sendTextFn({
      phoneNumberId,
      accessToken,
      to,
      text:
        `Thank you! We received your confirmation request for quotation *${quotationRef}*.\n\n` +
        'Our travel specialist will verify live seat/room availability and share your final payment link shortly. ' +
        '(Note: this inquiry does not auto-confirm a reservation until payment & PNR issuance.)',
    })
    return {
      handled: true,
      action: 'quotation_confirmation_requested',
      bookingConfirmed: false,
      handoffToExpert: true,
    }
  }

  if (replyId.startsWith('REQUEST_CHANGES_')) {
    const quotationRef = replyId.replace('REQUEST_CHANGES_', '')
    await sendTextFn({
      phoneNumberId,
      accessToken,
      to,
      text:
        `Got it — please share the changes you would like for quotation *${quotationRef}* ` +
        '(dates, cabin, hotel category, or passenger count) and our team will send a fresh quote.',
    })
    return {
      handled: true,
      action: 'quotation_changes_requested',
      bookingConfirmed: false,
      handoffToExpert: false,
    }
  }

  const action: TravelMenuAction | 'welcome_menu' = isWelcomeTrigger
    ? 'welcome_menu'
    : routeTravelMenuReply(replyId)

  if (action === 'unknown') {
    return { handled: false, action: 'unknown', bookingConfirmed: false, handoffToExpert: false }
  }

  if (action === 'welcome_menu' || action === 'back_to_menu') {
    const menu = buildTravelWelcomeMenu({ customerName: customerName ?? undefined })
    await sendListFn({
      phoneNumberId,
      accessToken,
      to,
      headerText: menu.interactive.header?.text,
      bodyText: menu.interactive.body.text,
      footerText: menu.interactive.footer?.text,
      buttonLabel: menu.interactive.action.button,
      sections: menu.interactive.action.sections,
    })
    return { handled: true, action, bookingConfirmed: false, handoffToExpert: false }
  }

  if (action === 'show_flight_search') {
    const prompt = buildFlightSearchPrompt()
    await sendButtonsFn({
      phoneNumberId,
      accessToken,
      to,
      headerText: prompt.interactive.header?.text,
      bodyText: prompt.interactive.body.text,
      footerText: prompt.interactive.footer?.text,
      buttons: prompt.interactive.action.buttons.map((b) => b.reply),
    })
    return { handled: true, action, bookingConfirmed: false, handoffToExpert: false }
  }

  if (action === 'show_hotel_search') {
    const prompt = buildHotelSearchPrompt()
    await sendButtonsFn({
      phoneNumberId,
      accessToken,
      to,
      headerText: prompt.interactive.header?.text,
      bodyText: prompt.interactive.body.text,
      footerText: prompt.interactive.footer?.text,
      buttons: prompt.interactive.action.buttons.map((b) => b.reply),
    })
    return { handled: true, action, bookingConfirmed: false, handoffToExpert: false }
  }

  if (
    action === 'show_packages_menu' ||
    action === 'show_destinations' ||
    action === 'show_weekend_getaways' ||
    action === 'show_group_travel'
  ) {
    const pkgMenu = buildHolidayPackagesMenu()
    await sendListFn({
      phoneNumberId,
      accessToken,
      to,
      headerText: pkgMenu.interactive.header?.text,
      bodyText: pkgMenu.interactive.body.text,
      footerText: pkgMenu.interactive.footer?.text,
      buttonLabel: pkgMenu.interactive.action.button,
      sections: pkgMenu.interactive.action.sections,
    })
    return { handled: true, action, bookingConfirmed: false, handoffToExpert: false }
  }

  // connect_expert
  await sendTextFn({
    phoneNumberId,
    accessToken,
    to,
    text:
      'Connecting you to a FLYONGO Travel Expert now. Please share your preferred dates, ' +
      'route or destination, and number of travelers so our specialist can prepare a fresh quotation.',
  })
  return { handled: true, action, bookingConfirmed: false, handoffToExpert: true }
}
