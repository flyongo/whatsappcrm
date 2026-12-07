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
            callback: (resp: { access_token?: string; error?: string; error_description?: string }) => void
          }) => { requestAccessToken: () => void }
        }
      }
    }
  }
}

interface PeopleConnection {
  names?: Array<{ displayName?: string }>
  phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>
  emailAddresses?: Array<{ value?: string }>
  organizations?: Array<{ name?: string }>
}

interface PeopleConnectionsResponse {
  connections?: PeopleConnection[]
  otherContacts?: PeopleConnection[]
  nextPageToken?: string
}

function normalizeGooglePhone(raw: string, defaultCountryCode?: string): string | null {
  let trimmed = raw.trim()
  if (!trimmed) return null
  const cc = (defaultCountryCode || '').replace(/\D/g, '')
  const digits = trimmed.replace(/\D/g, '')
  if (cc && !trimmed.startsWith('+')) {
    if (digits.length === 10) trimmed = `+${cc}${digits}`
    else if (digits.length === 11 && digits.startsWith('0')) trimmed = `+${cc}${digits.slice(1)}`
  }
  return parseContactPhoneInput(trimmed)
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
  options?: { defaultCountryCode?: string; includeOtherContacts?: boolean },
): Promise<ParsedContactRow[]> {
  await loadGisScript()
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) {
    throw new Error('Google OAuth client unavailable')
  }

  const includeOther = options?.includeOtherContacts === true
  const scope = includeOther
    ? 'https://www.googleapis.com/auth/contacts.readonly https://www.googleapis.com/auth/contacts.other.readonly'
    : 'https://www.googleapis.com/auth/contacts.readonly'

  const accessToken = await new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          if (resp.error === 'access_denied') {
            reject(
              new Error(
                'Error 403 (access_denied): Add your Gmail under Google Cloud Console → Audience → Test users, or upload a Google .csv / .vcf export below.',
              ),
            )
            return
          }
          reject(
            new Error(
              resp.error_description || resp.error || 'Google sign-in cancelled',
            ),
          )
          return
        }
        resolve(resp.access_token)
      },
    })
    client.requestAccessToken()
  })

  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()

  const collectPeople = (list: PeopleConnection[] | undefined, tag: string) => {
    for (const person of list ?? []) {
      for (const phoneEntry of person.phoneNumbers ?? []) {
        const rawPhone = phoneEntry.canonicalForm || phoneEntry.value || ''
        const parsed = normalizeGooglePhone(rawPhone, options?.defaultCountryCode)
        if (!parsed) continue
        const key = normalizeKey(parsed)
        if (seen.has(key)) continue
        seen.add(key)

        rows.push({
          name: person.names?.[0]?.displayName?.trim() || parsed,
          phone: parsed,
          email: person.emailAddresses?.[0]?.value?.trim() || '',
          company: person.organizations?.[0]?.name?.trim() || '',
          tagNames: [tag],
        })
      }
    }
  }

  let pageToken: string | undefined
  let pageCount = 0

  do {
    const url = new URL(
      'https://people.googleapis.com/v1/people/me/connections',
    )
    url.searchParams.set(
      'personFields',
      'names,phoneNumbers,emailAddresses,organizations',
    )
    url.searchParams.set('pageSize', '1000')
    if (pageToken) url.searchParams.set('pageToken', pageToken)

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      if (res.status === 403 && /People API/i.test(errText)) {
        throw new Error(
          'Google People API is not enabled on this Cloud project. Open Google Cloud Console → APIs & Services → Enable "Google People API".',
        )
      }
      throw new Error(
        `Google Contacts API error (${res.status}): ${errText.slice(0, 140)}`,
      )
    }

    const data = (await res.json()) as PeopleConnectionsResponse
    collectPeople(data.connections, 'Google-Contacts')
    pageToken = data.nextPageToken
    pageCount += 1
  } while (pageToken && pageCount < 5)

  // Also fetch "Other Contacts" (Gmail interactions) if granted
  if (includeOther) {
    try {
      const otherRes = await fetch(
        'https://people.googleapis.com/v1/otherContacts?readMask=names,phoneNumbers,emailAddresses&pageSize=1000',
        { headers: { Authorization: `Bearer ${accessToken}` } },
      )
      if (otherRes.ok) {
        const otherData = (await otherRes.json()) as PeopleConnectionsResponse
        collectPeople(otherData.otherContacts, 'Google-Other-Contacts')
      }
    } catch {
      // ignore if otherContacts scope wasn't granted
    }
  }

  return rows
}

export function isDeviceContactPickerSupported(): boolean {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & {
    contacts?: { select?: unknown }
  }
  return typeof nav.contacts?.select === 'function'
}

export async function pickDeviceContacts(
  defaultCountryCode?: string,
): Promise<ParsedContactRow[]> {
  const nav = navigator as Navigator & {
    contacts?: {
      select: (
        props: Array<'name' | 'tel' | 'email'>,
        opts?: { multiple?: boolean },
      ) => Promise<
        Array<{
          name?: string[]
          tel?: string[]
          email?: string[]
        }>
      >
    }
  }

  if (typeof nav.contacts?.select !== 'function') {
    throw new Error(
      'Direct phone contact picker is only supported in Chrome on Android. Use .vcf export on iPhone or desktop.',
    )
  }

  const picked = await nav.contacts.select(['name', 'tel', 'email'], {
    multiple: true,
  })

  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()
  for (const item of picked) {
    for (const rawPhone of item.tel ?? []) {
      const parsed = normalizeGooglePhone(rawPhone, defaultCountryCode)
      if (!parsed) continue
      const key = normalizeKey(parsed)
      if (seen.has(key)) continue
      seen.add(key)

      rows.push({
        name: item.name?.[0]?.trim() || parsed,
        phone: parsed,
        email: item.email?.[0]?.trim() || '',
        company: '',
        tagNames: ['Phone-Contacts'],
      })
    }
  }
  return rows
}
