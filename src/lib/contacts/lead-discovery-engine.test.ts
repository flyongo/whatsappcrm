import { describe, expect, it } from 'vitest'
import { extractLeadsFromHtml, normalizeLeadPhone } from './lead-discovery-engine'

describe('lead-discovery-engine', () => {
  it('normalizes 10-digit Indian phone numbers with default country code', () => {
    expect(normalizeLeadPhone('9811581279', '91')).toBe('919811581279')
    expect(normalizeLeadPhone('09811581279', '91')).toBe('919811581279')
  })

  it('extracts phones, email, and LinkedIn URL from business HTML', () => {
    const html = `
      <html>
        <head><title>Skyline Travel New Delhi</title></head>
        <body>
          <a href="https://www.linkedin.com/company/skyline-travel-india">LinkedIn</a>
          <a href="mailto:sales@skylinetravel.in">Email</a>
          <p>Call us: +91 98100 64119</p>
        </body>
      </html>
    `
    const leads = extractLeadsFromHtml(html, 'https://skylinetravel.in', '91')
    expect(leads.length).toBeGreaterThanOrEqual(1)
    expect(leads[0].phone).toBe('919810064119')
    expect(leads[0].email).toBe('sales@skylinetravel.in')
    expect(leads[0].linkedinUrl).toBe('https://www.linkedin.com/company/skyline-travel-india')
  })
})
