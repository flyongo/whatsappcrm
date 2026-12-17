import crypto from 'node:crypto'
import type { DiscoveredLead } from './lead-discovery-engine'

function getSecret(): string {
  return (
    process.env.ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'flyongo-lead-sync-fallback-key'
  )
}

export function signLeadSyncToken(accountId: string, userId: string): string {
  const payload = `${accountId}.${userId}`
  const sig = crypto
    .createHmac('sha256', getSecret())
    .update(payload)
    .digest('base64url')
  return `${Buffer.from(payload, 'utf8').toString('base64url')}.${sig}`
}

export function verifyLeadSyncToken(
  token: string,
): { accountId: string; userId: string } | null {
  if (!token || !token.includes('.')) return null
  const [encoded, sig] = token.split('.')
  if (!encoded || !sig) return null

  let payload = ''
  try {
    payload = Buffer.from(encoded, 'base64url').toString('utf8')
  } catch {
    return null
  }
  const [accountId, userId] = payload.split('.')
  if (!accountId || !userId) return null

  const expected = crypto
    .createHmac('sha256', getSecret())
    .update(payload)
    .digest('base64url')

  const a = Buffer.from(sig, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  return { accountId, userId }
}

export function scoreLeadQuality(lead: Partial<DiscoveredLead>): number {
  let score = 0
  if (lead.phone) score += 40
  if (lead.email) score += 20
  if (lead.linkedinUrl) score += 15
  if (lead.website) score += 10
  if (lead.company && lead.company !== lead.phone) score += 10
  if (typeof lead.rating === 'number' && lead.rating >= 4) score += 5
  return Math.min(100, score)
}
