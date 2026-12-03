import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { findBestIntentRule } from '@/lib/ai/intent-matcher'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import type { AiIntentRule } from '@/types'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const [rulesRes, flowsRes, listsRes, formsRes] = await Promise.all([
      supabase
        .from('ai_intent_rules')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase.from('flows').select('id, name').eq('account_id', accountId),
      supabase.from('interaktive_lists').select('id, name').eq('account_id', accountId),
      supabase.from('wa_forms').select('id, name').eq('account_id', accountId),
    ])

    if (rulesRes.error) return NextResponse.json({ error: rulesRes.error.message }, { status: 500 })
    return NextResponse.json({
      rules: rulesRes.data ?? [],
      flows: flowsRes.data ?? [],
      lists: listsRes.data ?? [],
      forms: formsRes.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    if (body.action === 'test_match') {
      const sampleMessage = String(body.message || '').trim()
      const { data: rows } = await supabase
        .from('ai_intent_rules')
        .select('*')
        .eq('account_id', accountId)
        .eq('is_active', true)
      const best = findBestIntentRule(sampleMessage, (rows ?? []) as AiIntentRule[])
      return NextResponse.json({ matched: best })
    }

    if (body.action === 'generate_intent') {
      const topic = String(body.topic || body.name || '').trim()
      if (!topic) {
        return NextResponse.json({ error: 'Enter an intent topic first' }, { status: 400 })
      }
      const aiConfig = await loadInternalAiConfig(supabase, accountId)
      if (!aiConfig) {
        return NextResponse.json(
          {
            name: topic,
            sample_phrases: `${topic.toLowerCase()}, help with ${topic.toLowerCase()}, ${topic.toLowerCase()} status, ${topic.toLowerCase()} price, details please`,
            reply_text: `Thanks for reaching out about ${topic}! Let me check this for you right away — could you please share your booking reference or preferred details?`,
            used_ai: false,
          },
          { status: 200 },
        )
      }
      const result = await generateReply({
        config: aiConfig,
        systemPrompt:
          'You create WhatsApp CRM intent routing rules. Return ONLY valid JSON with keys: "name" (short title), "sample_phrases" (8 comma-separated natural customer messages including English/Hinglish variants), and "reply_text" (warm, concise WhatsApp reply under 300 chars).',
        messages: [{ role: 'user', content: `Create an intent rule for: ${topic}` }],
      })
      try {
        const cleaned = result.text.replace(/```json|```/gi, '').trim()
        const parsed = JSON.parse(cleaned) as {
          name?: string
          sample_phrases?: string | string[]
          reply_text?: string
        }
        const phrasesStr = Array.isArray(parsed.sample_phrases)
          ? parsed.sample_phrases.join(', ')
          : String(parsed.sample_phrases || '')
        return NextResponse.json({
          name: parsed.name || topic,
          sample_phrases: phrasesStr,
          reply_text: parsed.reply_text || '',
          used_ai: true,
        })
      } catch {
        return NextResponse.json({
          name: topic,
          sample_phrases: `${topic.toLowerCase()}, help with ${topic.toLowerCase()}, ${topic.toLowerCase()} details`,
          reply_text: result.text.slice(0, 320),
          used_ai: true,
        })
      }
    }

    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name) return NextResponse.json({ error: 'Intent rule name required' }, { status: 400 })

    const phrases = Array.isArray(body.sample_phrases)
      ? body.sample_phrases.map((p) => String(p).trim()).filter(Boolean)
      : String(body.sample_phrases || '')
          .split(/\r?\n|,/)
          .map((p) => p.trim())
          .filter(Boolean)

    const payload = {
      account_id: accountId,
      name,
      description: typeof body.description === 'string' ? body.description.trim() || null : null,
      sample_phrases: phrases,
      action_type: body.action_type || 'custom_reply',
      target_id: body.target_id ? String(body.target_id) : null,
      reply_text: typeof body.reply_text === 'string' ? body.reply_text.trim() || null : null,
      confidence_threshold: Math.min(0.95, Math.max(0.3, Number(body.confidence_threshold) || 0.65)),
      is_active: body.is_active !== false,
    }

    if (body.id) {
      const { data, error } = await supabase
        .from('ai_intent_rules')
        .update(payload)
        .eq('id', String(body.id))
        .eq('account_id', accountId)
        .select('*')
        .single()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ rule: data })
    }

    const { data, error } = await supabase
      .from('ai_intent_rules')
      .insert(payload)
      .select('*')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ rule: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
    const { error } = await supabase.from('ai_intent_rules').delete().eq('id', id).eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
