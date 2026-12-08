import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { retrieveKnowledge } from '@/lib/ai/knowledge'
import { gatherConciergeIntelligence } from '@/lib/ai/live-travel-intel'
import { generateBestEnsembleReply } from '@/lib/ai/ensemble'
import { buildSystemPrompt } from '@/lib/ai/defaults'
import { latestUserMessage } from '@/lib/ai/query'
import {
  lookupSemanticMemory,
  saveToSemanticMemory,
} from '@/lib/ai/semantic-memory'
import { AiError, type ChatMessage } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Keep the tested transcript bounded, mirroring the live context window.
const MAX_TURNS = 40

/**
 * POST /api/ai/playground  (agent+)
 *
 * Test-chat with the account's agent WITHOUT touching WhatsApp. Runs the
 * exact same path the auto-reply bot uses — knowledge-base retrieval +
 * `auto_reply` system prompt + the configured provider — so what you see
 * here is what a real customer would get. Reads the config even when the
 * master switch is off (requireActive:false) so you can try it before
 * going live. Stateless: the client sends the running transcript each turn.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`ai-playground:${userId}`, RATE_LIMITS.aiDraft)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    const rawMessages = Array.isArray(body?.messages) ? body.messages : null
    if (!rawMessages) {
      return NextResponse.json({ error: t('ai.messagesRequired') }, { status: 400 })
    }

    const messages: ChatMessage[] = rawMessages
      .filter(
        (m: unknown): m is ChatMessage =>
          !!m &&
          typeof m === 'object' &&
          ((m as ChatMessage).role === 'user' ||
            (m as ChatMessage).role === 'assistant') &&
          typeof (m as ChatMessage).content === 'string' &&
          (m as ChatMessage).content.trim().length > 0,
      )
      .slice(-MAX_TURNS)

    if (messages.length === 0) {
      return NextResponse.json(
        { error: t('ai.sendMessageToTest') },
        { status: 400 },
      )
    }

    const config = await loadInternalAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/playground] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), {
        code: 'key_decrypt_failed',
        status: 400,
      })
    })
    if (!config) {
      return NextResponse.json(
        {
          error: t('ai.noAgentConfigured'),
          code: 'ai_not_configured',
        },
        { status: 400 },
      )
    }

    const latestPrompt = latestUserMessage(messages)
    const memoryHit = await lookupSemanticMemory(supabase, accountId, latestPrompt)
    if (
      (memoryHit.hitType === 'fast_path' ||
        memoryHit.hitType === 'exact_memory' ||
        memoryHit.hitType === 'semantic_memory') &&
      memoryHit.reply
    ) {
      return NextResponse.json({
        reply: memoryHit.reply,
        winner: { provider: 'flyongo-memory', model: memoryHit.hitType },
        cacheHit: true,
        latencyMs: 2,
      })
    }

    const [kbKnowledge, liveIntel] = await Promise.all([
      Promise.race([
        retrieveKnowledge(supabase, accountId, config, latestPrompt),
        new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 1_200)),
      ]),
      gatherConciergeIntelligence({
        db: supabase,
        accountId,
        contactId: null,
        messages,
      }),
    ])
    const knowledge = [
      ...(memoryHit.hint ? [memoryHit.hint] : []),
      ...liveIntel,
      ...kbKnowledge,
    ]
    const systemPrompt = buildSystemPrompt({
      userPrompt: config.systemPrompt,
      mode: 'auto_reply',
      knowledge,
    })

    const { text, handoff, winner, candidates } = await generateBestEnsembleReply({
      db: supabase,
      accountId,
      fallbackConfig: config,
      systemPrompt,
      messages: messages.slice(-12),
    })

    if (!handoff && text) {
      void saveToSemanticMemory(supabase, accountId, latestPrompt, text)
    }

    return NextResponse.json({ reply: text, handoff, winner, candidates })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      )
    }
    return toErrorResponse(err)
  }
}
