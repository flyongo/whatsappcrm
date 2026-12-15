import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireRole: vi.fn(),
  maybeSingle: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: h.requireRole,
  toErrorResponse: (err: unknown) =>
    new Response(JSON.stringify({ error: String(err) }), { status: 500 }),
}))

import { GET } from './route'

function makeSupabaseMock() {
  return {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: h.maybeSingle,
          })),
        })),
      })),
    })),
  }
}

describe('GET /api/account/availability', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.requireRole.mockResolvedValue({
      supabase: makeSupabaseMock(),
      accountId: 'acc-1',
      userId: 'user-1',
    })
  })

  it('defaults to online when no member_presence row exists', async () => {
    h.maybeSingle.mockResolvedValue({ data: null })
    const res = await GET()
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      availability: 'online',
      last_seen_at: null,
    })
  })

  it('defaults to online when an old away row is stale (> 10 minutes)', async () => {
    const staleIso = new Date(Date.now() - 20 * 60 * 1000).toISOString()
    h.maybeSingle.mockResolvedValue({
      data: { status: 'away', last_seen_at: staleIso },
    })
    const res = await GET()
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      availability: 'online',
      last_seen_at: staleIso,
    })
  })

  it('preserves recent away status within 10 minutes', async () => {
    const freshIso = new Date(Date.now() - 2 * 60 * 1000).toISOString()
    h.maybeSingle.mockResolvedValue({
      data: { status: 'away', last_seen_at: freshIso },
    })
    const res = await GET()
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({
      availability: 'away',
      last_seen_at: freshIso,
    })
  })
})
