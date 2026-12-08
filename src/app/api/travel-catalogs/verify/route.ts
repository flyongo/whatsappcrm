import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { verifyTravelCatalogAccess } from '@/lib/travel-catalogs/meta-catalog-client'
import { assertModuleEnabledResponse } from '@/lib/travel-catalogs/feature-flags'
import type { TravelCatalogVertical } from '@/lib/travel-catalogs/types'

export async function POST(request: Request) {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      catalogRowId?: string
    } | null

    const { data: waConfig } = await supabase
      .from('whatsapp_config')
      .select('access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!waConfig?.access_token) {
      return NextResponse.json(
        { error: 'No Meta access token configured in WhatsApp Settings.' },
        { status: 400 },
      )
    }

    const accessToken = decrypt(waConfig.access_token)

    let query = supabase
      .from('meta_travel_catalogs')
      .select('*')
      .eq('account_id', accountId)
    if (body?.catalogRowId) {
      query = query.eq('id', body.catalogRowId)
    }
    const { data: catalogs, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const results = []
    for (const cat of catalogs ?? []) {
      const verification = await verifyTravelCatalogAccess({
        catalogId: cat.catalog_id,
        vertical: cat.vertical as TravelCatalogVertical,
        accessToken,
      })

      await supabase
        .from('meta_travel_catalogs')
        .update({
          connectivity_status: verification.connectivity_status,
          read_verified: verification.read_verified,
          write_verified: verification.write_verified,
          inventory_count: verification.inventory_count,
          feed_count: verification.feed_count,
          last_verified_at: verification.checked_at,
          last_error: verification.error ?? null,
          updated_at: verification.checked_at,
        })
        .eq('id', cat.id)
        .eq('account_id', accountId)

      await supabase.from('meta_travel_audit_logs').insert({
        account_id: accountId,
        catalog_ref: cat.id,
        actor_user_id: userId,
        action: 'verify_catalog',
        details: {
          catalog_id: cat.catalog_id,
          connectivity_status: verification.connectivity_status,
          read_verified: verification.read_verified,
          inventory_count: verification.inventory_count,
        },
      })

      results.push(verification)
    }

    return NextResponse.json({ results })
  } catch (err) {
    return toErrorResponse(err)
  }
}
