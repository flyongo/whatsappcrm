import type { SupabaseClient } from '@supabase/supabase-js'
import { loadActiveAiPool, type AiPoolEntry } from './config'
import { generateReply } from './generate'
import type { AiConfig, AiUsage, ChatMessage, GenerateResult } from './types'

export interface EnsembleCandidate {
  id: string
  label: string
  provider: string
  model: string
  text: string
  handoff: boolean
  latencyMs: number
  score: number
}

export interface EnsembleResult extends GenerateResult {
  winner: {
    id: string
    label: string
    provider: string
    model: string
    reason: string
  }
  candidates: EnsembleCandidate[]
}

function heuristicScore(text: string, handoff: boolean): number {
  const trimmed = text.trim()
  if (!trimmed && handoff) return 40
  if (!trimmed) return 0
  let score = 50
  // Ideal WhatsApp response length (80-750 chars)
  if (trimmed.length >= 80 && trimmed.length <= 750) score += 20
  else if (trimmed.length >= 30) score += 10
  // Structured clarity (bullet points / newlines / clear CTA)
  if (/\n/.test(trimmed)) score += 8
  if (/\?/.test(trimmed)) score += 7
  // Penalize robotic refusals or placeholder leaks
  if (/as an ai|i cannot|\[insert/i.test(trimmed)) score -= 25
  if (handoff) score -= 5
  return Math.max(0, Math.min(100, score))
}

/**
 * Multi-Model Best-Answer Engine:
 * - If 1 model is active: runs it directly (zero extra latency/cost).
 * - If 2+ models are active: queries up to 3 active models in parallel,
 *   provides automatic failover if any provider errors out, and uses the
 *   primary/judge model (plus heuristic guardrails) to pick the single
 *   best answer & suggestion.
 */
export async function generateBestEnsembleReply(args: {
  db: SupabaseClient
  accountId: string
  fallbackConfig?: AiConfig | null
  systemPrompt: string
  messages: ChatMessage[]
}): Promise<EnsembleResult> {
  const { db, accountId, fallbackConfig, systemPrompt, messages } = args

  const pool: AiPoolEntry[] = await loadActiveAiPool(db, accountId)
  if (pool.length === 0 && fallbackConfig) {
    pool.push({
      id: 'primary',
      label: `Primary (${fallbackConfig.provider})`,
      providerKey: fallbackConfig.provider,
      source: 'primary',
      config: fallbackConfig,
    })
  }

  if (pool.length === 0) {
    throw new Error('No active AI models configured')
  }

  // Single-model fast path
  if (pool.length === 1) {
    const entry = pool[0]
    const started = performance.now()
    const res = await generateReply({
      config: entry.config,
      systemPrompt,
      messages,
    })
    const latencyMs = Math.round(performance.now() - started)
    return {
      ...res,
      winner: {
        id: entry.id,
        label: entry.label,
        provider: entry.config.provider,
        model: entry.config.model,
        reason: 'Single active model',
      },
      candidates: [
        {
          id: entry.id,
          label: entry.label,
          provider: entry.config.provider,
          model: entry.config.model,
          text: res.text,
          handoff: res.handoff,
          latencyMs,
          score: heuristicScore(res.text, res.handoff),
        },
      ],
    }
  }

  // Multi-model parallel race (up to 3 fastest active models, bounded by 12s timeout so WhatsApp replies stay snappy)
  const raceStart = performance.now()
  const activeSlice = pool.slice(0, 3)
  const settled = await Promise.allSettled(
    activeSlice.map(async (entry) => {
      const started = performance.now()
      const res = await Promise.race([
        generateReply({
          config: entry.config,
          systemPrompt,
          messages,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`${entry.label} timed out (>12s)`)), 12_000),
        ),
      ])
      return {
        entry,
        res,
        latencyMs: Math.round(performance.now() - started),
      }
    }),
  )

  const successes = settled
    .filter(
      (r): r is PromiseFulfilledResult<{ entry: AiPoolEntry; res: GenerateResult; latencyMs: number }> =>
        r.status === 'fulfilled',
    )
    .map((r) => r.value)

  if (successes.length === 0) {
    const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    throw firstErr?.reason ?? new Error('All active AI models failed to respond')
  }

  const candidates: EnsembleCandidate[] = successes.map((s) => ({
    id: s.entry.id,
    label: s.entry.label,
    provider: s.entry.config.provider,
    model: s.entry.config.model,
    text: s.res.text,
    handoff: s.res.handoff,
    latencyMs: s.latencyMs,
    score: heuristicScore(s.res.text, s.res.handoff),
  }))

  // Sum token usage across participating models
  const totalUsage: AiUsage = successes.reduce(
    (acc, s) => ({
      promptTokens: acc.promptTokens + (s.res.usage?.promptTokens ?? 0),
      completionTokens: acc.completionTokens + (s.res.usage?.completionTokens ?? 0),
      totalTokens: acc.totalTokens + (s.res.usage?.totalTokens ?? 0),
    }),
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  )

  if (successes.length === 1) {
    const only = successes[0]
    return {
      text: only.res.text,
      handoff: only.res.handoff,
      usage: totalUsage,
      winner: {
        id: only.entry.id,
        label: only.entry.label,
        provider: only.entry.config.provider,
        model: only.entry.config.model,
        reason: 'Automatic failover winner (other model failed)',
      },
      candidates,
    }
  }

  // Ask judge (first active model) ONLY if we still have fast latency budget (<4.5s elapsed),
  // otherwise pick highest heuristic score immediately so customer gets a fast reply.
  let chosenIdx = 0
  let reason = 'Fast heuristic quality winner'

  const selectHeuristicBest = () => {
    let bestScore = -1
    candidates.forEach((c, idx) => {
      if (c.score > bestScore) {
        bestScore = c.score
        chosenIdx = idx
      }
    })
  }
  selectHeuristicBest()

  if (performance.now() - raceStart < 4_500) {
    try {
      const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
      const judgePrompt = [
        'You are an AI Quality & Conversion Judge for a WhatsApp CRM. Pick the SINGLE BEST candidate reply to send to the customer.',
        'Evaluate on:',
        '1. Accuracy & zero hallucinated prices, dates, or policy claims.',
        '2. Warm, human, persuasive personality tailored for WhatsApp (short readable paragraphs, crisp *bold* highlights, relevant emojis without spam).',
        '3. Clear, helpful next step or call-to-action that moves the customer closer to booking/resolution.',
        'Return ONLY valid JSON: {"winner_index": 0, "reason": "short 1-line reason"}',
      ].join('\n')
      const candidateBlock = candidates
        .map((c, idx) => `[Candidate ${idx} — ${c.label} (${c.model})]:\n${c.text || '(HANDOFF)'}`)
        .join('\n\n')
      const judgeRes = await Promise.race([
        generateReply({
          config: successes[0].entry.config,
          systemPrompt: judgePrompt,
          messages: [
            {
              role: 'user',
              content: `Customer message:\n${lastUserMsg}\n\n${candidateBlock}`,
            },
          ],
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Judge timeout (>3.5s)')), 3_500),
        ),
      ])
      const cleaned = judgeRes.text.replace(/```json|```/gi, '').trim()
      const parsed = JSON.parse(cleaned) as { winner_index?: number; reason?: string }
      if (
        typeof parsed.winner_index === 'number' &&
        parsed.winner_index >= 0 &&
        parsed.winner_index < candidates.length
      ) {
        chosenIdx = parsed.winner_index
        if (parsed.reason) reason = parsed.reason
      }
    } catch {
      selectHeuristicBest()
    }
  }

  const winning = successes[chosenIdx]
  return {
    text: winning.res.text,
    handoff: winning.res.handoff,
    usage: totalUsage,
    winner: {
      id: winning.entry.id,
      label: winning.entry.label,
      provider: winning.entry.config.provider,
      model: winning.entry.config.model,
      reason,
    },
    candidates,
  }
}
