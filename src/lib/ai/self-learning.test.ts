import { describe, expect, it } from 'vitest'
import { extractFaqPairsFromDocument } from './self-learning'

describe('self-learning document distillation', () => {
  it('extracts Q:/A: blocks and markdown sections from uploaded documents', () => {
    const doc = `# Dubai Visa Guide
## Required Documents
Valid passport with 6 months validity, 2 white-background photos, and confirmed return ticket.

Q: How long does Dubai tourist visa processing take?
A: Standard Dubai tourist visa processing takes 3 to 4 working days.`

    const pairs = extractFaqPairsFromDocument('Dubai Visa Guide', doc)
    expect(pairs.length).toBeGreaterThanOrEqual(2)
    expect(pairs.some((p) => p.question.includes('processing take'))).toBe(true)
    expect(pairs.some((p) => p.answer.includes('6 months validity'))).toBe(true)
  })
})
