/**
 * GET  /api/travel-catalogs/whatsapp-commerce
 *   Returns the current WABA commerce settings and connectivity matrix
 *   for all three FLYONGO travel catalogs.
 *
 * This is a read-only diagnostic endpoint.
 * It calls Meta Graph API to read commerce settings and catalog state.
 * It NEVER modifies any Meta asset.
 */

import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { verifyTravelCatalogAccess } from '@/lib/travel-catalogs/meta-catalog-client'
import {
  readWabaCommerceSettings,
  FLYONGO_WABA_IDS,
  FLYONGO_PHONE_NUMBER_IDS,
  PROPOSED_FLYONGO_STOREFRONT_CONFIG,
} from '@/lib/travel-catalogs/storefront-client'
import { assertModuleEnabledResponse } from '@/lib/travel-catalogs/feature-flags'
import { VERIFIED_META_TRAVEL_CATALOGS } from '@/lib/travel-catalogs/types'

export async function GET() {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes

    const { supabase, accountId } = await requireRole('admin')

    const { data: waConfig } = await supabase
      .from('whatsapp_config')
      .select('access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!waConfig?.access_token) {
      return NextResponse.json(
        {
          error: 'No Meta access token configured in WhatsApp Settings.',
          code: 'NO_ACCESS_TOKEN',
          matrix: null,
        },
        { status: 400 },
      )
    }

    const accessToken = decrypt(waConfig.access_token)

    // Verify all three travel catalogs + both WABAs in parallel
    const [flightResult, destResult, hotelResult, primaryWabaResult, secondaryWabaResult] =
      await Promise.all([
        verifyTravelCatalogAccess({
          catalogId: VERIFIED_META_TRAVEL_CATALOGS[0].catalog_id,
          vertical: 'flights',
          accessToken,
        }),
        verifyTravelCatalogAccess({
          catalogId: VERIFIED_META_TRAVEL_CATALOGS[1].catalog_id,
          vertical: 'destinations',
          accessToken,
        }),
        verifyTravelCatalogAccess({
          catalogId: VERIFIED_META_TRAVEL_CATALOGS[2].catalog_id,
          vertical: 'hotels',
          accessToken,
        }),
        readWabaCommerceSettings({
          wabaId: FLYONGO_WABA_IDS.primary,
          phoneNumberId: FLYONGO_PHONE_NUMBER_IDS.primary,
          accessToken,
        }),
        readWabaCommerceSettings({
          wabaId: FLYONGO_WABA_IDS.secondary,
          accessToken,
        }),
      ])

    const matrix = {
      catalogs: [
        {
          ...flightResult,
          name: VERIFIED_META_TRAVEL_CATALOGS[0].name,
        },
        {
          ...destResult,
          name: VERIFIED_META_TRAVEL_CATALOGS[1].name,
        },
        {
          ...hotelResult,
          name: VERIFIED_META_TRAVEL_CATALOGS[2].name,
        },
      ],
      waba_commerce: [
        {
          ...primaryWabaResult,
          label: 'flyongo.whatsapp (Primary)',
          phone_number_id: FLYONGO_PHONE_NUMBER_IDS.primary,
        },
        {
          ...secondaryWabaResult,
          label: 'FLYONGO (Secondary)',
        },
      ],
      proposed_storefront: PROPOSED_FLYONGO_STOREFRONT_CONFIG,
      graph_api_version: 'v27.0',
      checked_at: new Date().toISOString(),
      notes: [
        'This is a read-only diagnostic report. No Meta assets were modified.',
        'Travel vertical catalogs (flights/destinations/hotels) are supported for ' +
          'WhatsApp catalog messages and Flows, but native storefront (catalog browse ' +
          'in chat) has limited support for non-commerce verticals.',
        'Only one catalog may be linked per WABA for the native storefront experience.',
        'Legacy catalog 643257817184779 is protected and must not be modified.',
      ],
    }

    return NextResponse.json({ matrix })
  } catch (err) {
    return toErrorResponse(err)
  }
}
