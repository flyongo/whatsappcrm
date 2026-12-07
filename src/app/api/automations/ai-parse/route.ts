import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateBestEnsembleReply } from '@/lib/ai/ensemble'
import {
  parsePlainLanguageAutomation,
  type ParsedPlainLanguagePlan,
} from '@/lib/automations/perisclaw-missions'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      prompt?: string
    } | null

    const prompt = body?.prompt?.trim() ?? ''
    if (!prompt) {
      return NextResponse.json(
        { error: 'Please describe the WhatsApp automation or mission in plain language.' },
        { status: 400 },
      )
    }

    const fallback = parsePlainLanguageAutomation(prompt)

    try {
      const config = await loadInternalAiConfig(supabase, accountId)
      if (config) {
        const result = await generateBestEnsembleReply({
          db: supabase,
          accountId,
          fallbackConfig: config,
          systemPrompt: `You convert plain-language WhatsApp automation & mission requests into strict JSON.
Return ONLY valid JSON matching:
{
  "kind": "automation" | "mission",
  "name": "short title <= 60 chars",
  "description": "concise summary",
  "trigger_type": "new_message_received" | "first_inbound_message" | "keyword_match" | "time_based" | "ctwa_ad_referral" | "booking_paid" | "whatsapp_call_missed",
  "keywords": ["optional", "keywords"],
  "reply_text": "natural WhatsApp message draft to send",
  "follow_up_interval_hours": 24,
  "max_misses": 2,
  "require_approval": true
}`,
          messages: [{ role: 'user', content: prompt }],
        })

        const raw = result.text.trim()
        const jsonMatch = raw.match(/\{[\s\S]*\}/)
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as Partial<ParsedPlainLanguagePlan>
          const plan: ParsedPlainLanguagePlan = {
            kind: parsed.kind === 'mission' ? 'mission' : fallback.kind,
            name:
              typeof parsed.name === 'string' && parsed.name.trim()
                ? parsed.name.trim().slice(0, 80)
                : fallback.name,
            description:
              typeof parsed.description === 'string' && parsed.description.trim()
                ? parsed.description.trim()
                : fallback.description,
            trigger_type: parsed.trigger_type ?? fallback.trigger_type,
            keywords: Array.isArray(parsed.keywords)
              ? parsed.keywords.map((k) => String(k).trim()).filter(Boolean)
              : fallback.keywords,
            reply_text:
              typeof parsed.reply_text === 'string' && parsed.reply_text.trim()
                ? parsed.reply_text.trim()
                : fallback.reply_text,
            follow_up_interval_hours:
              Number(parsed.follow_up_interval_hours) > 0
                ? Math.min(168, Number(parsed.follow_up_interval_hours))
                : fallback.follow_up_interval_hours,
            max_misses:
              Number(parsed.max_misses) > 0
                ? Math.min(10, Number(parsed.max_misses))
                : fallback.max_misses,
            require_approval:
              typeof parsed.require_approval === 'boolean'
                ? parsed.require_approval
                : fallback.require_approval,
          }
          return NextResponse.json({ plan, ai_powered: true })
        }
      }
    } catch {
      // Fall back cleanly to deterministic parser
    }

    return NextResponse.json({ plan: fallback, ai_powered: false })
  } catch (err) {
    return toErrorResponse(err)
  }
}
