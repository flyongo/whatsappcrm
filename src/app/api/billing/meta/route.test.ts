import { afterEach, expect, it, vi } from 'vitest'
import { GET } from './route'

const auth = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/account', () => ({ requireRole: auth, toErrorResponse: () => new Response(null, { status: 403 }) }))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'fixture-secret' }))
vi.mock('@/lib/whatsapp/meta-api', () => ({ META_API_BASE: 'https://graph.facebook.com/v27.0' }))
afterEach(() => vi.unstubAllGlobals())

it('requires administrator access before querying Meta', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  auth.mockRejectedValueOnce(new Error())
  expect((await GET()).status).toBe(403)
  expect(auth).toHaveBeenCalledWith('admin')
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  ['22', '0', { amount: 0, currency: 'INR' }],
  ['22', '124.25', { amount: 124.25, currency: 'INR' }],
  ['23', '124.25', null],
  ['22', '', null],
  ['22', null, null],
])('checks funding node %s with amount %s', async (id, amount, expected) => {
  const db = { from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: { waba_id: '11', access_token: 'encrypted' } }) }
  auth.mockResolvedValueOnce({ supabase: db, accountId: 'tenant' })
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ id: '11', primary_funding_id: '22' }))
    .mockResolvedValueOnce(Response.json({ id, credit_available: { amount, currency: 'INR' } })))
  const response = await GET()
  expect(db.eq).toHaveBeenCalledWith('account_id', 'tenant')
  const body = await response.json()
  expect(body.available).toEqual(expected)
  expect(JSON.stringify(body)).not.toContain('fixture-secret')
})
