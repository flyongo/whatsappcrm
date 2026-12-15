import zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { extractTextFromPdfBuffer } from './pdf-extract'
import { retrieveKnowledgeAttachment } from './knowledge'

describe('PDF extraction & Knowledge Base attachment matching', () => {
  it('extracts text from compressed FlateDecode PDF streams', () => {
    const pdfStream = 'BT /F1 12 Tf 72 720 Td (Kerala 4 Nights 5 Days Munnar Alleppey Package) Tj ET'
    const compressed = zlib.deflateSync(Buffer.from(pdfStream, 'latin1'))
    const syntheticPdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj << /Length 100 >>\nstream\n', 'latin1'),
      compressed,
      Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
    ])

    const text = extractTextFromPdfBuffer(syntheticPdf)
    expect(text).toContain('Kerala 4 Nights 5 Days Munnar Alleppey Package')
  })

  it('matches the right attached PDF for duration/product queries across travel and non-travel docs', async () => {
    const fakeDb = {
      from: () => ({
        select: () => ({
          eq: () => ({
            not: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'doc-4n5d',
                    title: 'Kerala 4 Nights 5 Days Tour Package',
                    content: 'Munnar, Thekkady, Alleppey houseboat itinerary.',
                    attachment_url: 'https://cdn.example/kerala-4n5d.pdf',
                    attachment_filename: 'Kerala-4N5D.pdf',
                    attachment_mime: 'application/pdf',
                  },
                  {
                    id: 'doc-5n6d',
                    title: 'Kerala 5 Nights 6 Days Premium Itinerary',
                    content: 'Cochin, Munnar, Thekkady, Alleppey, Kovalam.',
                    attachment_url: 'https://cdn.example/kerala-5n6d.pdf',
                    attachment_filename: 'Kerala-5N6D.pdf',
                    attachment_mime: 'application/pdf',
                  },
                ],
                error: null,
              }),
            }),
          }),
        }),
      }),
    }

    const match = await retrieveKnowledgeAttachment(
      fakeDb as never,
      'acc-1',
      'Please send Kerala 4 nights 5 days itinerary PDF',
    )
    expect(match).not.toBeNull()
    expect(match?.id).toBe('doc-4n5d')
    expect(match?.attachmentFilename).toBe('Kerala-4N5D.pdf')
  })
})
