import { parseContactPhoneInput } from '@/lib/whatsapp/phone-utils'
import { normalizeKey } from './dedupe'
import type { ParsedContactRow } from './parse-contact-csv'

export type SmartImportFormat =
  | 'vcf'
  | 'google_csv'
  | 'whatsapp_group_txt'
  | 'smart_paste'

export interface SmartParseResult {
  format: SmartImportFormat
  rows: ParsedContactRow[]
  duplicateCount: number
  invalidCount: number
}

function cleanPhoneCandidate(
  raw: string,
  defaultCountryCode?: string,
): string | null {
  let trimmed = raw.trim()
  if (!trimmed) return null

  // Extract from wa.me/ or tel: links if present
  const waLinkMatch = trimmed.match(/(?:wa\.me\/|tel:)(\+?\d{7,15})/i)
  if (waLinkMatch) trimmed = waLinkMatch[1]

  const cc = (defaultCountryCode || '').replace(/\D/g, '')
  const rawDigits = trimmed.replace(/\D/g, '')

  // Apply default country code for 10-digit local numbers or 0-prefixed 11-digit numbers (e.g. India 09876543210)
  if (cc && !trimmed.startsWith('+')) {
    if (rawDigits.length === 10) {
      trimmed = `+${cc}${rawDigits}`
    } else if (rawDigits.length === 11 && rawDigits.startsWith('0')) {
      trimmed = `+${cc}${rawDigits.slice(1)}`
    }
  }

  const parsed = parseContactPhoneInput(trimmed)
  if (!parsed) return null
  const digits = parsed.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null
  return parsed
}

function decodeQuotedPrintable(input: string): string {
  const bytes: number[] = []
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      const code = input.charCodeAt(i)
      if (code < 128) {
        bytes.push(code)
      } else {
        const encoded = new TextEncoder().encode(input[i])
        bytes.push(...encoded)
      }
    }
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes))
  } catch {
    return input
  }
}

function unescapeVcfValue(val: string): string {
  return val
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim()
}

/**
 * Parses vCard (.vcf 2.1 / 3.0 / 4.0) exports from Android, iPhone, Samsung, or Google Contacts.
 */
export function parseVcfContacts(
  vcfText: string,
  defaultCountryCode?: string,
): SmartParseResult {
  // Unfold soft-wrapped QUOTED-PRINTABLE lines and RFC 6350 folded lines
  const normalizedVcf = vcfText
    .replace(/=\r?\n/g, '')
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')

  const cards = normalizedVcf.split(/BEGIN:VCARD/i).slice(1)
  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()
  let duplicateCount = 0
  let invalidCount = 0

  for (const card of cards) {
    const lines = card.split(/\r?\n/)

    let name = ''
    const phones: string[] = []
    let email = ''
    let company = ''
    const tags: string[] = []

    for (const line of lines) {
      const colonIdx = line.indexOf(':')
      if (colonIdx === -1) continue
      const rawKey = line.slice(0, colonIdx).toUpperCase()
      let val = line.slice(colonIdx + 1).trim()
      if (!val) continue

      if (rawKey.includes('QUOTED-PRINTABLE')) {
        val = decodeQuotedPrintable(val)
      }
      val = unescapeVcfValue(val)

      const baseKey = rawKey.split(';')[0]
      if (baseKey === 'FN' && !name) {
        name = val
      } else if (baseKey === 'N' && !name) {
        const parts = val.split(';').map((p) => p.trim()).filter(Boolean)
        if (parts.length > 0) name = parts.reverse().join(' ')
      } else if (baseKey === 'TEL') {
        const cand = cleanPhoneCandidate(val, defaultCountryCode)
        if (cand) phones.push(cand)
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

    if (phones.length === 0) {
      invalidCount += 1
      continue
    }

    for (const phone of phones) {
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
  }

  return { format: 'vcf', rows, duplicateCount, invalidCount }
}

function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}

/**
 * Parses Google Contacts CSV exports (`Phone 1 - Value`, `First Name`, `Organization Name`, etc.).
 */
export function parseGoogleContactsCsv(
  csvText: string,
  defaultCountryCode?: string,
  defaultTag?: string,
): SmartParseResult {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length < 2) {
    return { format: 'google_csv', rows: [], duplicateCount: 0, invalidCount: 0 }
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase())
  const idx = (name: string) => headers.findIndex((h) => h === name.toLowerCase())

  const nameIdx = idx('name')
  const firstIdx = idx('first name') !== -1 ? idx('first name') : idx('given name')
  const lastIdx = idx('last name') !== -1 ? idx('last name') : idx('family name')
  const orgIdx = idx('organization name') !== -1 ? idx('organization name') : idx('organization 1 - name')
  const emailIdx = idx('e-mail 1 - value')
  const labelIdx = idx('labels') !== -1 ? idx('labels') : idx('group membership')
  const phoneIdxs = headers
    .map((h, i) => (/^phone\s+\d+\s+-\s+value$/i.test(h) || h === 'mobile phone' || h === 'phone' ? i : -1))
    .filter((i) => i !== -1)

  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()
  let duplicateCount = 0
  let invalidCount = 0

  for (let r = 1; r < lines.length; r++) {
    const cols = splitCsvLine(lines[r])
    const fullName =
      (nameIdx !== -1 ? cols[nameIdx] : '') ||
      [firstIdx !== -1 ? cols[firstIdx] : '', lastIdx !== -1 ? cols[lastIdx] : '']
        .filter(Boolean)
        .join(' ')
        .trim()
    const company = orgIdx !== -1 ? cols[orgIdx] || '' : ''
    const email = emailIdx !== -1 ? cols[emailIdx] || '' : ''
    const rawLabels = labelIdx !== -1 ? cols[labelIdx] || '' : ''
    const rowTags = rawLabels
      .split(/:::|,/)
      .map((t) => t.replace(/^\*\s*/, '').trim())
      .filter((t) => t && t.toLowerCase() !== 'mycontacts')
    if (defaultTag) rowTags.push(defaultTag)

    let foundAny = false
    for (const pIdx of phoneIdxs) {
      const rawCell = cols[pIdx] || ''
      for (const part of rawCell.split(/:::/)) {
        const phone = cleanPhoneCandidate(part, defaultCountryCode)
        if (!phone) continue
        foundAny = true
        const key = normalizeKey(phone)
        if (seen.has(key)) {
          duplicateCount += 1
          continue
        }
        seen.add(key)
        rows.push({
          name: fullName || company || phone,
          phone,
          email,
          company,
          tagNames: [...new Set(rowTags)],
        })
      }
    }
    if (!foundAny) invalidCount += 1
  }

  return { format: 'google_csv', rows, duplicateCount, invalidCount }
}

/**
 * Parses WhatsApp Group Chat Export (.txt), Google Contacts CSV, vCard, OR
 * copied business/directory text (Justdial, Sulekha, Google Maps, bulk paste).
 */
export function parseWhatsAppGroupOrBulkText(
  rawText: string,
  defaultTag?: string,
  defaultCountryCode?: string,
): SmartParseResult {
  if (/BEGIN:VCARD/i.test(rawText)) {
    return parseVcfContacts(rawText, defaultCountryCode)
  }
  const firstLine = rawText.split(/\r?\n/)[0] || ''
  if (/phone\s+1\s+-\s+value/i.test(firstLine)) {
    return parseGoogleContactsCsv(rawText, defaultCountryCode, defaultTag)
  }

  const lines = rawText.split(/\r?\n/)
  const rows: ParsedContactRow[] = []
  const seen = new Set<string>()
  let duplicateCount = 0
  let invalidCount = 0
  let looksLikeWaExport = false
  let lastTextLabel = ''

  const waBracketRe =
    /^\[?\d{1,2}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?\]?\s*(?:-|\])?\s*([^:]+):/i
  const phoneExtractRe = /(\+?\d[\d\s\-()]{6,18}\d)/g

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    const waMatch = line.match(waBracketRe)
    if (waMatch) {
      looksLikeWaExport = true
      const sender = waMatch[1].trim()
      const phone = cleanPhoneCandidate(sender, defaultCountryCode)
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
      // Remember clean non-phone line (e.g., business name copied from Google Maps / Justdial / Sulekha)
      if (line.length >= 2 && line.length <= 80 && !/^\d+(\.\d+)?\s*\(\d+\)$/.test(line)) {
        lastTextLabel = line
      }
      continue
    }

    for (const m of matches) {
      const phone = cleanPhoneCandidate(m[1], defaultCountryCode)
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
        .replace(/[,;\t|·•]+/g, ' ')
        .trim()
      const emailMatch = remainder.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)
      const email = emailMatch ? emailMatch[0] : ''
      let name = remainder.replace(email, '').trim()
      if (!name && lastTextLabel) {
        name = lastTextLabel
        lastTextLabel = ''
      }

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
