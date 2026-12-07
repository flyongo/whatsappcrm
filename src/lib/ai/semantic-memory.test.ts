import { describe, expect, it } from 'vitest'
import {
  computeSemanticSimilarity,
  extractSignificantTokens,
  isReusableTravelQuery,
  matchZeroTokenFastPath,
} from './semantic-memory'

describe('semantic-memory', () => {
  it('answers greetings and acknowledgements with zero AI tokens', () => {
    const greet = matchZeroTokenFastPath('Hi!!', 'Rahul Sharma')
    expect(greet).toContain('Hi Rahul!')
    expect(greet).toContain('FLYONGO')

    const thanks = matchZeroTokenFastPath('Thank you')
    expect(thanks).toContain("You're welcome")

    // Specific flight requests must NOT match fast-path greeting
    expect(matchZeroTokenFastPath('Need Delhi to Dubai flight tomorrow')).toBeNull()
  })

  it('matches paraphrased travel questions with high semantic similarity', () => {
    const storedTokens = extractSignificantTokens(
      'What documents are required for Dubai tourist visa?',
    )
    const sim = computeSemanticSimilarity(
      'Please tell me documents needed for Dubai tourist visa',
      storedTokens,
    )
    expect(sim).toBeGreaterThanOrEqual(0.8)

    const unrelated = computeSemanticSimilarity(
      'What is the baggage limit for IndiGo domestic flights?',
      storedTokens,
    )
    expect(unrelated).toBeLessThan(0.3)
  })

  it('never caches personal, PNR, date-specific, or tool-action answers', () => {
    expect(
      isReusableTravelQuery(
        'Check my booking PNR ABC123',
        'Your booking ABC123 is confirmed.',
      ),
    ).toBe(false)
    expect(
      isReusableTravelQuery(
        'Flights from Delhi to Goa on 15 Dec',
        'Here are flights for 15 Dec...',
      ),
    ).toBe(false)
    expect(
      isReusableTravelQuery(
        'What is the IndiGo cabin baggage allowance?',
        'IndiGo allows 1 cabin bag up to 7 kg plus 1 personal item up to 3 kg.',
      ),
    ).toBe(true)
  })
})
