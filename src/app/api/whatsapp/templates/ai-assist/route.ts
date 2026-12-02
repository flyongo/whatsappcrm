import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { generateOrReviewTemplateWithAi } from '@/lib/whatsapp/template-ai'
import type { MessageTemplate, TemplateButton, TemplateSampleValues } from '@/types'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      mode?: 'design' | 'score'
      prompt?: string
      category?: MessageTemplate['category']
      language?: string
      includeSearch?: boolean
      searchQuery?: string
      template?: {
        name?: string
        category: MessageTemplate['category']
        language?: string
        header_type?: MessageTemplate['header_type']
        header_content?: string
        body_text: string
        footer_text?: string
        buttons?: TemplateButton[]
        sample_values?: TemplateSampleValues
      }
    } | null

    if (!body || (body.mode !== 'design' && body.mode !== 'score')) {
      return NextResponse.json({ error: 'mode must be "design" or "score"' }, { status: 400 })
    }

    const result = await generateOrReviewTemplateWithAi(supabase, accountId, {
      mode: body.mode,
      prompt: body.prompt,
      category: body.category,
      language: body.language,
      includeSearch: Boolean(body.includeSearch),
      searchQuery: body.searchQuery,
      template: body.template,
    })

    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
