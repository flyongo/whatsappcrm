import { beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  QA_MEMORY_DOC_TITLE,
  containsLiveTravelOrPersonalData,
  extractSignificantTokens,
  isEntryEligibleForSharedReuse,
  lookupSemanticMemory,
  resetSemanticMemoryHotCacheForTests,
  saveBatchToSemanticMemory,
  saveToSemanticMemory,
  type QaMemoryEntry,
} from './semantic-memory'

function createMemoryFakeDb(
  docsByAccount: Record<string, QaMemoryEntry[]> = {},
  options: { throwOnSelect?: boolean } = {},
) {
  const store = new Map<string, string>(
    Object.entries(docsByAccount).map(([acc, entries]) => [acc, JSON.stringify(entries)]),
  )

  const db = {
    from(table: string) {
      if (table !== 'ai_knowledge_documents') {
        throw new Error(`Unexpected table: ${table}`)
      }
      let eqAccount = ''
      let eqTitle = ''
      let op: 'select' | 'update' | 'insert' | 'delete' = 'select'
      let updateContent = ''

      const builder: Record<string, unknown> = {
        select: () => {
          op = 'select'
          return builder
        },
        update: (patch: { content?: string }) => {
          op = 'update'
          if (typeof patch.content === 'string') updateContent = patch.content
          return builder
        },
        insert: (row: { account_id: string; title: string; content: string }) => {
          op = 'insert'
          if (row.title === QA_MEMORY_DOC_TITLE) {
            store.set(row.account_id, row.content)
          }
          return Promise.resolve({ data: null, error: null })
        },
        delete: () => {
          op = 'delete'
          return builder
        },
        eq: (col: string, val: string) => {
          if (col === 'account_id') eqAccount = val
          if (col === 'title') eqTitle = val
          if (op === 'update' && eqAccount && updateContent) {
            store.set(eqAccount, updateContent)
          }
          if (op === 'delete' && eqAccount && eqTitle === QA_MEMORY_DOC_TITLE) {
            store.delete(eqAccount)
          }
          return builder
        },
        maybeSingle: async () => {
          if (options.throwOnSelect) {
            throw new Error('simulated DB read failure')
          }
          const content = store.get(eqAccount)
          if (!content) return { data: null, error: null }
          return { data: { id: `doc-${eqAccount}`, content }, error: null }
        },
      }
      return builder
    },
  }

  return { db: db as unknown as SupabaseClient, store }
}

describe('Semantic Memory Default-Deny Isolation & Security Acceptance', () => {
  beforeEach(() => {
    resetSemanticMemoryHotCacheForTests()
  })

  it('1. rejects existing unsafe cached replies even if flagged safeForSharedReuse', async () => {
    const now = Date.now()
    const unsafeEntry: QaMemoryEntry = {
      question: 'Best flight from DXN to SXR tomorrow',
      answer: 'IndiGo flight 6E-201 from DEL to SXR at ₹5,420.',
      tokens: extractSignificantTokens('Best flight from DXN to SXR tomorrow'),
      hits: 0,
      savedTokensEstimate: 0,
      createdAt: now,
      lastHitAt: now,
      safeForSharedReuse: true,
      provenance: 'approved_faq',
    }
    expect(isEntryEligibleForSharedReuse(unsafeEntry)).toBe(false)

    const { db } = createMemoryFakeDb({ 'acct-1': [unsafeEntry] })
    const res = await lookupSemanticMemory(
      db,
      'acct-1',
      'Best flight from DXN to SXR tomorrow',
      'Aarav',
      { skipGreetingFastPath: true },
    )
    expect(res.hitType).toBe('miss')
    expect(res.reply).toBeUndefined()
  })

  it('2. rejects legacy / unclassified historical entries without approved provenance', async () => {
    const now = Date.now()
    const legacyEntry: QaMemoryEntry = {
      question: 'What is the check-in baggage limit for domestic travel?',
      answer: 'Standard domestic check-in baggage allowance is 15 kg.',
      tokens: extractSignificantTokens(
        'What is the check-in baggage limit for domestic travel?',
      ),
      hits: 3,
      savedTokensEstimate: 900,
      createdAt: now,
      lastHitAt: now,
      // No safeForSharedReuse or provenance (legacy stored entry)
    }
    expect(isEntryEligibleForSharedReuse(legacyEntry)).toBe(false)

    const { db } = createMemoryFakeDb({ 'acct-1': [legacyEntry] })
    const res = await lookupSemanticMemory(
      db,
      'acct-1',
      'What is the check-in baggage limit for domestic travel?',
      null,
      { skipGreetingFastPath: true },
    )
    expect(res.hitType).toBe('miss')
    expect(res.reply).toBeUndefined()
  })

  it('3. refuses to write customer-specific or unapproved replies (default-deny)', async () => {
    const { db, store } = createMemoryFakeDb()
    const savedDefault = await saveToSemanticMemory(
      db,
      'acct-1',
      'What are your office hours in Mumbai?',
      'Our Mumbai travel desk is open Monday to Saturday, 9 AM to 7 PM IST.',
    )
    expect(savedDefault).toBe(false)
    expect(store.get('acct-1')).toBeUndefined()

    const savedAutoReply = await saveToSemanticMemory(
      db,
      'acct-1',
      'What are your office hours in Mumbai?',
      'Our Mumbai travel desk is open Monday to Saturday, 9 AM to 7 PM IST.',
      { safeForSharedReuse: true, provenance: 'auto_reply' },
    )
    expect(savedAutoReply).toBe(false)
    expect(store.get('acct-1')).toBeUndefined()

    const batchCount = await saveBatchToSemanticMemory(db, 'acct-1', [
      {
        question: 'What are your office hours in Mumbai?',
        answer: 'Our Mumbai travel desk is open Monday to Saturday, 9 AM to 7 PM IST.',
      },
    ])
    expect(batchCount).toBe(0)
  })

  it('4. isolates accounts completely in both hotCache and DB', async () => {
    const { db } = createMemoryFakeDb()
    const saved = await saveToSemanticMemory(
      db,
      'acct-A',
      'What are your customer support hours and weekend availability?',
      'Our travel support team is available Monday through Saturday from 9 AM to 7 PM IST.',
      { safeForSharedReuse: true, provenance: 'approved_faq' },
    )
    expect(saved).toBe(true)

    const hitA = await lookupSemanticMemory(
      db,
      'acct-A',
      'What are your customer support hours and weekend availability?',
      null,
      { skipGreetingFastPath: true },
    )
    expect(hitA.hitType).toBe('exact_memory')
    expect(hitA.reply).toContain('Monday through Saturday')

    const hitB = await lookupSemanticMemory(
      db,
      'acct-B',
      'What are your customer support hours and weekend availability?',
      null,
      { skipGreetingFastPath: true },
    )
    expect(hitB.hitType).toBe('miss')
    expect(hitB.reply).toBeUndefined()
  })

  it('5. protects Hindi, Hinglish, and English personalized/fare queries equally', () => {
    expect(
      containsLiveTravelOrPersonalData('Mera Delhi se Goa flight ka kiraya kya hai?'),
    ).toBe(true)
    expect(
      containsLiveTravelOrPersonalData('भाई दिल्ली से मुंबई की फ्लाइट का किराया बताओ'),
    ).toBe(true)
    expect(
      containsLiveTravelOrPersonalData('Need quotation for ₹12,500 hotel package'),
    ).toBe(true)
    expect(
      containsLiveTravelOrPersonalData(
        'What are your standard customer support working hours?',
      ),
    ).toBe(false)
  })

  it('6. rejects expired entries past the 24h TTL', async () => {
    const expiredAt = Date.now() - 25 * 60 * 60 * 1000
    const expiredFaq: QaMemoryEntry = {
      question: 'What are your standard customer support working hours?',
      answer: 'Support is available Monday through Saturday from 9 AM to 7 PM IST.',
      tokens: extractSignificantTokens(
        'What are your standard customer support working hours?',
      ),
      hits: 1,
      savedTokensEstimate: 250,
      createdAt: expiredAt,
      lastHitAt: expiredAt,
      safeForSharedReuse: true,
      provenance: 'approved_faq',
    }
    const { db } = createMemoryFakeDb({ 'acct-1': [expiredFaq] })
    const res = await lookupSemanticMemory(
      db,
      'acct-1',
      'What are your standard customer support working hours?',
      null,
      { skipGreetingFastPath: true },
    )
    expect(res.hitType).toBe('miss')
  })

  it('7. allows explicitly approved generic FAQs and falls back safely on DB failure', async () => {
    const { db } = createMemoryFakeDb()
    const saved = await saveBatchToSemanticMemory(
      db,
      'acct-1',
      [
        {
          question: 'What are your standard customer support working hours?',
          answer: 'Our travel support team is available Monday to Saturday, 9 AM to 7 PM IST.',
        },
      ],
      { safeForSharedReuse: true, provenance: 'approved_kb_doc' },
    )
    expect(saved).toBe(1)

    const hit = await lookupSemanticMemory(
      db,
      'acct-1',
      'What are your standard customer support working hours?',
      null,
      { skipGreetingFastPath: true },
    )
    expect(hit.hitType).toBe('exact_memory')
    expect(hit.reply).toContain('Monday to Saturday')

    resetSemanticMemoryHotCacheForTests()
    const { db: failingDb } = createMemoryFakeDb({}, { throwOnSelect: true })
    const fallback = await lookupSemanticMemory(
      failingDb,
      'acct-1',
      'What are your standard customer support working hours?',
      null,
      { skipGreetingFastPath: true },
    )
    expect(fallback.hitType).toBe('miss')
  })
})
