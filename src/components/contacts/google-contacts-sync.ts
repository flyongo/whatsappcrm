import { parseContactPhoneInput } from '@/lib/whatsapp/phone-utils'
import { normalizeKey } from '@/lib/contacts/dedupe'
import type { ParsedContactRow } from '@/lib/contacts/parse-contact-csv'

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (resp: { access_token?: string; error?: string }) => void
          }) => { requestAccessToken: () => void }
        }
      }
    }
  }
}

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser only'))
  }
  if (window.google?.accounts?.oauth2) return Promise.resolve()

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    )
    if (existing) {
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () =>
        reject(new Error('Failed to load Google Identity Services')),
      )
      return
    }
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () =>
      reject(new Error('Failed to load Google Identity Services'))
    document.head.appendChild(script)
  })
}

export async function fetchGoogleContactsViaOAuth(
  clientId: string,
): Promise<ParsedContactRow[]> {
  await loadGisScript()
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) {
    throw new Error('Google OAuth client unavailable')
  }

  const accessToken = await new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: 'https://www.googleapis.com/auth/contacts.readonly',
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || 'Google sign-in cancelled'))
          return
        }
        resolve(resp.access_token)
      },
    })
    client.requestAccessToken()
  })

  const res = await fetch(
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,phoneNumbers,emailAddresses,organizations&pageSize=1000',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  )
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Google Contacts API error (${res.status}): ${errText.slice(0, 140)}`)
  }

  const data = (await res.json()) as {
    connections?: Array<{
      names?: Array<{ displayName?: string }>
      phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>
      emailAddresses?: Array<{ value?: string }>
      organizations?: Array<{ name?: string }>
    }>
  }

  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()

  for (const person of data.connections ?? []) {
    const rawPhone =
      person.phoneNumbers?.[0]?.canonicalForm ||
      person.phoneNumbers?.[0]?.value ||
      ''
    const parsed = parseContactPhoneInput(rawPhone)
    if (!parsed) continue
    const key = normalizeKey(parsed)
    if (seen.has(key)) continue
    seen.add(key)

    rows.push({
      name: person.names?.[0]?.displayName?.trim() || parsed,
      phone: parsed,
      email: person.emailAddresses?.[0]?.value?.trim() || '',
      company: person.organizations?.[0]?.name?.trim() || '',
      tagNames: ['Google-Contacts'],
    })
  }

  return rows
}
