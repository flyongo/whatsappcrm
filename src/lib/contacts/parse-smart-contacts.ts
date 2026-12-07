import { parseContactPhoneInput } from '@/lib/whatsapp/phone-utils'
import { normalizeKey } from './dedupe'
import type { ParsedContactRow } from './parse-contact-csv'

export type SmartImportFormat = 'vcf' | 'whatsapp_group_txt' | 'smart_paste'

export interface SmartParseResult {
  format: SmartImportFormat
  rows: ParsedContactRow[]
  duplicateCount: number
  invalidCount: number
}

function cleanPhoneCandidate(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const parsed = parseContactPhoneInput(trimmed)
  if (!parsed) return null
  const digits = parsed.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null
  return parsed
}

/**
 * Parses vCard (.vcf 2.1 / 3.0 / 4.0) exports from Android, iPhone, or Google Contacts.
 */
export function parseVcfContacts(vcfText: string): SmartParseResult {
  const cards = vcfText.split(/BEGIN:VCARD/i).slice(1)
  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()
  let duplicateCount = 0
  let invalidCount = 0

  for (const card of cards) {
    const lines = card
      .replace(/\r\n[ \t]/g, '')
      .replace(/\n[ \t]/g, '')
      .split(/\r?\n/)

    let name = ''
    let phone: string | null = null
    let email = ''
    let company = ''
    const tags: string[] = []

    for (const line of lines) {
      const colonIdx = line.indexOf(':')
      if (colonIdx === -1) continue
      const rawKey = line.slice(0, colonIdx).toUpperCase()
      const val = line.slice(colonIdx + 1).trim()
      if (!val) continue

      const baseKey = rawKey.split(';')[0]
      if (baseKey === 'FN' && !name) {
        name = val
      } else if (baseKey === 'N' && !name) {
        const parts = val.split(';').map((p) => p.trim()).filter(Boolean)
        if (parts.length > 0) name = parts.reverse().join(' ')
      } else if (baseKey === 'TEL' && !phone) {
        phone = cleanPhoneCandidate(val)
      } else if (baseKey === 'EMAIL' && !email) {
        email = val
      } else if (baseKey === 'ORG' && !company) {
        company = val.split(';')[0].trim()
      } else if (baseKey === 'CATEGORIES') {
        for (const cat of val.split(',')) {
          const c = cat.trim()
          if (c) tags.push(c)
        }
      }
    }

    if (!phone) {
      invalidCount += 1
      continue
    }
    const key = normalizeKey(phone)
    if (seen.has(key)) {
      duplicateCount += 1
      continue
    }
    seen.add(key)

    rows.push({
      name: name || phone,
      phone,
      email,
      company,
      tagNames: tags,
    })
  }

  return { format: 'vcf', rows, duplicateCount, invalidCount }
}

/**
 * Parses WhatsApp Group Chat Export (.txt) OR bulk pasted phone/name lines.
 * Supports:
 *   - WhatsApp export lines: "[12/05/26, 10:30 AM] +91 98765 43210: message"
 *   - WhatsApp Android lines: "12/05/2026, 10:30 - +91 98765 43210: message"
 *   - Smart paste lines: "Rahul Sharma, +919876543210" or "+91 98765 43210"
 */
export function parseWhatsAppGroupOrBulkText(
  rawText: string,
  defaultTag?: string,
): SmartParseResult {
  const isVcf = /BEGIN:VCARD/i.test(rawText)
  if (isVcf) return parseVcfContacts(rawText)

  const lines = rawText.split(/\r?\n/)
  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()
  let duplicateCount = 0
  let invalidCount = 0
  let looksLikeWaExport = false

  const waBracketRe = /^\[?\d{1,2}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?\]?\s*(?:-|\])?\s*([^:]+):/i
  const phoneExtractRe = /(\+?\d[\d\s\-()]{6,18}\d)/g

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    const waMatch = line.match(waBracketRe)
    if (waMatch) {
      looksLikeWaExport = true
      const sender = waMatch[1].trim()
      const phone = cleanPhoneCandidate(sender)
      if (!phone) continue
      const key = normalizeKey(phone)
      if (seen.has(key)) {
        duplicateCount += 1
        continue
      }
      seen.add(key)
      rows.push({
        name: sender,
        phone,
        email: '',
        company: '',
        tagNames: defaultTag ? [defaultTag] : [],
      })
      continue
    }

    const matches = [...line.matchAll(phoneExtractRe)]
    if (matches.length === 0) {
      invalidCount += 1
      continue
    }

    for (const m of matches) {
      const phone = cleanPhoneCandidate(m[1])
      if (!phone) {
        invalidCount += 1
        continue
      }
      const key = normalizeKey(phone)
      if (seen.has(key)) {
        duplicateCount += 1
        continue
      }
      seen.add(key)

      const remainder = line
        .replace(m[0], '')
        .replace(/[,;\t|]+/g, ' ')
        .trim()
      const emailMatch = remainder.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)
      const email = emailMatch ? emailMatch[0] : ''
      const name = remainder.replace(email, '').trim()

      rows.push({
        name: name || phone,
        phone,
        email,
        company: '',
        tagNames: defaultTag ? [defaultTag] : [],
      })
    }
  }

  return {
    format: looksLikeWaExport ? 'whatsapp_group_txt' : 'smart_paste',
    rows,
    duplicateCount,
    invalidCount,
  }
}
