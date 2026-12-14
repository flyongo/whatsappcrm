/**
 * src/lib/travel-catalogs/storefront-client.ts
 *
 * Read-only Meta Graph API client for WhatsApp native storefront
 * verification. Covers:
 *
 *  - WABA commerce settings (linked catalog, storefront, cart flags)
 *  - Catalog → WABA link confirmation
 *  - Commerce eligibility assessment
 *
 * IMPORTANT CONSTRAINTS (from Meta documentation & Commerce Policy):
 *
 *  1. Only ONE catalog may be linked to a WhatsApp Business Account at a time.
 *  2. Travel vertical catalogs (flights, destinations, hotels) are supported
 *     by Meta's catalog infrastructure but native WhatsApp storefront
 *     (the in-chat catalog browse experience) has limited support for
 *     non-standard-product verticals. The cart UI is NOT recommended for
 *     travel services that require fresh availability confirmation.
 *  3. India commerce eligibility applies. Physical goods catalog
 *     (vertical = null / "commerce") is the most widely supported type
 *     for the native storefront experience.
 *  4. All live catalog linking/unlinking requires explicit owner approval
 *     and must NOT be performed by this client. This client is READ-ONLY.
 *
 * API endpoints used:
 *  GET /{waba_id}/product_catalogs                — lists linked catalogs
 *  GET /{phone_number_id}/whatsapp_commerce_settings — storefront & cart flags
 *  GET /{catalog_id}?fields=id,name,vertical,product_count,feed_count
 */

import { diagnosticFetch } from './diagnostic-transport'
import { redactSensitiveText } from './meta-catalog-client'

const GRAPH_VERSION = 'v27.0'
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`

/** Authoritative FLYONGO WABA IDs (never modify or unlink these). */
export const FLYONGO_WABA_IDS = {
  primary: '1837201667431153',    // flyongo.whatsapp
  secondary: '102570672763419',   // FLYONGO
} as const

/** Authoritative FLYONGO Business Phone Number IDs. */
export const FLYONGO_PHONE_NUMBER_IDS = {
  primary: '1571598012695024',    // +91 96503 88585 (flyongo.whatsapp)
} as const

/** Proposed dedicated storefront config (requires explicit owner approval before creation/linking). */
export const PROPOSED_FLYONGO_STOREFRONT_CONFIG = {
  catalogName: 'FLYONGO Travel Storefront',
  vertical: 'commerce' as const,
  targetWabaId: FLYONGO_WABA_IDS.primary,
  targetPhoneNumberId: FLYONGO_PHONE_NUMBER_IDS.primary,
  commerceSettings: {
    is_catalog_visible: true,
    is_cart_enabled: false,
  },
  sections: [
    'Flights',
    'Holiday Packages',
    'Destinations',
    'Hotels',
    'Weekend Getaways',
    'Group Travel',
  ],
  complianceNotes: [
    'Only list offerings compliant with Meta Commerce Policy; never misclassify travel services as physical goods.',
    'Keep cart disabled (is_cart_enabled=false) so inquiries never auto-confirm as travel reservations.',
    'Requires explicit owner approval before creating or linking any production Meta asset.',
  ],
} as const

/** The legacy catalog that must never be touched. */
const LEGACY_CONFLICT_CATALOG_ID = '643257817184779'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type StorefrontEligibilityStatus =
  | 'eligible'
  | 'not_linked'
  | 'permission_denied'
  | 'unsupported_catalog_type'
  | 'existing_catalog_conflict'
  | 'unsupported_smb_operation'
  | 'sync_failed'
  | 'unknown'

export type OverallStorefrontStatus =
  | 'not_configured'
  | 'pending_approval'
  | 'link_approved'
  | 'connected'
  | 'access_verified'
  | 'empty_inventory'
  | 'not_linked_to_whatsapp'
  | 'insufficient_permissions'
  | 'unsupported_catalog_type'
  | 'existing_catalog_conflict'
  | 'unsupported_smb_operation'
  | 'sync_failed'
  | 'unknown'

export interface WabaCommerceSettingsResult {
  waba_id: string
  /** Catalog currently linked to this WABA in Meta's system. */
  linked_catalog_id: string | null
  linked_catalog_name: string | null
  /** Whether the linked catalog has storefront visibility enabled. */
  storefront_enabled: boolean
  /** Whether the cart feature is enabled for this WABA. */
  cart_enabled: boolean
  /** Raw visibility string from Meta API. */
  catalog_visibility: 'show' | 'hide' | 'unknown'
  eligibility_status: StorefrontEligibilityStatus
  eligibility_note: string | null
  error: string | null
  checked_at: string
}

export interface StorefrontVerificationResult {
  overall_status: OverallStorefrontStatus
  waba_id: string
  commerce_settings: WabaCommerceSettingsResult
  /** Catalogs linked to the WABA from product_catalogs edge. */
  linked_catalogs: Array<{
    id: string
    name: string
    vertical?: string
  }>
  legacy_conflict_noted: boolean
  /** Recommended actions for the operator. */
  recommended_actions: string[]
  checked_at: string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mapHttpErrorToEligibility(
  status: number,
  code?: number,
  message?: string,
): StorefrontEligibilityStatus {
  const lower = (message ?? '').toLowerCase()
  if (
    lower.includes('smb') ||
    lower.includes('coexistence') ||
    lower.includes('not supported for this account') ||
    code === 131000
  ) {
    return 'unsupported_smb_operation'
  }
  if (status === 401 || status === 403 || code === 190 || code === 200 || code === 10) {
    return 'permission_denied'
  }
  if (code === 100 || code === 2635) {
    // OAuthException / permission scope missing
    return 'permission_denied'
  }
  return 'unknown'
}

// ---------------------------------------------------------------------------
// Core: Read Phone Number commerce settings (read-only)
// ---------------------------------------------------------------------------

/**
 * Reads the commerce settings for a given Business Phone Number ID
 * (and optionally correlates with linked catalog on the WABA).
 *
 * Official Meta Cloud API endpoint:
 *   GET /{business_phone_number_id}/whatsapp_commerce_settings
 * Required permission: whatsapp_business_management
 *
 * This is a pure READ. It never writes to Meta.
 */
export async function readWabaCommerceSettings(params: {
  wabaId: string
  phoneNumberId?: string
  accessToken: string
  fetchFn?: typeof fetch
}): Promise<WabaCommerceSettingsResult> {
  const { wabaId, phoneNumberId, accessToken, fetchFn = fetch } = params
  const checkedAt = new Date().toISOString()
  const targetNodeId =
    phoneNumberId ??
    (wabaId === FLYONGO_WABA_IDS.primary ? FLYONGO_PHONE_NUMBER_IDS.primary : null)

  if (!targetNodeId) {
    return {
      waba_id: wabaId,
      linked_catalog_id: null,
      linked_catalog_name: null,
      storefront_enabled: false,
      cart_enabled: false,
      catalog_visibility: 'unknown',
      eligibility_status: 'unsupported_smb_operation',
      eligibility_note:
        'No Cloud API Business Phone Number ID configured for this WABA (SMB/secondary WABA read skipped).',
      error: null,
      checked_at: checkedAt,
    }
  }

  try {
    const url = `${GRAPH_BASE}/${encodeURIComponent(targetNodeId)}/whatsapp_commerce_settings`
    const res = await diagnosticFetch(fetchFn)(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })

    const json = (await res.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string
        is_catalog_visible?: boolean
        is_whatsapp_channels_product_visible?: boolean
        is_cart_enabled?: boolean
        catalog_id?: string
        catalog_name?: string
      }>
      error?: { message?: string; code?: number; type?: string }
    }

    if (!res.ok) {
      const code = json.error?.code
      const msg = redactSensitiveText(
        json.error?.message || `Meta API error (HTTP ${res.status})`,
      )
      return {
        waba_id: wabaId,
        linked_catalog_id: null,
        linked_catalog_name: null,
        storefront_enabled: false,
        cart_enabled: false,
        catalog_visibility: 'unknown',
        eligibility_status: mapHttpErrorToEligibility(res.status, code, msg),
        eligibility_note: msg,
        error: msg,
        checked_at: checkedAt,
      }
    }

    const entry = json.data?.[0]
    if (!entry) {
      return {
        waba_id: wabaId,
        linked_catalog_id: null,
        linked_catalog_name: null,
        storefront_enabled: false,
        cart_enabled: false,
        catalog_visibility: 'unknown',
        eligibility_status: 'not_linked',
        eligibility_note: 'Phone number has no whatsapp_commerce_settings configured.',
        error: null,
        checked_at: checkedAt,
      }
    }

    const isStorefrontEnabled =
      entry.is_catalog_visible === true ||
      entry.is_whatsapp_channels_product_visible === true
    const isCartEnabled = entry.is_cart_enabled === true
    const catalogId = entry.catalog_id ?? null
    const catalogName = entry.catalog_name ?? null

    // Check for legacy conflict
    if (catalogId === LEGACY_CONFLICT_CATALOG_ID) {
      return {
        waba_id: wabaId,
        linked_catalog_id: catalogId,
        linked_catalog_name: catalogName,
        storefront_enabled: isStorefrontEnabled,
        cart_enabled: isCartEnabled,
        catalog_visibility: isStorefrontEnabled ? 'show' : 'hide',
        eligibility_status: 'existing_catalog_conflict',
        eligibility_note:
          'The linked catalog is the protected legacy FLYONGO catalog (643257817184779). ' +
          'This catalog has an unresolved Meta association conflict and must not be modified. ' +
          'A Meta support escalation may be required to resolve the conflict before linking a new catalog.',
        error: null,
        checked_at: checkedAt,
      }
    }

    const eligibility: StorefrontEligibilityStatus = catalogId ? 'eligible' : 'not_linked'
    const eligibilityNote = catalogId
      ? `Catalog ${catalogId} is linked and accessible.`
      : 'No catalog is currently linked to this WABA.'

    return {
      waba_id: wabaId,
      linked_catalog_id: catalogId,
      linked_catalog_name: catalogName,
      storefront_enabled: isStorefrontEnabled,
      cart_enabled: isCartEnabled,
      catalog_visibility: isStorefrontEnabled ? 'show' : 'hide',
      eligibility_status: eligibility,
      eligibility_note: eligibilityNote,
      error: null,
      checked_at: checkedAt,
    }
  } catch (err) {
    const msg = redactSensitiveText(
      err instanceof Error ? err.message : 'Network error reading commerce settings',
    )
    return {
      waba_id: wabaId,
      linked_catalog_id: null,
      linked_catalog_name: null,
      storefront_enabled: false,
      cart_enabled: false,
      catalog_visibility: 'unknown',
      eligibility_status: 'unknown',
      eligibility_note: msg,
      error: msg,
      checked_at: checkedAt,
    }
  }
}

// ---------------------------------------------------------------------------
// Core: List catalogs linked to a WABA (read-only)
// ---------------------------------------------------------------------------

/**
 * Lists catalogs currently linked to a WABA via the product_catalogs edge.
 * Required permission: catalog_management OR whatsapp_business_management
 *
 * Returns the raw list — never modifies any linkage.
 */
export async function listWabaCatalogs(params: {
  wabaId: string
  accessToken: string
  fetchFn?: typeof fetch
}): Promise<{
  catalogs: Array<{ id: string; name: string; vertical?: string }>
  error: string | null
}> {
  const { wabaId, accessToken, fetchFn = fetch } = params

  try {
    const url = `${GRAPH_BASE}/${encodeURIComponent(wabaId)}/product_catalogs?fields=id,name,vertical`
    const res = await diagnosticFetch(fetchFn)(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })

    const json = (await res.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; name?: string; vertical?: string }>
      error?: { message?: string }
    }

    if (!res.ok) {
      return {
        catalogs: [],
        error: redactSensitiveText(
          json.error?.message || `HTTP ${res.status} reading WABA product_catalogs`,
        ),
      }
    }

    const catalogs = (json.data ?? []).map((c) => ({
      id: c.id ?? '',
      name: c.name ?? '',
      vertical: c.vertical,
    }))

    return { catalogs, error: null }
  } catch (err) {
    return {
      catalogs: [],
      error: redactSensitiveText(
        err instanceof Error ? err.message : 'Network error listing WABA catalogs',
      ),
    }
  }
}

// ---------------------------------------------------------------------------
// Composite: Full storefront verification
// ---------------------------------------------------------------------------

/**
 * Performs a comprehensive read-only verification of the FLYONGO native
 * WhatsApp storefront eligibility for a given WABA.
 *
 * Steps:
 *  1. Read WABA commerce settings (linked catalog, cart, storefront flags)
 *  2. List linked catalogs via product_catalogs edge
 *  3. Assess eligibility and produce recommended actions
 *
 * This function NEVER writes to Meta. It only reads.
 */
export async function verifyWhatsAppStorefront(params: {
  wabaId: string
  accessToken: string
  fetchFn?: typeof fetch
}): Promise<StorefrontVerificationResult> {
  const { wabaId, accessToken, fetchFn = fetch } = params
  const checkedAt = new Date().toISOString()

  // Run both reads in parallel
  const [commerceResult, catalogsResult] = await Promise.all([
    readWabaCommerceSettings({ wabaId, accessToken, fetchFn }),
    listWabaCatalogs({ wabaId, accessToken, fetchFn }),
  ])

  const recommendedActions: string[] = []
  let overallStatus: OverallStorefrontStatus = 'unknown'
  let legacyConflictNoted = false

  // Correlate WABA product_catalogs when commerce_settings omits catalog_id
  const primaryLinkedCatalog = catalogsResult.catalogs[0]
  if (!commerceResult.linked_catalog_id && primaryLinkedCatalog?.id) {
    commerceResult.linked_catalog_id = primaryLinkedCatalog.id
    commerceResult.linked_catalog_name = primaryLinkedCatalog.name || null
    if (primaryLinkedCatalog.id === LEGACY_CONFLICT_CATALOG_ID) {
      commerceResult.eligibility_status = 'existing_catalog_conflict'
    } else if (commerceResult.eligibility_status === 'not_linked') {
      commerceResult.eligibility_status = 'eligible'
    }
  }

  // Assess overall status
  if (commerceResult.eligibility_status === 'existing_catalog_conflict') {
    overallStatus = 'existing_catalog_conflict'
    legacyConflictNoted = true
    recommendedActions.push(
      'The legacy catalog 643257817184779 is currently linked. ' +
      'Do NOT delete or unlink it without Meta support guidance. ' +
      'Consider raising a Meta Business Support ticket to resolve the association conflict.',
    )
    recommendedActions.push(
      'Evaluate creating a new dedicated FLYONGO Travel Storefront catalog ' +
      'with a commerce (non-travel-vertical) product type for native WhatsApp storefront use.',
    )
  } else if (commerceResult.eligibility_status === 'unsupported_smb_operation') {
    overallStatus = 'unsupported_smb_operation'
    recommendedActions.push(
      'This WABA/number returned an SMB or coexistence operation restriction. ' +
      'Keep native commerce operations on the primary Cloud API WABA (1837201667431153).',
    )
  } else if (commerceResult.eligibility_status === 'permission_denied') {
    overallStatus = 'insufficient_permissions'
    recommendedActions.push(
      'Ensure the System User has catalog_management and whatsapp_business_management permissions.',
    )
    recommendedActions.push(
      'Verify the access token is a valid System User token assigned to the BijayaAdmin system user.',
    )
  } else if (commerceResult.eligibility_status === 'not_linked') {
    overallStatus = 'not_linked_to_whatsapp'
    recommendedActions.push(
      'No catalog is linked to this WABA. To link a catalog, use Meta Commerce Manager ' +
      'or the Graph API (requires owner approval, never auto-performed by FLYONGO CRM).',
    )
    recommendedActions.push(
      'Note: Travel vertical catalogs (flights/hotels/destinations) have limited native ' +
      'WhatsApp storefront support. A commerce-category catalog is recommended for the ' +
      'native storefront experience. Travel catalogs are best used via WhatsApp Flows.',
    )
  } else if (commerceResult.eligibility_status === 'eligible') {
    if (commerceResult.linked_catalog_id) {
      overallStatus = commerceResult.storefront_enabled ? 'connected' : 'access_verified'
      if (!commerceResult.storefront_enabled) {
        recommendedActions.push(
          'Catalog is linked but storefront visibility is hidden. ' +
          'Enable storefront in WhatsApp Manager → Commerce Settings (requires approval).',
        )
      }
      if (!commerceResult.cart_enabled) {
        recommendedActions.push(
          'Cart is currently disabled. For travel services, this is RECOMMENDED ' +
          'since travel items require fresh availability and confirmed quotation before booking.',
        )
      }
    } else {
      overallStatus = 'not_linked_to_whatsapp'
    }
  } else {
    overallStatus = 'unknown'
    recommendedActions.push(
      'Could not determine storefront eligibility. Check access token permissions and retry.',
    )
  }

  // Check if travel vertical catalogs are linked
  const travelVerticals = new Set(['flights', 'destinations', 'hotels'])
  const linkedTravelCatalogs = catalogsResult.catalogs.filter(
    (c) => c.vertical && travelVerticals.has(c.vertical),
  )
  if (linkedTravelCatalogs.length > 0) {
    recommendedActions.push(
      `Travel vertical catalog(s) detected as linked: ${linkedTravelCatalogs.map((c) => `${c.name} (${c.vertical})`).join(', ')}. ` +
      'Note: Native WhatsApp storefront (catalog browse in chat) has limited support for ' +
      'travel verticals. Use WhatsApp Flows for the full interactive travel booking experience.',
    )
  }

  // Note on catalog limit
  if (catalogsResult.catalogs.length > 1) {
    recommendedActions.push(
      `Multiple catalogs linked to WABA (${catalogsResult.catalogs.length}). ` +
      'Meta allows only one catalog per WABA for native storefront. ' +
      'Review and consolidate linkages in Commerce Manager.',
    )
  }

  return {
    overall_status: overallStatus,
    waba_id: wabaId,
    commerce_settings: commerceResult,
    linked_catalogs: catalogsResult.catalogs,
    legacy_conflict_noted: legacyConflictNoted,
    recommended_actions: recommendedActions,
    checked_at: checkedAt,
  }
}

// ---------------------------------------------------------------------------
// Legacy conflict support escalation drafter
// ---------------------------------------------------------------------------

/**
 * Returns a redacted Meta support escalation template for the
 * legacy catalog conflict (643257817184779).
 *
 * This never reveals access tokens or secrets.
 */
export function draftLegacyCatalogSupportEscalation(): string {
  return `
META BUSINESS SUPPORT ESCALATION — FLYONGO CATALOG ASSOCIATION CONFLICT

Business Portfolio:  flyongo.travel
Business ID:         1054383163296505
Application:         FLYONGOapi (App ID: 1696046812108402)
Primary WABA:        flyongo.whatsapp (WABA ID: 1837201667431153)
Issue Catalog:       643257817184779 (Legacy WhatsApp Product Catalog)

ISSUE DESCRIPTION:
The legacy catalog 643257817184779 returns permission and/or existing-link
conflict errors when attempting to verify or link it to our WhatsApp Business
Account. We wish to understand the current ownership and association status
of this catalog, and whether it can be safely unlinked or transferred without
disrupting our production WhatsApp Business Account.

AUTHORIZED ASSETS (do not modify these):
- FLYONGO Flights catalog:      1436591104894273 (vertical: flights)
- FLYONGO Destinations catalog: 1159414086477789 (vertical: destinations)
- FLYONGO Hotels catalog:       1138599052372304 (vertical: hotels)

REQUESTED ACTIONS:
1. Confirm current ownership and association status of catalog 643257817184779.
2. Advise whether a safe path exists to unlink or resolve the conflict.
3. Confirm whether the three travel catalogs above can be linked to WABA
   1837201667431153 for native WhatsApp catalog messages.
4. Advise on native storefront eligibility for travel vertical catalogs in India.

We do NOT request any automatic changes. We require information only.
`.trim()
}
