import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'

// Singleton instance — one client shared across the whole browser session.
// Creating multiple clients causes auth-lock contention ("Lock was released
// because another request stole it") and intermittent fetch failures.
let browserClient: SupabaseClient | undefined

export function createClient(): SupabaseClient {
  if (browserClient) return browserClient

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  // During build-time static prerendering (`next build` in isolated Preview
  // environments without Supabase env vars), Client Components still execute
  // their render body on the server. Defer the missing-config failure until
  // browser hydration or an actual client call instead of crashing prerender.
  if (typeof window === 'undefined' && (!url || !anonKey)) {
    return new Proxy({} as SupabaseClient, {
      get(_target, prop) {
        if (prop === 'then') return undefined
        throw new Error(
          '@supabase/ssr: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required in the browser runtime.'
        )
      },
    })
  }

  browserClient = createBrowserClient(url!, anonKey!)

  return browserClient
}
