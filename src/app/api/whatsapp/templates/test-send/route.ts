import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { sendTemplateMessage, sendTextMessage } from '@/lib/whatsapp/meta-api'
import { buildMetaTemplatePayload } from '@/lib/whatsapp/template-components'
import { validateTemplatePayload, type TemplatePayload } from '@/lib/whatsapp/template-validators'
import { renderTemplateBody } from '@/lib/whatsapp/template-body'
import { auditTemplateDesign } from '@/lib/whatsapp/template-ai'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      mode?: 'validate' | 'send'
      test_phone?: string
      status?: string
      template?: TemplatePayload
    } | null

    if (!body?.template) {
      return NextResponse.json({ error: 'Template payload required' }, { status: 400 })
    }

    const tpl = body.template
    const audit = auditTemplateDesign({
      name: tpl.name,
      category: tpl.category,
      language: tpl.language,
      header_type: tpl.header_type ?? undefined,
      header_content: tpl.header_content,
      body_text: tpl.body_text,
      footer_text: tpl.footer_text,
      buttons: tpl.buttons,
    })

    let validationError: string | null = null
    let metaPayload: Record<string, unknown> | null = null
    try {
      validateTemplatePayload(tpl)
      metaPayload = buildMetaTemplatePayload(tpl) as unknown as Record<string, unknown>
    } catch (err) {
      validationError = err instanceof Error ? err.message : 'Template validation failed'
    }

    const renderedPreview = renderTemplateBody(
      tpl.body_text || '',
      tpl.sample_values?.body ?? [],
    )

    if (body.mode !== 'send') {
      return NextResponse.json({
        ok: !validationError,
        validationError,
        audit,
        metaPayload,
        renderedPreview,
      })
    }

    const cleanPhone = (body.test_phone || '').replace(/\D/g, '')
    if (cleanPhone.length < 8) {
      return NextResponse.json(
        { error: 'Enter a valid WhatsApp phone number with country code (e.g. 919650388585)' },
        { status: 400 },
      )
    }

    const { data: waConfig } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!waConfig?.phone_number_id || !waConfig?.access_token) {
      return NextResponse.json(
        { error: 'WhatsApp Cloud API is not connected yet. Configure it in Settings -> WhatsApp.' },
        { status: 400 },
      )
    }

    const accessToken = decrypt(waConfig.access_token)

    if (body.status === 'APPROVED') {
      const sendRes = await sendTemplateMessage({
        phoneNumberId: waConfig.phone_number_id,
        accessToken,
        to: cleanPhone,
        templateName: tpl.name,
        language: tpl.language || 'en_US',
        params: tpl.sample_values?.body ?? [],
      })
      return NextResponse.json({
        ok: true,
        sentType: 'approved_template',
        messageId: sendRes.messageId,
        audit,
        renderedPreview,
      })
    }

    // Draft / unapproved templates cannot be dispatched as template objects by Meta,
    // so we send a formatted live preview text message (requires an open 24h session with test_phone).
    const previewMsg = [
      `*[TEMPLATE TEST PREVIEW: ${tpl.name || 'draft'}]*`,
      tpl.header_type === 'text' && tpl.header_content ? `*${tpl.header_content}*` : '',
      renderedPreview,
      tpl.footer_text ? `_${tpl.footer_text}_` : '',
      tpl.buttons?.length
        ? `\nButtons: ${tpl.buttons.map((b) => `[${b.text}]`).join(' · ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n')

    const sendRes = await sendTextMessage({
      phoneNumberId: waConfig.phone_number_id,
      accessToken,
      to: cleanPhone,
      text: previewMsg,
    })

    return NextResponse.json({
      ok: true,
      sentType: 'draft_preview_text',
      messageId: sendRes.messageId,
      audit,
      renderedPreview,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
