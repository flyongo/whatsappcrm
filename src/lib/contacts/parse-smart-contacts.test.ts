import { describe, expect, it } from 'vitest'
import {
  parseVcfContacts,
  parseWhatsAppGroupOrBulkText,
} from './parse-smart-contacts'

describe('parse-smart-contacts', () => {
  it('parses vCard (.vcf) files with deduplication and categories', () => {
    const vcf = `BEGIN:VCARD
VERSION:3.0
FN:Rahul Sharma
TEL;TYPE=CELL:+91 98765 43210
EMAIL:rahul@example.com
ORG:Flyongo Corporate
CATEGORIES:VIP,Delhi
END:VCARD
BEGIN:VCARD
VERSION:3.0
FN:Duplicate Rahul
TEL:+919876543210
END:VCARD`

    const res = parseVcfContacts(vcf)
    expect(res.format).toBe('vcf')
    expect(res.rows).toHaveLength(1)
    expect(res.duplicateCount).toBe(1)
    expect(res.rows[0]).toEqual({
      name: 'Rahul Sharma',
      phone: '919876543210',
      email: 'rahul@example.com',
      company: 'Flyongo Corporate',
      tagNames: ['VIP', 'Delhi'],
    })
  })

  it('extracts unique group member numbers from WhatsApp Group Chat Export (.txt)', () => {
    const waExport = `[07/12/26, 10:15 AM] +91 98111 22233: Hi everyone, looking for Bali package
[07/12/26, 10:16 AM] +91 98111 22233: Please share rates
[07/12/26, 10:18 AM] +91 99000 11223: Same here for 4 adults
07/12/2026, 10:20 - +91 97111 44556: Call me back`

    const res = parseWhatsAppGroupOrBulkText(waExport, 'WA Group Bali')
    expect(res.format).toBe('whatsapp_group_txt')
    expect(res.rows).toHaveLength(3)
    expect(res.duplicateCount).toBe(1)
    expect(res.rows.map((r) => r.phone)).toEqual([
      '919811122233',
      '919900011223',
      '919711144556',
    ])
    expect(res.rows[0].tagNames).toEqual(['WA Group Bali'])
  })

  it('parses smart bulk pasted name + phone + email lines', () => {
    const bulk = `Priya Nair, +91 98200 12345, priya@travel.in
+91 98300 54321`
    const res = parseWhatsAppGroupOrBulkText(bulk)
    expect(res.format).toBe('smart_paste')
    expect(res.rows).toHaveLength(2)
    expect(res.rows[0].name).toBe('Priya Nair')
    expect(res.rows[0].email).toBe('priya@travel.in')
    expect(res.rows[1].phone).toBe('919830054321')
  })
})
