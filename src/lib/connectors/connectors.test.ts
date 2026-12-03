import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/i18n/translate', () => ({
  getT: () => (k: string) => k,
  t: (k: string) => k,
  translate: (k: string) => k,
  getTranslator: () => (k: string) => k,
}))

vi.mock('@/lib/whatsapp/send-message', () => ({
  sendMessageToConversation: vi.fn(),
}))

import {
  CRM_CONNECTOR_CATALOG,
  getCatalogEntry,
  type AiSalesAgentRow,
  type CrmConnectorRow,
} from './types'
import {
  decryptCrmSecrets,
  encryptCrmSecrets,
  isValidCrmCategory,
  isValidCrmProvider,
  sanitizeCrmConnectorForClient,
} from './crm-connectors'
import {
  buildSalesAgentSystemPromptAddon,
  computeLeadStage,
  parseActionsFromAgentOutput,
  stripAgentActions,
} from '@/lib/ai/sales-agent'

describe('Universal Connectors Catalog & Secrets', () => {
  it('covers all 64 providers across CRM, E-Commerce, Automation, Search/RAG, Ad Attribution, and LLM Fallback', () => {
    expect(CRM_CONNECTOR_CATALOG.length).toBe(64)
    const openSourceEntries = CRM_CONNECTOR_CATALOG.filter((e) => e.openSource)
    expect(openSourceEntries.map((e) => e.provider)).toEqual(
      expect.arrayContaining(['woocommerce', 'opencart', 'n8n', 'searxng', 'duckduckgo', 'ollama', 'vllm', 'huggingface']),
    )
    expect(getCatalogEntry('zoho_crm')?.defaultBaseUrl).toBe('https://www.zohoapis.in')
    expect(getCatalogEntry('ollama')?.defaultBaseUrl).toBe('http://localhost:11434/v1')
  })

  it('validates connector categories and provider membership accurately', () => {
    expect(isValidCrmCategory('crm')).toBe(true)
    expect(isValidCrmCategory('search_rag')).toBe(true)
    expect(isValidCrmCategory('llm_fallback')).toBe(true)
    expect(isValidCrmCategory('invalid_cat')).toBe(false)

    expect(isValidCrmProvider('automation', 'n8n')).toBe(true)
    expect(isValidCrmProvider('automation', 'hubspot')).toBe(false)
    expect(isValidCrmProvider('search_rag', 'searxng')).toBe(true)
    expect(isValidCrmProvider('llm_fallback', 'ollama')).toBe(true)
    expect(isValidCrmProvider('ad_attribution', 'meta_capi')).toBe(true)
  })

  it('encrypts secrets at rest and strips ciphertext when sanitizing for client', () => {
    process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    const encrypted = encryptCrmSecrets({ api_key: 'tavily-secret-123', access_token: 'tok-xyz' })
    expect(encrypted).toBeTruthy()
    expect(encrypted).not.toContain('tavily-secret-123')

    const row: CrmConnectorRow = {
      id: 'conn-1',
      account_id: 'acct-1',
      created_by: 'user-1',
      category: 'search_rag',
      provider: 'tavily',
      name: 'Tavily Live RAG',
      is_active: true,
      config: {},
      secrets_encrypted: encrypted,
      last_tested_at: null,
      last_test_status: null,
      last_test_error: null,
      last_synced_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    expect(decryptCrmSecrets(row)).toEqual({
      api_key: 'tavily-secret-123',
      access_token: 'tok-xyz',
    })

    const pub = sanitizeCrmConnectorForClient(row)
    expect('secrets_encrypted' in pub).toBe(false)
    expect(pub.has_secrets).toBe(true)
    expect(pub.configured_secret_keys).toEqual(['api_key', 'access_token'])
  })
})

describe('Jio Haptik / Interakt AI Sales Agent Engine', () => {
  it('computes lead stages consistently across score thresholds', () => {
    expect(computeLeadStage(0)).toBe('new')
    expect(computeLeadStage(20)).toBe('qualifying')
    expect(computeLeadStage(55)).toBe('qualified')
    expect(computeLeadStage(80)).toBe('hot')
  })

  it('parses structured ACTION directives and strips internal tags before sending to WhatsApp', () => {
    const raw = [
      'Namaste! Let me check Delhi to Dubai fares for 20th Dec right away.',
      '[[ACTION:{"tool":"qualify_lead","data":{"origin":"DEL","destination":"DXB"},"lead_score":60}]]',
      '[[ACTION:{"tool":"search_flights","origin":"DEL","destination":"DXB","departure_date":"2026-12-20","passengers":2}]]',
    ].join('\n\n')

    const parsed = parseActionsFromAgentOutput(raw)
    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toEqual({
      tool: 'qualify_lead',
      data: { origin: 'DEL', destination: 'DXB' },
      lead_score: 60,
    })
    expect(parsed[1]).toEqual({
      tool: 'search_flights',
      origin: 'DEL',
      destination: 'DXB',
      departure_date: '2026-12-20',
      passengers: 2,
    })

    const cleaned = stripAgentActions(raw)
    expect(cleaned).toBe('Namaste! Let me check Delhi to Dubai fares for 20th Dec right away.')
    expect(cleaned).not.toContain('[[ACTION')
  })

  it('builds persona system prompt highlighting missing qualification fields and allowed tools', () => {
    const agent: AiSalesAgentRow = {
      id: 'agent-1',
      account_id: 'acct-1',
      created_by: 'user-1',
      name: 'Flyongo Closer',
      role_type: 'travel_concierge',
      is_active: true,
      is_default: true,
      goal_prompt: 'Close DEL-DXB bookings quickly',
      tone: 'multilingual_indian',
      qualification_fields: [
        { key: 'origin', label: 'Origin', required: true },
        { key: 'destination', label: 'Destination', required: true },
      ],
      allowed_tools: ['qualify_lead', 'flight_search', 'negotiate_fare'],
      hot_lead_threshold: 70,
      auto_sync_crm: true,
      auto_create_deal: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const prompt = buildSalesAgentSystemPromptAddon(agent, { origin: 'DEL' })
    expect(prompt).toContain('Flyongo Closer')
    expect(prompt).toContain('destination (Destination, required)')
    expect(prompt).not.toContain('origin (Origin, required)')
    expect(prompt).toContain('negotiate_fare')
    expect(prompt).not.toContain('create_booking')
  })
})
