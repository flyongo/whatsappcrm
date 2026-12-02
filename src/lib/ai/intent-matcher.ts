import type { AiIntentRule } from '@/types'

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s\u0900-\u097f]/g, ' ')
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2),
  )
}

/**
 * Computes semantic/lexical confidence (0..1) between an inbound customer
 * message and a configured AI Intent Rule (`sample_phrases` + `description`).
 */
export function scoreIntentMatch(messageText: string, rule: Pick<AiIntentRule, 'name' | 'description' | 'sample_phrases'>): number {
  const cleanMsg = messageText.trim().toLowerCase()
  if (!cleanMsg) return 0

  let best = 0
  const msgTokens = tokenize(cleanMsg)

  for (const phrase of rule.sample_phrases ?? []) {
    const cleanPhrase = phrase.trim().toLowerCase()
    if (!cleanPhrase) continue
    if (cleanMsg === cleanPhrase) return 1
    if (cleanMsg.includes(cleanPhrase)) {
      best = Math.max(best, 0.88)
      continue
    }
    const pTokens = tokenize(cleanPhrase)
    if (pTokens.size === 0 || msgTokens.size === 0) continue
    let overlap = 0
    for (const tok of pTokens) {
      if (msgTokens.has(tok)) overlap++
    }
    const union = new Set([...msgTokens, ...pTokens]).size
    const jaccard = union > 0 ? overlap / union : 0
    const recall = overlap / pTokens.size
    const combined = Math.min(0.95, 0.45 * jaccard + 0.55 * recall)
    if (combined > best) best = combined
  }

  if (best < 0.5 && rule.description) {
    const dTokens = tokenize(`${rule.name} ${rule.description}`)
    let overlap = 0
    for (const tok of dTokens) {
      if (msgTokens.has(tok)) overlap++
    }
    if (dTokens.size > 0) {
      const descScore = (overlap / Math.max(1, Math.min(dTokens.size, 6))) * 0.75
      best = Math.max(best, descScore)
    }
  }

  return Math.round(best * 100) / 100
}

export function findBestIntentRule(
  messageText: string,
  rules: AiIntentRule[],
): { rule: AiIntentRule; score: number } | null {
  let winner: { rule: AiIntentRule; score: number } | null = null
  for (const rule of rules) {
    if (!rule.is_active) continue
    const score = scoreIntentMatch(messageText, rule)
    const threshold = Number(rule.confidence_threshold ?? 0.65)
    if (score >= threshold && (!winner || score > winner.score)) {
      winner = { rule, score }
    }
  }
  return winner
}
