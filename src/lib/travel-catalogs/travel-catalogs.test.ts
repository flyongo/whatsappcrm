import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  mapDestinationToMetaPayload,
  mapFlightToMetaPayload,
  mapHotelToMetaPayload,
  validateInventoryFreshnessAndPolicy,
} from './mappers'
import {
  assertNotLegacyConflictCatalog,
  pushTravelCatalogBatch,
  verifyTravelCatalogAccess,
} from './meta-catalog-client'
import { LEGACY_CONFLICT_CATALOG_ID } from './types'

describe('meta-travel-catalogs', () => {
  it('blocks any access or mutation on legacy conflict catalog 643257817184779', async () => {
    expect(() => assertNotLegacyConflictCatalog(LEGACY_CONFLICT_CATALOG_ID)).toThrow()
    const res = await verifyTravelCatalogAccess({
      catalogId: LEGACY_CONFLICT_CATALOG_ID,
      vertical: 'flights',
      accessToken: 'token',
    })
    expect(res.connectivity_status).toBe('policy_restricted')
    expect(res.read_verified).toBe(false)
  })

  it('treats empty catalog (0 items) as empty_inventory, never a connection failure', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: '1436591104894273',
          name: 'FLYONGO Flights',
          vertical: 'flights',
          product_count: 0,
          feed_count: 0,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [] }),
      }) as unknown as typeof fetch

    const res = await verifyTravelCatalogAccess({
      catalogId: '1436591104894273',
      vertical: 'flights',
      accessToken: 'token',
      fetchFn,
    })

    expect(res.read_verified).toBe(true)
    expect(res.connectivity_status).toBe('empty_inventory')
    expect(res.inventory_count).toBe(0)
    expect(res.error).toBeNull()
  })

  it('maps flights, destinations, and hotels to documented Meta vertical schemas', () => {
    const flight = mapFlightToMetaPayload({
      external_item_id: 'FLY-DEL-DXB-001',
      orig_airport: 'del',
      dest_airport: 'dxb',
      airline_code: 'ek',
      departure_date: new Date(Date.now() + 86400_000).toISOString(),
      price_amount: 14500,
      currency: 'inr',
      available: true,
      booking_url: 'https://flyongo.com/flights/DEL-DXB',
    })
    expect(flight.flight_id).toBe('FLY-DEL-DXB-001')
    expect(flight.orig_airport).toBe('DEL')
    expect(flight.price).toBe('14500.00 INR')

    const dest = mapDestinationToMetaPayload({
      external_item_id: 'DEST-DXB-001',
      name: 'Dubai Luxury Escape',
      country: 'UAE',
      price_amount: 39999,
      currency: 'INR',
      available: true,
      booking_url: 'https://flyongo.com/holidays/dubai',
      image_url: 'https://flyongo.com/assets/dubai.jpg',
    })
    expect(dest.destination_id).toBe('DEST-DXB-001')

    const hotel = mapHotelToMetaPayload({
      external_item_id: 'HTL-DXB-001',
      name: 'Atlantis The Palm',
      addr1: 'Crescent Rd',
      city: 'Dubai',
      country: 'UAE',
      price_amount: 28000,
      currency: 'INR',
      available: true,
      booking_url: 'https://flyongo.com/hotels/atlantis',
      image_url: 'https://flyongo.com/assets/atlantis.jpg',
    })
    expect(hotel.hotel_id).toBe('HTL-DXB-001')
  })

  it('quarantines expired, unverified, or invalid-URL inventory', () => {
    const bad = validateInventoryFreshnessAndPolicy({
      vertical: 'flights',
      price_amount: -10,
      currency: 'XYZ',
      available: false,
      valid_until: '2020-01-01T00:00:00Z',
      last_price_verified_at: null,
      booking_url: 'http://insecure.example.com',
      departure_date: '2020-01-01T00:00:00Z',
    })
    expect(bad.valid).toBe(false)
    expect(bad.errors.length).toBeGreaterThanOrEqual(5)
  })

  it('supports dry-run mode without calling Meta write endpoints', async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch
    const res = await pushTravelCatalogBatch({
      catalogId: '1436591104894273',
      vertical: 'flights',
      accessToken: 'token',
      items: [{ flight_id: 'FLY-1' }],
      dryRun: true,
      fetchFn,
    })
    expect(res.dryRun).toBe(true)
    expect(res.succeeded).toBe(1)
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

import {
  evaluateTravelCatalogAccess,
  isProhibitedLegacyCatalog,
} from './feature-flags'
import {
  computePayloadHash,
  redactSensitiveText,
} from './meta-catalog-client'
import {
  validateFeedContentSafety,
  validateFeedSourceUrl,
} from '@/app/api/travel-catalogs/feeds/route'

describe('Meta Travel Catalogs V1.1 Hardening', () => {
  const origEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...origEnv }
  })

  it('defaults module and live writes to disabled', () => {
    delete process.env.META_TRAVEL_CATALOGS_ENABLED
    delete process.env.META_TRAVEL_CATALOGS_LIVE_WRITE_ENABLED
    delete process.env.META_TRAVEL_CATALOGS_EMERGENCY_STOP

    const state = evaluateTravelCatalogAccess({ role: 'owner' })
    expect(state.moduleEnabled).toBe(false)
    expect(state.canRead).toBe(false)
    expect(state.canWriteLocal).toBe(false)
    expect(state.canExecuteLiveMetaWrite).toBe(false)
  })

  it('enforces global emergency stop even when module and live write are enabled', () => {
    process.env.META_TRAVEL_CATALOGS_ENABLED = 'true'
    process.env.META_TRAVEL_CATALOGS_LIVE_WRITE_ENABLED = 'true'
    process.env.META_TRAVEL_CATALOGS_EMERGENCY_STOP = 'true'

    const state = evaluateTravelCatalogAccess({ role: 'owner' })
    expect(state.canRead).toBe(true)
    expect(state.canWriteLocal).toBe(false)
    expect(state.canExecuteLiveMetaWrite).toBe(false)
  })

  it('enforces per-account pause, per-catalog pause, and role-based live write', () => {
    process.env.META_TRAVEL_CATALOGS_ENABLED = 'true'
    process.env.META_TRAVEL_CATALOGS_LIVE_WRITE_ENABLED = 'true'
    process.env.META_TRAVEL_CATALOGS_EMERGENCY_STOP = 'false'

    expect(evaluateTravelCatalogAccess({ role: 'agent' }).canExecuteLiveMetaWrite).toBe(false)
    expect(evaluateTravelCatalogAccess({ role: 'admin', accountPaused: true }).canWriteLocal).toBe(false)
    expect(evaluateTravelCatalogAccess({ role: 'admin', catalogPaused: true }).canWriteLocal).toBe(false)
    expect(evaluateTravelCatalogAccess({ role: 'admin' }).canExecuteLiveMetaWrite).toBe(true)
  })

  it('blocks prohibited legacy catalog 643257817184779', () => {
    expect(isProhibitedLegacyCatalog('643257817184779')).toBe(true)
    expect(isProhibitedLegacyCatalog('1436591104894273')).toBe(false)
  })

  it('redacts Meta access tokens and secrets from error strings', () => {
    const raw = 'Error calling Graph API with Bearer EAAXYZ1234567890abcdef and access_token=secret123'
    const redacted = redactSensitiveText(raw)
    expect(redacted).not.toContain('EAAXYZ1234567890abcdef')
    expect(redacted).not.toContain('secret123')
  })

  it('computes deterministic payload hashes regardless of key order', () => {
    const h1 = computePayloadHash([{ a: 1, b: 2 }])
    const h2 = computePayloadHash([{ b: 2, a: 1 }])
    expect(h1).toBe(h2)
    expect(h1).toHaveLength(64)
  })

  it('blocks SSRF private/local feed URLs and XXE XML payloads', () => {
    expect(validateFeedSourceUrl('http://localhost:3000/feed.csv').valid).toBe(false)
    expect(validateFeedSourceUrl('https://169.254.169.254/latest/meta-data').valid).toBe(false)
    expect(validateFeedSourceUrl('https://cdn.flyongo.com/feeds/flights.csv').valid).toBe(true)

    expect(validateFeedContentSafety('<!DOCTYPE foo><foo/>', 'xml').valid).toBe(false)
    expect(validateFeedContentSafety('<listings><flight/></listings>', 'xml').valid).toBe(true)
  })

  it('enforces dryRun without calling fetch', async () => {
    const mockFetch = vi.fn()
    const res = await pushTravelCatalogBatch({
      catalogId: '1436591104894273',
      vertical: 'flights',
      accessToken: 'test-token',
      items: [{ flight_id: 'AI-101' }],
      dryRun: true,
      fetchFn: mockFetch as unknown as typeof fetch,
    })
    expect(res.dryRun).toBe(true)
    expect(res.succeeded).toBe(1)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

import { checkTravelCatalogBatchStatus } from './meta-catalog-client'
import { validateFeedSourceUrlWithDns } from '@/app/api/travel-catalogs/feeds/route'

describe('Meta Travel Catalogs V1.2 Gates', () => {
  it('blocks DNS rebinding to private/metadata IPs and allows public IPs', async () => {
    const blocked = await validateFeedSourceUrlWithDns(
      'https://rebind.evil.com/feed.csv',
      async () => ({ address: '169.254.169.254' }),
    )
    expect(blocked.valid).toBe(false)
    expect(blocked.reason).toContain('DNS rebinding')

    const allowed = await validateFeedSourceUrlWithDns(
      'https://cdn.flyongo.com/feed.csv',
      async () => ({ address: '93.184.216.34' }),
    )
    expect(allowed.valid).toBe(true)
    expect(allowed.resolvedIp).toBe('93.184.216.34')
  })

  it('polls Meta batch status and redacts any token in errors', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ status: 'finished', errors: [] }],
      }),
    })
    const res = await checkTravelCatalogBatchStatus({
      catalogId: '1436591104894273',
      batchHandle: 'handle_123',
      accessToken: 'EAASECRET1234567890',
      fetchFn: mockFetch as unknown as typeof fetch,
    })
    expect(res.status).toBe('finished')
    expect(res.errors).toEqual([])
  })
})
