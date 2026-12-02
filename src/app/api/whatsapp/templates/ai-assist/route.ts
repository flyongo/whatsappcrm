import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  generateOrReviewTemplateWithAi,
  type TemplateAiOptimizeFor,
  type TemplateAiStyle,
} from '@/lib/whatsapp/template-ai'
import type { MessageTemplate, TemplateButton, TemplateSampleValues } from '@/types'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('template_ai_prompts')
      .select('id, prompt, category, language, style, optimize_for, generated_body, ai_score, created_at')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(20)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ prompts: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      mode?: 'design' | 'score'
      prompt?: string
      category?: MessageTemplate['category']
      language?: string
      style?: TemplateAiStyle
      optimizeFor?: TemplateAiOptimizeFor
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
      style: body.style,
      optimizeFor: body.optimizeFor,
      includeSearch: Boolean(body.includeSearch),
      searchQuery: body.searchQuery,
      template: body.template,
    })

    if (body.mode === 'design' && body.prompt?.trim()) {
      await supabase.from('template_ai_prompts').insert({
        account_id: accountId,
        created_by: userId,
        prompt: body.prompt.trim(),
        category: body.category ?? 'Marketing',
        language: body.language ?? 'en',
        style: body.style ?? 'normal',
        optimize_for: body.optimizeFor ?? 'click_rate',
        generated_body: result.proposal?.body_text ?? null,
        ai_score: result.audit.overall_score,
      })
    }

    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
