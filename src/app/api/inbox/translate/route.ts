import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      text?: string
      action?: 'translate' | 'rephrase_friendly' | 'rephrase_professional'
      target_language?: string
    } | null

    const text = body?.text?.trim()
    if (!text) return NextResponse.json({ error: 'text required' }, { status: 400 })

    const aiCfg = await loadInternalAiConfig(supabase, accountId)
    if (!aiCfg?.apiKey) {
      return NextResponse.json(
        { error: 'Configure an AI provider key in AI Agents → Setup to use AI Translate & Rewrite.' },
        { status: 400 },
      )
    }

    const instruction =
      body?.action === 'translate'
        ? `Translate the following customer support message cleanly into ${body.target_language || 'English'}. Return ONLY the translated text.`
        : body?.action === 'rephrase_friendly'
          ? 'Rewrite this message to sound warm, helpful, and concise for WhatsApp/Instagram DM. Return ONLY the rewritten text.'
          : 'Rewrite this message to sound clear, polite, and professional for business messaging. Return ONLY the rewritten text.'

    const res = await generateReply({
      config: aiCfg,
      systemPrompt: instruction,
      messages: [{ role: 'user', content: text }],
    })

    return NextResponse.json({ result: (res.text || '').trim() })
  } catch (err) {
    return toErrorResponse(err)
  }
}
