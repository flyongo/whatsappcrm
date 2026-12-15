import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireRole: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: h.requireRole,
  toErrorResponse: (err: unknown) =>
    new Response(JSON.stringify({ error: String(err) }), { status: 500 }),
}))

import { GET, POST } from './route'

describe('/api/contacts/wa-bridge', () => {
  const originalUrl = process.env.WA_BRIDGE_URL
  const originalSecret = process.env.WA_BRIDGE_SECRET
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.clearAllMocks()
    h.requireRole.mockResolvedValue({ accountId: 'acc-tenant-42', userId: 'user-1' })
  })

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.WA_BRIDGE_URL
    else process.env.WA_BRIDGE_URL = originalUrl
    if (originalSecret === undefined) delete process.env.WA_BRIDGE_SECRET
    else process.env.WA_BRIDGE_SECRET = originalSecret
    globalThis.fetch = originalFetch
  })

  it('GET returns configured:false when WA_BRIDGE_URL is unset', async () => {
    delete process.env.WA_BRIDGE_URL
    const res = await GET()
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ configured: false, online: false })
  })

  it('GET probes WA_BRIDGE_URL with x-account-id and x-bridge-secret', async () => {
    process.env.WA_BRIDGE_URL = 'https://bridge.example.com'
    process.env.WA_BRIDGE_SECRET = 'super-secret'
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, status: 'disconnected', multiTenant: true }), {
        status: 200,
      }),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ configured: true, online: true, multiTenant: true })
    expect(JSON.stringify(body)).not.toContain('super-secret')
    expect(JSON.stringify(body)).not.toContain('bridge.example.com')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://bridge.example.com/health',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          'x-account-id': 'acc-tenant-42',
          'x-bridge-secret': 'super-secret',
        }),
      }),
    )
  })

  it('POST with bridge_url:"cloud" routes to WA_BRIDGE_URL with tenant header', async () => {
    process.env.WA_BRIDGE_URL = 'https://bridge.example.com'
    process.env.WA_BRIDGE_SECRET = 'super-secret'
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, status: 'qr_ready' }), { status: 200 }),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const req = new Request('http://localhost/api/contacts/wa-bridge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bridge_url: 'cloud', action: 'connect' }),
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://bridge.example.com/connect',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'x-account-id': 'acc-tenant-42',
          'x-bridge-secret': 'super-secret',
        }),
      }),
    )
  })
})
