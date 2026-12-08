import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  assertLocalWriteAllowedResponse,
  assertModuleEnabledResponse,
} from '@/lib/travel-catalogs/feature-flags'
import {
  mapDestinationToMetaPayload,
  mapFlightToMetaPayload,
  mapHotelToMetaPayload,
  validateInventoryFreshnessAndPolicy,
} from '@/lib/travel-catalogs/mappers'
import type {
  DestinationInventoryInput,
  FlightInventoryInput,
  HotelInventoryInput,
  TravelCatalogVertical,
} from '@/lib/travel-catalogs/types'

export async function POST(request: Request) {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes
    const { supabase, accountId, userId, role } = await requireRole('agent')
    const writeBlocked = assertLocalWriteAllowedResponse({ role })
    if (writeBlocked) return writeBlocked
    const body = (await request.json().catch(() => null)) as {
      catalog_ref?: string
      vertical?: TravelCatalogVertical
      title?: string
      item?: FlightInventoryInput | DestinationInventoryInput | HotelInventoryInput
    } | null

    if (!body?.catalog_ref || !body?.vertical || !body?.item) {
      return NextResponse.json(
        { error: 'catalog_ref, vertical, and item are required' },
        { status: 400 },
      )
    }

    const { data: cat } = await supabase
      .from('meta_travel_catalogs')
      .select('id, freshness_limit_hours, require_publication_approval')
      .eq('id', body.catalog_ref)
      .eq('account_id', accountId)
      .maybeSingle()

    if (!cat) {
      return NextResponse.json({ error: 'Catalog not found' }, { status: 404 })
    }

    const item = body.item
    const freshness = validateInventoryFreshnessAndPolicy({
      vertical: body.vertical,
      price_amount: item.price_amount,
      currency: item.currency,
      available: item.available,
      valid_until: item.valid_until ?? null,
      last_price_verified_at: item.last_price_verified_at ?? new Date().toISOString(),
      booking_url: item.booking_url,
      freshnessLimitHours: cat.freshness_limit_hours ?? 24,
      departure_date:
        body.vertical === 'flights'
          ? (item as FlightInventoryInput).departure_date
          : null,
    })

    let metaMapped: Record<string, unknown> = {}
    if (body.vertical === 'flights') {
      metaMapped = mapFlightToMetaPayload(item as FlightInventoryInput)
    } else if (body.vertical === 'destinations') {
      metaMapped = mapDestinationToMetaPayload(item as DestinationInventoryInput)
    } else {
      metaMapped = mapHotelToMetaPayload(item as HotelInventoryInput)
    }

    const status = !freshness.valid
      ? 'quarantined'
      : cat.require_publication_approval
        ? 'draft'
        : 'approved'

    const title =
      body.title?.trim() ||
      (body.vertical === 'flights'
        ? `${(item as FlightInventoryInput).orig_airport} -> ${(item as FlightInventoryInput).dest_airport}`
        : (item as DestinationInventoryInput | HotelInventoryInput).name)

    const { data, error } = await supabase
      .from('meta_travel_inventory')
      .upsert(
        {
          account_id: accountId,
          catalog_ref: cat.id,
          vertical: body.vertical,
          external_item_id: item.external_item_id,
          title,
          status,
          price_amount: item.price_amount,
          currency: item.currency.toUpperCase(),
          available: item.available,
          valid_until: item.valid_until ?? null,
          last_price_verified_at: item.last_price_verified_at ?? new Date().toISOString(),
          booking_url: item.booking_url,
          supplier_ref:
            body.vertical === 'flights'
              ? (item as FlightInventoryInput).supplier_ref ?? null
              : null,
          payload: item,
          meta_mapped_payload: metaMapped,
          validation_errors: freshness.errors,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'account_id,vertical,external_item_id' },
      )
      .select()
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    await supabase.from('meta_travel_audit_logs').insert({
      account_id: accountId,
      catalog_ref: cat.id,
      actor_user_id: userId,
      action: 'upsert_inventory_item',
      details: {
        external_item_id: item.external_item_id,
        vertical: body.vertical,
        status,
        validation_errors: freshness.errors,
      },
    })

    return NextResponse.json({ item: data, validation: freshness }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
