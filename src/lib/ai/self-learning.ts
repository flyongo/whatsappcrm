import type { SupabaseClient } from '@supabase/supabase-js'
import {
  QA_MEMORY_DOC_TITLE,
  isReusableTravelQuery,
  saveBatchToSemanticMemory,
  saveToSemanticMemory,
} from './semantic-memory'

export interface ExtractedFaqPair {
  question: string
  answer: string
}

/**
 * Zero-token deterministic FAQ distillation from uploaded knowledge documents.
 * Supports:
 *   1. Explicit Q: ... / A: ... or Question: ... / Answer: ... blocks
 *   2. Markdown headings (# / ## / ###) followed by answer paragraphs
 *   3. Bullet/numbered policy lines ("Topic: explanation")
 */
export function extractFaqPairsFromDocument(
  title: string,
  content: string,
): ExtractedFaqPair[] {
  const pairs: ExtractedFaqPair[] = []
  const seenQ = new Set<string>()
  const cleanTitle = title.trim()

  const addPair = (q: string, a: string) => {
    const question = q.trim()
    const answer = a.trim().slice(0, 900)
    if (!isReusableTravelQuery(question, answer)) return
    const key = question.toLowerCase()
    if (seenQ.has(key)) return
    seenQ.add(key)
    pairs.push({ question, answer })
  }

  // 1. Explicit Q:/A: blocks
  const qaBlockRe =
    /(?:^|\n)\s*(?:Q(?:uestion)?)\s*[:.-]\s*(.+?)\n+\s*(?:A(?:nswer)?)\s*[:.-]\s*([\s\S]+?)(?=\n\s*(?:Q(?:uestion)?)\s*[:.-]|\n#{1,3}\s|$)/gi
  for (const m of content.matchAll(qaBlockRe)) {
    addPair(m[1], m[2].replace(/\n+/g, ' '))
  }

  // 2. Markdown headings -> section body
  const lines = content.split(/\r?\n/)
  let currentHeading = ''
  let bodyLines: string[] = []

  const flushSection = () => {
    if (currentHeading && bodyLines.length > 0) {
      const body = bodyLines.join(' ').replace(/\s+/g, ' ').trim()
      const q = /\?$/.test(currentHeading)
        ? currentHeading
        : cleanTitle && !currentHeading.toLowerCase().includes(cleanTitle.toLowerCase())
          ? `${cleanTitle}: ${currentHeading}`
          : `Tell me about ${currentHeading}`
      addPair(q, body)
    }
    bodyLines = []
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/)
    if (headingMatch) {
      flushSection()
      currentHeading = headingMatch[1].trim()
      continue
    }
    if (currentHeading && line) {
      bodyLines.push(line)
    }
  }
  flushSection()

  // 3. Fallback: if document has no headings/Q&A, index the whole document summary under its title
  if (pairs.length === 0 && cleanTitle.length >= 6 && content.trim().length >= 30) {
    addPair(`Tell me about ${cleanTitle}`, content.replace(/\s+/g, ' ').trim())
  }

  return pairs.slice(0, 40)
}

/**
 * Auto-distills an uploaded Knowledge Base document into Semantic Q&A Memory.
 */
export async function distillDocumentIntoMemory(
  db: SupabaseClient,
  accountId: string,
  title: string,
  content: string,
): Promise<number> {
  if (!title || title === QA_MEMORY_DOC_TITLE) return 0
  const pairs = extractFaqPairsFromDocument(title, content)
  if (pairs.length === 0) return 0
  return saveBatchToSemanticMemory(db, accountId, pairs, {
    safeForSharedReuse: true,
    provenance: 'approved_kb_doc',
  })
}

/**
 * Agent-in-the-Loop (AITL): when a human staff agent replies to a customer
 * in WhatsApp Inbox, learn the verified (customer question -> human answer) pair.
 */
export async function learnFromHumanAgentReply(
  db: SupabaseClient,
  accountId: string,
  conversationId: string,
  humanReplyText: string,
): Promise<boolean> {
  try {
    if (!humanReplyText || humanReplyText.trim().length < 20) return false
    const { data: lastCustomerMsg } = await db
      .from('messages')
      .select('content_text')
      .eq('conversation_id', conversationId)
      .eq('sender_type', 'customer')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    const question = lastCustomerMsg?.content_text?.trim() || ''
    if (!isReusableTravelQuery(question, humanReplyText)) return false

    await saveToSemanticMemory(db, accountId, question, humanReplyText)
    return true
  } catch {
    return false
  }
}

/**
 * 1-Click Self-Learning Distillation across all uploaded Knowledge Base documents
 * AND historical WhatsApp conversations in the workspace (zero AI tokens).
 */
export async function distillWorkspaceHistoryAndDocs(
  db: SupabaseClient,
  accountId: string,
): Promise<{
  learnedFromDocs: number
  learnedFromChats: number
  totalLearned: number
}> {
  // 1. Distill all Knowledge Base documents
  const { data: docs } = await db
    .from('ai_knowledge_documents')
    .select('title, content')
    .eq('account_id', accountId)
    .neq('title', QA_MEMORY_DOC_TITLE)

  const docPairs: ExtractedFaqPair[] = []
  for (const doc of docs ?? []) {
    if (doc.title && doc.content) {
      docPairs.push(...extractFaqPairsFromDocument(doc.title, doc.content))
    }
  }

  // 2. Distill resolved customer <-> agent/AI pairs from recent conversations
  const { data: convs } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .order('updated_at', { ascending: false })
    .limit(50)

  const convIds = (convs ?? []).map((c) => c.id)
  const chatPairs: ExtractedFaqPair[] = []

  if (convIds.length > 0) {
    const { data: msgs } = await db
      .from('messages')
      .select('conversation_id, sender_type, content_text, created_at')
      .in('conversation_id', convIds)
      .not('content_text', 'is', null)
      .order('created_at', { ascending: true })
      .limit(500)

    const lastCustomerByConv = new Map<string, string>()
    for (const m of msgs ?? []) {
      const text = (m.content_text || '').trim()
      if (!text) continue
      if (m.sender_type === 'customer') {
        lastCustomerByConv.set(m.conversation_id, text)
      } else if (m.sender_type === 'agent' || m.sender_type === 'ai') {
        const q = lastCustomerByConv.get(m.conversation_id)
        if (q && isReusableTravelQuery(q, text)) {
          chatPairs.push({ question: q, answer: text })
          lastCustomerByConv.delete(m.conversation_id)
        }
      }
    }
  }

  const learnedFromDocs =
    docPairs.length > 0
      ? await saveBatchToSemanticMemory(db, accountId, docPairs, {
          safeForSharedReuse: true,
          provenance: 'approved_kb_doc',
        })
      : 0
  // Customer chat pairs are NOT eligible for unverified workspace-wide shared answer reuse.
  const learnedFromChats = 0

  return {
    learnedFromDocs,
    learnedFromChats,
    totalLearned: learnedFromDocs + learnedFromChats,
  }
}
