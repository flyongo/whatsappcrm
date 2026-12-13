import type { SupabaseClient } from '@supabase/supabase-js'

export const QA_MEMORY_DOC_TITLE = '__flyongo_qa_memory__'
const MAX_ENTRIES_PER_ACCOUNT = 120
const CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours

export type SemanticMemoryProvenance =
  | 'approved_faq'
  | 'approved_kb_doc'
  | 'auto_reply'
  | 'human_reply'
  | 'unknown'

export interface SemanticMemoryWriteOptions {
  safeForSharedReuse?: boolean
  provenance?: SemanticMemoryProvenance
}

const APPROVED_SHARED_PROVENANCES = new Set<SemanticMemoryProvenance>([
  'approved_faq',
  'approved_kb_doc',
])

export interface QaMemoryEntry {
  question: string
  answer: string
  tokens: string[]
  hits: number
  savedTokensEstimate: number
  createdAt: number
  lastHitAt: number
  /** Default-deny shared reuse flag: must be explicitly true with approved provenance. */
  safeForSharedReuse?: boolean
  provenance?: SemanticMemoryProvenance
}

export interface MemoryLookupResult {
  hitType: 'fast_path' | 'exact_memory' | 'semantic_memory' | 'partial_hint' | 'miss'
  reply?: string
  hint?: string
  similarity: number
  matchedQuestion?: string
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'am', 'be', 'been',
  'do', 'does', 'did', 'can', 'could', 'will', 'would', 'should', 'may',
  'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why', 'how',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'it', 'its', 'this', 'that',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'about', 'as',
  'please', 'plz', 'pls', 'kindly', 'tell', 'give', 'share', 'know', 'need',
  'want', 'kya', 'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'se', 'me', 'batao',
  'bataiye', 'chahiye', 'sir', 'madam', 'ji',
])

const SYNONYMS: Record<string, string> = {
  required: 'need',
  needed: 'need',
  require: 'need',
  requirements: 'need',
  requirement: 'need',
  documents: 'doc',
  document: 'doc',
  docs: 'doc',
  charges: 'price',
  fees: 'price',
  fee: 'price',
  cost: 'price',
  fare: 'price',
  fares: 'price',
  timings: 'time',
  timing: 'time',
  hours: 'time',
  baggage: 'bag',
  luggage: 'bag',
  bags: 'bag',
}

// Hot in-memory cache: accountId -> { entries, loadedFromDbAt }
const hotCache = new Map<
  string,
  { entries: QaMemoryEntry[]; loadedFromDbAt: number }
>()

export function extractSignificantTokens(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\s\u0900-\u097f]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    .map((t) => SYNONYMS[t] ?? t)
  return [...new Set(raw)]
}

function buildBigrams(tokens: string[]): Set<string> {
  const out = new Set<string>()
  for (let i = 0; i < tokens.length - 1; i++) {
    out.add(`${tokens[i]}_${tokens[i + 1]}`)
  }
  return out
}

export function computeSemanticSimilarity(aText: string, bTokens: string[]): number {
  const aTokens = extractSignificantTokens(aText)
  if (aTokens.length === 0 || bTokens.length === 0) return 0

  const aSet = new Set(aTokens)
  const bSet = new Set(bTokens)

  let overlap = 0
  for (const t of aSet) {
    if (bSet.has(t)) overlap++
  }
  if (overlap === 0) return 0

  const union = new Set([...aSet, ...bSet]).size
  const jaccard = overlap / union
  const recall = overlap / Math.max(aSet.size, bSet.size)

  const aBi = buildBigrams(aTokens)
  const bBi = buildBigrams(bTokens)
  let biOverlap = 0
  for (const bg of aBi) {
    if (bBi.has(bg)) biOverlap++
  }
  const biScore =
    aBi.size > 0 && bBi.size > 0 ? biOverlap / Math.max(aBi.size, bBi.size) : 0

  return Math.round((0.45 * jaccard + 0.35 * recall + 0.2 * biScore) * 1000) / 1000
}

/**
 * Queries containing personal identifiers, dates, PNR/booking refs, or flight numbers
 * must NEVER be cached globally across users.
 */
export function isReusableTravelQuery(question: string, answer: string): boolean {
  const q = question.trim()
  if (q.length < 10 || q.length > 260) return false
  if (!answer || answer.trim().length < 20) return false
  if (/\[\[ACTION:/i.test(answer)) return false

  // Skip personal/date-specific/booking-specific queries
  if (/\b(my|mine|mera|meri|pnr|booking|ticket|invoice|refund|otp|passport)\b/i.test(q)) {
    return false
  }
  // Skip queries with specific dates, prices, or 6+ digit numbers/phones
  if (/\b\d{1,2}\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(q)) {
    return false
  }
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(q) || /\d{6,}/.test(q)) {
    return false
  }
  return true
}

/**
 * Defense-in-depth check for live travel quotes, fares, availability,
 * or customer-specific / personalized content across English, Hindi, and Hinglish.
 */
export function containsLiveTravelOrPersonalData(text: string): boolean {
  if (!text) return false
  return /(?:₹|\$|€|£|\b(?:INR|USD|EUR|AED|DEL|DXN|HDO|SXR|BOM|BLR|PNR|flight|fare|ticket|hotel|check-in|nonstop|IndiGo|Air India|SpiceJet|Vistara|Akasa|booking|quotation|quote|itinerary|refund|otp|passport|passenger|kiraya|yatra|naam)\b|[\u0900-\u097f]*(?:किराया|टिकट|फ्लाइट|बुकिंग|होटल))/i.test(
    text,
  )
}

/**
 * Default-deny eligibility gate for shared workspace semantic memory.
 * Unknown, legacy, unclassified, or auto-generated entries are rejected.
 */
export function isEntryEligibleForSharedReuse(entry: QaMemoryEntry | null | undefined): boolean {
  if (!entry) return false
  if (entry.safeForSharedReuse !== true) return false
  if (!entry.provenance || !APPROVED_SHARED_PROVENANCES.has(entry.provenance)) return false
  if (!isReusableTravelQuery(entry.question, entry.answer)) return false
  if (
    containsLiveTravelOrPersonalData(entry.question) ||
    containsLiveTravelOrPersonalData(entry.answer)
  ) {
    return false
  }
  return true
}

/**
 * Clear in-memory hotCache (intended for isolated unit/security tests).
 */
export function resetSemanticMemoryHotCacheForTests(accountId?: string): void {
  if (accountId) hotCache.delete(accountId)
  else hotCache.clear()
}

/**
 * Tier 1: Zero-token deterministic fast-path (<2ms) for greetings & acknowledgements.
 */
export function matchZeroTokenFastPath(
  messageText: string,
  customerName?: string | null,
): string | null {
  const clean = messageText
    .trim()
    .toLowerCase()
    .replace(/[!.,?🙏👋😊]+$/g, '')
    .trim()

  if (!clean || clean.length > 40) return null

  const firstName = customerName?.trim().split(/\s+/)[0]
  const greetName = firstName && !/^\+?\d+$/.test(firstName) ? ` ${firstName}` : ''

  if (
    /^(hi+|hello+|hey+|hlo+|namaste+|salam|good\s*(morning|afternoon|evening)|hola)$/.test(
      clean,
    )
  ) {
    return `Hi${greetName}! Welcome to *FLYONGO Travel Concierge*. How can I help you today — flights, hotel deals, holiday packages, or visa assistance?`
  }

  if (
    /^(thanks?|thank\s*you|thx|ty|ok+|okay+|got\s*it|great|awesome|cool|noted|bye|goodbye)$/.test(
      clean,
    )
  ) {
    if (/bye|goodbye/.test(clean)) {
      return `Thank you for choosing *FLYONGO*${greetName}! Message anytime when you're ready to plan your next trip.`
    }
    return `You're welcome${greetName}! Let me know whenever you need flight fares, itineraries, or travel assistance.`
  }

  return null
}

async function ensureAccountMemoryLoaded(
  db: SupabaseClient,
  accountId: string,
): Promise<QaMemoryEntry[]> {
  const existing = hotCache.get(accountId)
  const now = Date.now()
  if (existing && now - existing.loadedFromDbAt < 5 * 60 * 1000) {
    return existing.entries.filter((e) => now - e.createdAt < CACHE_TTL_MS)
  }

  try {
    const { data } = await db
      .from('ai_knowledge_documents')
      .select('content')
      .eq('account_id', accountId)
      .eq('title', QA_MEMORY_DOC_TITLE)
      .maybeSingle()

    let entries: QaMemoryEntry[] = []
    if (data?.content) {
      const parsed = JSON.parse(data.content) as unknown
      if (Array.isArray(parsed)) {
        entries = (parsed as QaMemoryEntry[]).filter(
          (e) =>
            e &&
            typeof e.question === 'string' &&
            typeof e.answer === 'string' &&
            Array.isArray(e.tokens) &&
            now - (e.createdAt || 0) < CACHE_TTL_MS,
        )
      }
    }
    hotCache.set(accountId, { entries, loadedFromDbAt: now })
    return entries
  } catch {
    hotCache.set(accountId, { entries: [], loadedFromDbAt: now })
    return []
  }
}

async function persistAccountMemory(
  db: SupabaseClient,
  accountId: string,
  entries: QaMemoryEntry[],
): Promise<void> {
  try {
    const trimmed = entries.slice(-MAX_ENTRIES_PER_ACCOUNT)
    const content = JSON.stringify(trimmed)
    const { data: existing } = await db
      .from('ai_knowledge_documents')
      .select('id')
      .eq('account_id', accountId)
      .eq('title', QA_MEMORY_DOC_TITLE)
      .maybeSingle()

    if (existing?.id) {
      await db
        .from('ai_knowledge_documents')
        .update({ content, updated_at: new Date().toISOString() })
        .eq('id', existing.id)
    } else {
      await db.from('ai_knowledge_documents').insert({
        account_id: accountId,
        title: QA_MEMORY_DOC_TITLE,
        content,
      })
    }
  } catch {
    // Non-blocking: hotCache still serves hits even if DB write fails
  }
}

/**
 * Tier 2: Lookup in workspace Q&A memory before calling the LLM API.
 */
export async function lookupSemanticMemory(
  db: SupabaseClient,
  accountId: string,
  question: string,
  customerName?: string | null,
  options?: { skipGreetingFastPath?: boolean },
): Promise<MemoryLookupResult> {
  if (!options?.skipGreetingFastPath) {
    const fastReply = matchZeroTokenFastPath(question, customerName)
    if (fastReply) {
      return { hitType: 'fast_path', reply: fastReply, similarity: 1 }
    }
  }

  const entries = await ensureAccountMemoryLoaded(db, accountId)
  if (entries.length === 0) {
    return { hitType: 'miss', similarity: 0 }
  }

  const normalizedQ = question.trim().toLowerCase()
  let bestEntry: QaMemoryEntry | null = null
  let bestScore = 0

  for (const entry of entries) {
    if (!isEntryEligibleForSharedReuse(entry)) continue
    if (entry.question.trim().toLowerCase() === normalizedQ) {
      entry.hits += 1
      entry.lastHitAt = Date.now()
      entry.savedTokensEstimate += Math.max(250, Math.round(entry.answer.length / 3) + 200)
      return {
        hitType: 'exact_memory',
        reply: entry.answer,
        similarity: 1,
        matchedQuestion: entry.question,
      }
    }

    const score = computeSemanticSimilarity(question, entry.tokens)
    if (score > bestScore) {
      bestScore = score
      bestEntry = entry
    }
  }

  if (bestEntry && bestScore >= 0.68) {
    bestEntry.hits += 1
    bestEntry.lastHitAt = Date.now()
    bestEntry.savedTokensEstimate += Math.max(250, Math.round(bestEntry.answer.length / 3) + 200)
    return {
      hitType: 'semantic_memory',
      reply: bestEntry.answer,
      similarity: bestScore,
      matchedQuestion: bestEntry.question,
    }
  }

  if (bestEntry && bestScore >= 0.45) {
    return {
      hitType: 'partial_hint',
      hint: `Prior verified FlyOnGo answer for "${bestEntry.question}": ${bestEntry.answer}`,
      similarity: bestScore,
      matchedQuestion: bestEntry.question,
    }
  }

  return { hitType: 'miss', similarity: bestScore }
}

/**
 * Saves an explicitly approved generic FAQ Q&A pair into workspace memory (default-deny).
 * Entries without `safeForSharedReuse: true` and an approved FAQ/KB provenance are rejected.
 */
export async function saveToSemanticMemory(
  db: SupabaseClient,
  accountId: string,
  question: string,
  answer: string,
  options?: SemanticMemoryWriteOptions,
): Promise<boolean> {
  if (
    options?.safeForSharedReuse !== true ||
    !options.provenance ||
    !APPROVED_SHARED_PROVENANCES.has(options.provenance)
  ) {
    return false
  }
  if (!isReusableTravelQuery(question, answer)) return false
  if (
    containsLiveTravelOrPersonalData(question) ||
    containsLiveTravelOrPersonalData(answer)
  ) {
    return false
  }

  const tokens = extractSignificantTokens(question)
  if (tokens.length < 2) return false

  const entries = await ensureAccountMemoryLoaded(db, accountId)
  const normalizedQ = question.trim().toLowerCase()
  const now = Date.now()

  const existingIdx = entries.findIndex(
    (e) => e.question.trim().toLowerCase() === normalizedQ,
  )
  if (existingIdx !== -1) {
    entries[existingIdx] = {
      ...entries[existingIdx],
      answer: answer.trim(),
      tokens,
      lastHitAt: now,
      safeForSharedReuse: true,
      provenance: options.provenance,
    }
  } else {
    entries.push({
      question: question.trim(),
      answer: answer.trim(),
      tokens,
      hits: 0,
      savedTokensEstimate: 0,
      createdAt: now,
      lastHitAt: now,
      safeForSharedReuse: true,
      provenance: options.provenance,
    })
  }

  const trimmed = entries.slice(-MAX_ENTRIES_PER_ACCOUNT)
  hotCache.set(accountId, { entries: trimmed, loadedFromDbAt: now })
  await persistAccountMemory(db, accountId, trimmed)
  return true
}

/**
 * Batch-saves explicitly approved generic FAQ Q&A pairs into workspace memory with a single DB write.
 */
export async function saveBatchToSemanticMemory(
  db: SupabaseClient,
  accountId: string,
  pairs: Array<{ question: string; answer: string }>,
  options?: SemanticMemoryWriteOptions,
): Promise<number> {
  if (
    options?.safeForSharedReuse !== true ||
    !options.provenance ||
    !APPROVED_SHARED_PROVENANCES.has(options.provenance)
  ) {
    return 0
  }
  const entries = await ensureAccountMemoryLoaded(db, accountId)
  const now = Date.now()
  let addedOrUpdated = 0

  for (const pair of pairs) {
    if (!isReusableTravelQuery(pair.question, pair.answer)) continue
    if (
      containsLiveTravelOrPersonalData(pair.question) ||
      containsLiveTravelOrPersonalData(pair.answer)
    ) {
      continue
    }
    const tokens = extractSignificantTokens(pair.question)
    if (tokens.length < 2) continue

    const normalizedQ = pair.question.trim().toLowerCase()
    const idx = entries.findIndex(
      (e) => e.question.trim().toLowerCase() === normalizedQ,
    )
    if (idx !== -1) {
      entries[idx] = {
        ...entries[idx],
        answer: pair.answer.trim(),
        tokens,
        lastHitAt: now,
        safeForSharedReuse: true,
        provenance: options.provenance,
      }
    } else {
      entries.push({
        question: pair.question.trim(),
        answer: pair.answer.trim(),
        tokens,
        hits: 0,
        savedTokensEstimate: 0,
        createdAt: now,
        lastHitAt: now,
        safeForSharedReuse: true,
        provenance: options.provenance,
      })
    }
    addedOrUpdated += 1
  }

  if (addedOrUpdated > 0) {
    const trimmed = entries.slice(-MAX_ENTRIES_PER_ACCOUNT)
    hotCache.set(accountId, { entries: trimmed, loadedFromDbAt: now })
    await persistAccountMemory(db, accountId, trimmed)
  }

  return addedOrUpdated
}

export async function getSemanticMemoryStats(
  db: SupabaseClient,
  accountId: string,
): Promise<{
  entryCount: number
  totalHits: number
  estimatedTokensSaved: number
  topQuestions: Array<{ question: string; hits: number; savedTokensEstimate: number }>
}> {
  const entries = await ensureAccountMemoryLoaded(db, accountId)
  let totalHits = 0
  let estimatedTokensSaved = 0
  for (const e of entries) {
    totalHits += e.hits
    estimatedTokensSaved += e.savedTokensEstimate
  }
  const topQuestions = [...entries]
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 10)
    .map((e) => ({
      question: e.question,
      hits: e.hits,
      savedTokensEstimate: e.savedTokensEstimate,
    }))
  return {
    entryCount: entries.length,
    totalHits,
    estimatedTokensSaved,
    topQuestions,
  }
}

export async function clearSemanticMemory(
  db: SupabaseClient,
  accountId: string,
): Promise<void> {
  hotCache.set(accountId, { entries: [], loadedFromDbAt: Date.now() })
  await db
    .from('ai_knowledge_documents')
    .delete()
    .eq('account_id', accountId)
    .eq('title', QA_MEMORY_DOC_TITLE)
}
