import { describe, expect, it } from 'vitest'
import {
  isAckOnlyNoReplyNeeded,
  pickAckReaction,
  pickTravelReactionForMessage,
} from './travel-reactions'

describe('travel-reactions', () => {
  it('returns null instead of ⏳ for greetings, generic questions & unsupported payloads', () => {
    expect(pickTravelReactionForMessage('Hi')).toBeNull()
    expect(pickTravelReactionForMessage('Good morning')).toBeNull()
    expect(
      pickTravelReactionForMessage('[Unsupported message type: unsupported — Message type is not currently supported.]'),
    ).toBeNull()
  })

  it('picks accurate travel icons and only uses ⏳ for explicit status queries', () => {
    expect(pickTravelReactionForMessage('Need Dubai to Delhi flight')).toBe('✈️')
    expect(pickTravelReactionForMessage('Book 5 star hotel in Goa')).toBe('🏨')
    expect(pickTravelReactionForMessage('Need Schengen tourist visa')).toBe('🛂')
    expect(pickTravelReactionForMessage('Any update on my pending status?')).toBe('⏳')
  })

  it('acknowledges Ok with 👍 and Thanks with 🙏 instead of 🫡', () => {
    expect(isAckOnlyNoReplyNeeded('Ok')).toBe(true)
    expect(pickAckReaction('Ok')).toBe('👍')
    expect(pickAckReaction('Thanks')).toBe('🙏')
  })
})
