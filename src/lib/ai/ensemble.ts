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

  // Smart First + Last + Fastest adaptive parallel race:
  // Always includes the first saved model, the last saved model, and the fastest
  // previously observed models (up to 4) so the quickest reliable provider wins in ~0.5–1.5s.
  const modelSpeedCache =
    (globalThis as unknown as { __flyongoModelSpeed?: Map<string, number> }).__flyongoModelSpeed ??
    new Map<string, number>()
  ;(globalThis as unknown as { __flyongoModelSpeed?: Map<string, number> }).__flyongoModelSpeed =
    modelSpeedCache

  const prioritized: AiPoolEntry[] = []
  const pickedIds = new Set<string>()
  const pushUnique = (e: AiPoolEntry | undefined) => {
    if (!e || pickedIds.has(e.id)) return
    pickedIds.add(e.id)
    prioritized.push(e)
  }
  pushUnique(pool[0])
  pushUnique(pool[pool.length - 1])
  const remainingBySpeed = [...pool].sort((a, b) => {
    const ka = `${a.config.provider}:${a.config.model}`
    const kb = `${b.config.provider}:${b.config.model}`
    return (modelSpeedCache.get(ka) ?? 5_000) - (modelSpeedCache.get(kb) ?? 5_000)
  })
  for (const e of remainingBySpeed) {
    if (prioritized.length >= 4) break
    pushUnique(e)
  }

  const activeSlice = prioritized
  type RaceHit = { entry: AiPoolEntry; res: GenerateResult; latencyMs: number }
  const successes: RaceHit[] = []
  let firstErr: unknown = null

  await new Promise<void>((resolve) => {
    let remaining = activeSlice.length
    let settledDone = false
    let graceTimer: ReturnType<typeof setTimeout> | null = null

    const finish = () => {
      if (settledDone) return
      settledDone = true
      if (graceTimer) clearTimeout(graceTimer)
      clearTimeout(hardTimer)
      resolve()
    }

    const hardTimer = setTimeout(finish, 6_500)

    activeSlice.forEach((entry) => {
      const started = performance.now()
      void generateReply({
        config: entry.config,
        systemPrompt,
        messages,
      })
        .then((res) => {
          if (settledDone) return
          if (res.text.trim() || res.handoff) {
            const latencyMs = Math.round(performance.now() - started)
            modelSpeedCache.set(`${entry.config.provider}:${entry.config.model}`, latencyMs)
            successes.push({
              entry,
              res,
              latencyMs,
            })
            const hitScore = heuristicScore(res.text, res.handoff)
            if (!graceTimer && remaining > 1) {
              // Strong reply? Wait just 200ms for any sibling; weak reply? Wait 600ms.
              graceTimer = setTimeout(finish, hitScore >= 65 ? 200 : 600)
            }
          }
        })
        .catch((err) => {
          if (!firstErr) firstErr = err
        })
        .finally(() => {
          remaining -= 1
          if (remaining <= 0) finish()
        })
    })
  })

  if (successes.length === 0) {
    throw firstErr instanceof Error ? firstErr : new Error('All active AI models failed to respond')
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

  // Pick highest heuristic quality score immediately (zero extra sequential Judge LLM call)
  let chosenIdx = 0
  let bestScore = -1
  candidates.forEach((c, idx) => {
    if (c.score > bestScore) {
      bestScore = c.score
      chosenIdx = idx
    }
  })
  const reason = `Fast parallel winner (${candidates[chosenIdx]?.latencyMs ?? 0}ms)`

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
