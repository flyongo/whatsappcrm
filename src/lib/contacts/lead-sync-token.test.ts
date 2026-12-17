import { describe, expect, it } from 'vitest'
import {
  scoreLeadQuality,
  signLeadSyncToken,
  verifyLeadSyncToken,
} from './lead-sync-token'

describe('lead-sync-token', () => {
  it('signs and verifies account sync tokens and rejects tampered tokens', () => {
    const token = signLeadSyncToken('acct-123', 'user-456')
    expect(verifyLeadSyncToken(token)).toEqual({
      accountId: 'acct-123',
      userId: 'user-456',
    })
    expect(verifyLeadSyncToken(`${token}x`)).toBeNull()
    expect(verifyLeadSyncToken('invalid')).toBeNull()
  })

  it('scores lead quality accurately across phone, email, LinkedIn, website & rating', () => {
    expect(scoreLeadQuality({ phone: '919811581279' })).toBe(40)
    expect(
      scoreLeadQuality({
        phone: '919811581279',
        email: 'a@b.com',
        linkedinUrl: 'https://linkedin.com/in/test',
        website: 'https://b.com',
        company: 'Acme',
        rating: 4.5,
      }),
    ).toBe(100)
  })
})
