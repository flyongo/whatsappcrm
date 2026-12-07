import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadActiveAiPool, loadInternalAiConfig } from '@/lib/ai/config'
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

const MAX_COPILOT_TURNS = 30

/**
 * POST /api/ai/copilot (agent+)
 * Ultra-fast staff & travel intelligence copilot backed by live CRM metrics,
 * V3 Travel Concierge brains (Flights, Tourism, Itineraries, Live Weather),
 * and the First+Last+Fastest multi-model ensemble race.
 */
export async function POST(request: Request) {
  try {
    const started = performance.now()
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`ai-copilot:${userId}`, RATE_LIMITS.aiDraft)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as {
      messages?: unknown
      mode?: string
    } | null

    const rawMessages = Array.isArray(body?.messages) ? body.messages : null
    if (!rawMessages) {
      return NextResponse.json({ error: 'messages array is required' }, { status: 400 })
    }

    const messages: ChatMessage[] = rawMessages
      .filter(
        (m: unknown): m is ChatMessage =>
          !!m &&
          typeof m === 'object' &&
          ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'assistant') &&
          typeof (m as ChatMessage).content === 'string' &&
          (m as ChatMessage).content.trim().length > 0,
      )
      .slice(-MAX_COPILOT_TURNS)

    if (messages.length === 0) {
      return NextResponse.json({ error: 'Send a message to ask FLYONGO Copilot' }, { status: 400 })
    }

    const config = await loadInternalAiConfig(supabase, accountId).catch(() => {
      throw new AiError('Stored AI key could not be decrypted', {
        code: 'key_decrypt_failed',
        status: 400,
      })
    })
    if (!config) {
      return NextResponse.json(
        { error: 'Configure an API key in Travel Concierge -> Setup first.' },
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
        candidatesCount: 1,
        cacheHit: true,
        similarity: memoryHit.similarity,
        latencyMs: Math.round(performance.now() - started),
      })
    }

    const [pool, kbKnowledge, liveIntel, unreadRes, bookingsRes] = await Promise.all([
      loadActiveAiPool(supabase, accountId).catch(() => []),
      Promise.race([
        retrieveKnowledge(supabase, accountId, config, latestUserMessage(messages)),
        new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 1_500)),
      ]),
      gatherConciergeIntelligence({
        db: supabase,
        accountId,
        contactId: null,
        messages,
      }),
      supabase
        .from('conversations')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId)
        .gt('unread_count', 0),
      supabase
        .from('travel_bookings')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId),
    ])

    const crmSnapshot = [
      'LIVE FLYONGO WORKSPACE SNAPSHOT (staff copilot context):',
      `- Focus Mode: ${body?.mode || 'general'}`,
      `- Unread Conversations: ${unreadRes.count ?? 0}`,
      `- Tracked Travel Bookings: ${bookingsRes.count ?? 0}`,
      `- Active AI Pool Models: ${pool.length || 1}`,
      '- You are advising Flyongo staff inside the CRM Copilot drawer. Be crisp, structured, actionable, and accurate in INR (₹) / IST.',
    ].join('\n')

    const systemPrompt = buildSystemPrompt({
      userPrompt: config.systemPrompt,
      mode: 'draft',
      knowledge: [
        crmSnapshot,
        ...(memoryHit.hint ? [memoryHit.hint] : []),
        ...liveIntel,
        ...kbKnowledge,
      ],
    })

    const { text, winner, candidates } = await generateBestEnsembleReply({
      db: supabase,
      accountId,
      fallbackConfig: config,
      systemPrompt,
      messages: messages.slice(-12),
    })

    void saveToSemanticMemory(supabase, accountId, latestPrompt, text)

    return NextResponse.json({
      reply: text,
      winner,
      candidatesCount: candidates.length,
      cacheHit: false,
      latencyMs: Math.round(performance.now() - started),
      snapshot: {
        unreadCount: unreadRes.count ?? 0,
        bookingsCount: bookingsRes.count ?? 0,
        activeModels: pool.length || 1,
      },
    })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
