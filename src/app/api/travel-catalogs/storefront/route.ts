/**
 * GET  /api/travel-catalogs/storefront
 *   Returns the current storefront configuration and Meta verification
 *   results for the account.
 *
 * POST /api/travel-catalogs/storefront
 *   body: { action: 'verify' | 'upsert_intent', wabaId?: string, intendedCatalogId?: string }
 *
 *   'verify' — Re-runs the full read-only Meta verification for the given
 *               WABA and persists the results. Never writes to Meta.
 *
 *   'upsert_intent' — Records the operator's intended storefront catalog
 *                     (does NOT link anything to Meta — that requires
 *                     explicit owner approval via a separate approval flow).
 *
 * All live Meta writes (linking/unlinking catalogs, changing commerce
 * settings) are DISABLED and require explicit owner approval.
 * This route only reads from Meta and writes to our own database.
 */

import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  verifyWhatsAppStorefront,
  draftLegacyCatalogSupportEscalation,
  FLYONGO_WABA_IDS,
  FLYONGO_PHONE_NUMBER_IDS,
  PROPOSED_FLYONGO_STOREFRONT_CONFIG,
} from '@/lib/travel-catalogs/storefront-client'
import { assertModuleEnabledResponse } from '@/lib/travel-catalogs/feature-flags'

// ---------------------------------------------------------------------------
// GET — read current storefront state from DB
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes

    const { supabase, accountId } = await requireRole('viewer')

    const { data: storefront, error } = await supabase
      .from('meta_whatsapp_storefront')
      .select('*')
      .eq('account_id', accountId)
      .maybeSingle()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const { data: wabaLinks } = await supabase
      .from('meta_waba_catalog_links')
      .select('*')
      .eq('account_id', accountId)

    // Always expose the legacy escalation template (redacted — no secrets)
    const legacyEscalationTemplate = draftLegacyCatalogSupportEscalation()

    return NextResponse.json({
      storefront: storefront ?? null,
      wabaLinks: wabaLinks ?? [],
      flyongoWabaIds: FLYONGO_WABA_IDS,
      flyongoPhoneNumberIds: FLYONGO_PHONE_NUMBER_IDS,
      proposedStorefrontConfig: PROPOSED_FLYONGO_STOREFRONT_CONFIG,
      legacyConflictCatalogId: '643257817184779',
      legacyEscalationTemplate,
      liveWriteEnabled: false,
      liveWriteNote:
        'Live Meta catalog linking is disabled. All changes to WABA ↔ catalog ' +
        'associations require explicit owner approval via the approval workflow.',
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

// ---------------------------------------------------------------------------
// POST — verify or record intent
// ---------------------------------------------------------------------------

export async function POST(request: Request) {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes

    const { supabase, accountId, userId } = await requireRole('admin')

    const body = (await request.json().catch(() => null)) as {
      action?: string
      wabaId?: string
      intendedCatalogId?: string
      intendedCatalogName?: string
    } | null

    if (!body?.action) {
      return NextResponse.json({ error: 'action is required' }, { status: 400 })
    }

    // -----------------------------------------------------------------------
    // action: upsert_intent — record operator's intended storefront config
    // -----------------------------------------------------------------------
    if (body.action === 'upsert_intent') {
      const { intendedCatalogId, intendedCatalogName } = body
      if (!intendedCatalogId) {
        return NextResponse.json(
          { error: 'intendedCatalogId is required for upsert_intent' },
          { status: 400 },
        )
      }

      // Guard against legacy conflict catalog
      if (intendedCatalogId.trim() === '643257817184779') {
        return NextResponse.json(
          {
            error:
              'Catalog 643257817184779 is a protected legacy catalog with an unresolved ' +
              'Meta association conflict. It cannot be set as the intended storefront catalog.',
            code: 'LEGACY_CONFLICT',
          },
          { status: 403 },
        )
      }

      const now = new Date().toISOString()
      const { error: upsertError } = await supabase
        .from('meta_whatsapp_storefront')
        .upsert(
          {
            account_id: accountId,
            intended_catalog_id: intendedCatalogId,
            intended_catalog_name: intendedCatalogName ?? null,
            overall_status: 'pending_approval',
            updated_at: now,
          },
          { onConflict: 'account_id' },
        )

      if (upsertError) {
        return NextResponse.json({ error: upsertError.message }, { status: 500 })
      }

      await supabase.from('meta_travel_audit_logs').insert({
        account_id: accountId,
        catalog_ref: null,
        actor_user_id: userId,
        action: 'storefront_intent_recorded',
        details: {
          intended_catalog_id: intendedCatalogId,
          intended_catalog_name: intendedCatalogName,
          note: 'Intent recorded. No live Meta changes performed.',
        },
      })

      return NextResponse.json({
        success: true,
        message:
          'Storefront intent recorded. No changes have been made to Meta. ' +
          'Owner approval is required before any catalog can be linked to your WABA.',
        overall_status: 'pending_approval',
      })
    }

    // -----------------------------------------------------------------------
    // action: verify — read-only Meta verification
    // -----------------------------------------------------------------------
    if (body.action === 'verify') {
      const wabaId = body.wabaId ?? FLYONGO_WABA_IDS.primary

      // Get access token from whatsapp_config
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
          },
          { status: 400 },
        )
      }

      const accessToken = decrypt(waConfig.access_token)

      // Run read-only verification
      const result = await verifyWhatsAppStorefront({ wabaId, accessToken })

      const now = new Date().toISOString()

      // Persist WABA link state
      await supabase
        .from('meta_waba_catalog_links')
        .upsert(
          {
            account_id: accountId,
            waba_id: wabaId,
            catalog_id: result.commerce_settings.linked_catalog_id ?? '',
            meta_link_confirmed: result.commerce_settings.eligibility_status === 'eligible',
            storefront_enabled: result.commerce_settings.storefront_enabled,
            cart_enabled: result.commerce_settings.cart_enabled,
            catalog_visibility: result.commerce_settings.catalog_visibility,
            eligibility_status: result.commerce_settings.eligibility_status,
            eligibility_note: result.commerce_settings.eligibility_note,
            last_verified_at: now,
            updated_at: now,
          },
          { onConflict: 'account_id,waba_id' },
        )

      // Persist storefront verification result
      await supabase
        .from('meta_whatsapp_storefront')
        .upsert(
          {
            account_id: accountId,
            meta_catalog_id: result.commerce_settings.linked_catalog_id,
            storefront_active: result.commerce_settings.storefront_enabled,
            cart_active: result.commerce_settings.cart_enabled,
            legacy_conflict_noted: result.legacy_conflict_noted,
            overall_status: result.overall_status,
            last_error: result.commerce_settings.error,
            last_verified_at: now,
            updated_at: now,
          },
          { onConflict: 'account_id' },
        )

      // Audit log
      await supabase.from('meta_travel_audit_logs').insert({
        account_id: accountId,
        catalog_ref: null,
        actor_user_id: userId,
        action: 'storefront_verified',
        details: {
          waba_id: wabaId,
          overall_status: result.overall_status,
          eligibility_status: result.commerce_settings.eligibility_status,
          linked_catalog_id: result.commerce_settings.linked_catalog_id,
          legacy_conflict_noted: result.legacy_conflict_noted,
        },
      })

      return NextResponse.json({ result })
    }

    return NextResponse.json({ error: `Unknown action: ${body.action}` }, { status: 400 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
