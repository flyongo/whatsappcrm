import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  diagnosticFetch,
  diagnosticPhone,
  diagnosticWaba,
} from './diagnostic-transport'
import {
  pushTravelCatalogBatch,
  verifyTravelCatalogAccess,
} from './meta-catalog-client'
import {
  listWabaCatalogs,
  readWabaCommerceSettings,
} from './storefront-client'
import {
  listWabaPhoneNumbers,
  registerPhoneNumber,
  sendTextMessage,
  subscribeWabaToApp,
  verifyPhoneNumber,
} from '@/lib/whatsapp/meta-api'

describe('META_READ_ONLY_DIAGNOSTIC_MODE transport & lifecycle guards', () => {
  const originalMode = process.env.META_READ_ONLY_DIAGNOSTIC_MODE

  beforeEach(() => {
    process.env.META_READ_ONLY_DIAGNOSTIC_MODE = 'true'
  })

  afterEach(() => {
    if (originalMode === undefined) {
      delete process.env.META_READ_ONLY_DIAGNOSTIC_MODE
    } else {
      process.env.META_READ_ONLY_DIAGNOSTIC_MODE = originalMode
    }
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('permits only documented GETs on approved assets and filters unrelated data', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('1436591104894273?fields=')) {
        return Response.json({
          id: '1436591104894273',
          name: 'FLYONGO Flights',
          vertical: 'flights',
          product_count: 0,
          feed_count: 0,
          secret_extra: 'must-strip',
        })
      }
      if (url.includes('1436591104894273/flights?limit=1')) {
        return Response.json({ data: [{ id: 'f1', sensitive: 'strip' }] })
      }
      if (url.includes(`${diagnosticWaba}/product_catalogs`)) {
        return Response.json({
          data: [
            { id: '1436591104894273', name: 'FLYONGO Flights', vertical: 'flights' },
            { id: '643257817184779', name: 'Legacy', vertical: 'commerce' },
          ],
        })
      }
      if (url.includes(`${diagnosticPhone}/whatsapp_commerce_settings`)) {
        return Response.json({
          data: [{ is_catalog_visible: false, is_cart_enabled: false, catalog_id: '643257817184779' }],
        })
      }
      return Response.json({}, { status: 404 })
    })

    const catResult = await verifyTravelCatalogAccess({
      catalogId: '1436591104894273',
      vertical: 'flights',
      accessToken: 'synthetic-token',
      fetchFn: mockFetch as typeof fetch,
    })
    expect(catResult.read_verified).toBe(true)
    expect(catResult.write_verified).toBe(false)

    const wabaCatalogs = await listWabaCatalogs({
      wabaId: diagnosticWaba,
      accessToken: 'synthetic-token',
      fetchFn: mockFetch as typeof fetch,
    })
    expect(wabaCatalogs.catalogs.map((c) => c.id)).toEqual(['1436591104894273'])

    const commerce = await readWabaCommerceSettings({
      wabaId: diagnosticWaba,
      phoneNumberId: diagnosticPhone,
      accessToken: 'synthetic-token',
      fetchFn: mockFetch as typeof fetch,
    })
    expect(commerce.cart_enabled).toBe(false)
    expect(commerce.linked_catalog_id).toBeNull()
  })

  it('blocks legacy catalog, secondary WABA, POST mutations, and query tokens with zero fetch calls', async () => {
    const mockFetch = vi.fn()
    const guarded = diagnosticFetch(mockFetch as typeof fetch)

    await expect(
      guarded('https://graph.facebook.com/v27.0/643257817184779?fields=id,name,vertical,product_count,feed_count', {
        headers: { Authorization: 'Bearer tok' },
      }),
    ).rejects.toThrow('Diagnostic request denied')

    await expect(
      guarded('https://graph.facebook.com/v27.0/102570672763419/product_catalogs?fields=id,name,vertical', {
        headers: { Authorization: 'Bearer tok' },
      }),
    ).rejects.toThrow('Diagnostic request denied')

    await expect(
      guarded(`https://graph.facebook.com/v27.0/${diagnosticPhone}/whatsapp_commerce_settings`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok' },
        body: JSON.stringify({ is_cart_enabled: true }),
      }),
    ).rejects.toThrow('Diagnostic request denied')

    await expect(
      guarded(`https://graph.facebook.com/v27.0/${diagnosticPhone}?fields=id&access_token=secret`, {
        headers: { Authorization: 'Bearer tok' },
      }),
    ).rejects.toThrow('Diagnostic request denied')

    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('blocks registerPhoneNumber, subscribeWabaToApp, sendTextMessage, and live batch writes', async () => {
    const mockFetch = vi.fn()
    vi.stubGlobal('fetch', mockFetch)

    await expect(
      registerPhoneNumber({ phoneNumberId: diagnosticPhone, accessToken: 'tok', pin: '123456' }),
    ).rejects.toThrow('Diagnostic request denied')

    await expect(
      subscribeWabaToApp({ wabaId: diagnosticWaba, accessToken: 'tok' }),
    ).rejects.toThrow('Diagnostic request denied')

    await expect(
      sendTextMessage({ phoneNumberId: diagnosticPhone, accessToken: 'tok', to: '919999999999', text: 'hi' }),
    ).rejects.toThrow('Diagnostic request denied')

    await expect(
      pushTravelCatalogBatch({
        catalogId: '1436591104894273',
        vertical: 'flights',
        accessToken: 'tok',
        items: [{ id: '1' }],
        dryRun: false,
        fetchFn: mockFetch as typeof fetch,
      }),
    ).rejects.toThrow('Live catalog batch writes are blocked')

    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('constrains verifyPhoneNumber and listWabaPhoneNumbers to minimal ?fields=id GETs', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `https://graph.facebook.com/v27.0/${diagnosticPhone}?fields=id`) {
        return Response.json({ id: diagnosticPhone })
      }
      if (url === `https://graph.facebook.com/v27.0/${diagnosticWaba}/phone_numbers?fields=id`) {
        return Response.json({ data: [{ id: diagnosticPhone }] })
      }
      return Response.json({}, { status: 404 })
    })
    vi.stubGlobal('fetch', mockFetch)

    const phone = await verifyPhoneNumber({ phoneNumberId: diagnosticPhone, accessToken: 'tok' })
    expect(phone.id).toBe(diagnosticPhone)

    const nums = await listWabaPhoneNumbers({ wabaId: diagnosticWaba, accessToken: 'tok' })
    expect(nums.map((n) => n.id)).toEqual([diagnosticPhone])
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('fails closed on verify-registration, outbound send, dispatch, and cron routes in diagnostic mode', async () => {
    const { GET: verifyReg } = await import('@/app/api/whatsapp/config/verify-registration/route')
    const { POST: sendPost } = await import('@/app/api/whatsapp/send/route')
    const { POST: dispatchPost } = await import('@/app/api/whatsapp/broadcast/dispatch/route')
    const { GET: travelCron } = await import('@/app/api/travel/cron/route')
    const { GET: flowsCron } = await import('@/app/api/flows/cron/route')
    const { GET: autoCron } = await import('@/app/api/automations/cron/route')
    const { GET: bcCron } = await import('@/app/api/broadcasts/cron/route')

    for (const res of await Promise.all([
      verifyReg(),
      sendPost(new Request('http://localhost/api/whatsapp/send', { method: 'POST' })),
      dispatchPost(new Request('http://localhost/api/whatsapp/broadcast/dispatch', { method: 'POST' })),
      travelCron(new Request('http://localhost/api/travel/cron')),
      flowsCron(new Request('http://localhost/api/flows/cron')),
      autoCron(new Request('http://localhost/api/automations/cron')),
      bcCron(new Request('http://localhost/api/broadcasts/cron')),
    ])) {
      expect(res.status).toBe(403)
    }
  })

  it('allows only approved catalog batch writes while keeping sends, registration, and cron blocked in isolated publication mode', async () => {
    delete process.env.META_READ_ONLY_DIAGNOSTIC_MODE
    process.env.META_ISOLATED_CATALOG_PUBLICATION_MODE = 'true'
    try {
      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === 'https://graph.facebook.com/v27.0/1436591104894273/flights' && init?.method === 'POST') {
          return Response.json({ handles: ['batch-handle-1'] })
        }
        return Response.json({}, { status: 404 })
      })
      vi.stubGlobal('fetch', mockFetch)

      const batchRes = await pushTravelCatalogBatch({
        catalogId: '1436591104894273',
        vertical: 'flights',
        accessToken: 'synthetic-token',
        items: [{ flight_id: 'FL-1', orig_airport: 'DEL', dest_airport: 'BOM' }],
        dryRun: false,
        fetchFn: mockFetch as typeof fetch,
      })
      expect(batchRes.dryRun).toBe(false)
      expect(batchRes.succeeded).toBe(1)
      expect(batchRes.batchHandle).toBe('batch-handle-1')
      expect(mockFetch).toHaveBeenCalledTimes(1)

      await expect(
        sendTextMessage({ phoneNumberId: diagnosticPhone, accessToken: 'tok', to: '919999999999', text: 'hi' }),
      ).rejects.toThrow('Diagnostic request denied')

      await expect(
        registerPhoneNumber({ phoneNumberId: diagnosticPhone, accessToken: 'tok', pin: '123456' }),
      ).rejects.toThrow('Diagnostic request denied')

      await expect(
        subscribeWabaToApp({ wabaId: diagnosticWaba, accessToken: 'tok' }),
      ).rejects.toThrow('Diagnostic request denied')

      expect(mockFetch).toHaveBeenCalledTimes(1)

      const { POST: sendPost } = await import('@/app/api/whatsapp/send/route')
      const { GET: travelCron } = await import('@/app/api/travel/cron/route')
      expect((await sendPost(new Request('http://localhost/api/whatsapp/send', { method: 'POST' }))).status).toBe(403)
      expect((await travelCron(new Request('http://localhost/api/travel/cron'))).status).toBe(403)
    } finally {
      delete process.env.META_ISOLATED_CATALOG_PUBLICATION_MODE
    }
  })
})
