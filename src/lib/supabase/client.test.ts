import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('createClient (browser Supabase factory)', () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const originalWindow = globalThis.window

  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    if (originalUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl
    }
    if (originalKey === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey
    }
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window
    } else {
      ;(globalThis as { window?: unknown }).window = originalWindow
    }
    vi.restoreAllMocks()
  })

  it('does not throw at instantiation during server prerender when env vars are missing, but fails closed if accessed', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    delete (globalThis as { window?: unknown }).window

    const { createClient } = await import('./client')
    const client = createClient()
    expect(client).toBeDefined()
    expect(() => (client as unknown as { auth: unknown }).auth).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY/
    )
  })

  it('fails closed in browser runtime when env vars are missing', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ;(globalThis as { window?: unknown }).window = {}

    const { createClient } = await import('./client')
    expect(() => createClient()).toThrow()
  })

  it('creates a real browser client when env vars are configured', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://synthetic.supabase.co'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-anon-key'

    const { createClient } = await import('./client')
    const client = createClient()
    expect(client).toBeDefined()
    expect(typeof client.auth).toBe('object')
  })
})
