import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { validateTemplateName } from '@/lib/whatsapp/template-validators'
import type { TemplateButton, TemplateCarouselCard, TemplateSampleValues } from '@/types'

interface DraftBody {
  id?: string
  name?: string
  category?: 'Marketing' | 'Utility' | 'Authentication'
  language?: string
  header_type?: 'text' | 'image' | 'video' | 'document' | null
  header_content?: string | null
  header_media_url?: string | null
  body_text?: string
  footer_text?: string | null
  buttons?: TemplateButton[] | null
  sample_values?: TemplateSampleValues | null
  template_format?: 'DEFAULT' | 'CATALOG' | 'CALL_PERMISSION_REQUEST' | 'CAROUSEL' | 'LIMITED_TIME_OFFER'
  catalog_id?: string | null
  ttl_seconds?: number | null
  carousel_cards?: TemplateCarouselCard[] | null
  ai_review_score?: number | null
  ai_review_report?: Record<string, unknown> | null
}

/**
 * Save or update a local-only WhatsApp template DRAFT (status = 'DRAFT',
 * meta_template_id = NULL) without calling Meta's Graph API.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as DraftBody | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const rawName = (body.name ?? '').trim()
    if (!rawName) {
      return NextResponse.json({ error: 'Template name is required to save a draft' }, { status: 400 })
    }
    try {
      validateTemplateName(rawName)
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'Invalid template name' },
        { status: 400 },
      )
    }

    const bodyText = (body.body_text ?? '').trim()
    if (!bodyText) {
      return NextResponse.json({ error: 'Body text is required to save a draft' }, { status: 400 })
    }

    const category =
      body.category === 'Utility' || body.category === 'Authentication' ? body.category : 'Marketing'
    const language = (body.language ?? 'en_US').trim() || 'en_US'

    const row: Record<string, unknown> = {
      account_id: accountId,
      name: rawName,
      category,
      language,
      header_type: body.header_type ?? null,
      header_content: body.header_content ?? null,
      header_media_url: body.header_media_url ?? null,
      body_text: bodyText,
      footer_text: body.footer_text ?? null,
      buttons: Array.isArray(body.buttons) && body.buttons.length > 0 ? body.buttons : null,
      sample_values: body.sample_values ?? null,
      status: 'DRAFT',
      meta_template_id: null,
      submission_error: null,
      template_format: body.template_format ?? 'DEFAULT',
      catalog_id: body.catalog_id ?? null,
      ttl_seconds:
        typeof body.ttl_seconds === 'number' && body.ttl_seconds > 0
          ? Math.round(body.ttl_seconds)
          : null,
      carousel_cards:
        Array.isArray(body.carousel_cards) && body.carousel_cards.length > 0
          ? body.carousel_cards
          : null,
      ...(typeof body.ai_review_score === 'number' ? { ai_review_score: body.ai_review_score } : {}),
      ...(body.ai_review_report ? { ai_review_report: body.ai_review_report } : {}),
    }

    // Update existing unsubmitted draft by id, or match by (account_id, name, language)
    let targetDraftId: string | null = null
    if (body.id) {
      const { data: existingById } = await supabase
        .from('message_templates')
        .select('id, meta_template_id')
        .eq('id', body.id)
        .eq('account_id', accountId)
        .maybeSingle()
      if (existingById && !existingById.meta_template_id) {
        targetDraftId = existingById.id
      }
    }

    if (!targetDraftId) {
      const { data: existingByName } = await supabase
        .from('message_templates')
        .select('id, meta_template_id')
        .eq('account_id', accountId)
        .eq('name', rawName)
        .eq('language', language)
        .maybeSingle()

      if (existingByName) {
        if (existingByName.meta_template_id) {
          return NextResponse.json(
            {
              error: `A submitted template named "${rawName}" (${language}) already exists. Use a different name to save a new draft.`,
            },
            { status: 409 },
          )
        }
        targetDraftId = existingByName.id
      }
    }

    if (targetDraftId) {
      const { data, error } = await supabase
        .from('message_templates')
        .update(row)
        .eq('id', targetDraftId)
        .eq('account_id', accountId)
        .is('meta_template_id', null)
        .select()
        .single()

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ template: data, updated: true })
    }

    const { data, error } = await supabase
      .from('message_templates')
      .insert({ ...row, user_id: userId })
      .select()
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ template: data, updated: false }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
