import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  loadActiveAiPool: vi.fn(),
  generateReply: vi.fn(),
}))

vi.mock('./config', () => ({
  loadActiveAiPool: h.loadActiveAiPool,
}))

vi.mock('./generate', () => ({
  generateReply: h.generateReply,
}))

import { generateBestEnsembleReply } from './ensemble'

describe('generateBestEnsembleReply multi-provider failover', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fails over across diverse providers and Wave 2 when primary returns 503 maintenance_mode', async () => {
    h.loadActiveAiPool.mockResolvedValue([
      {
        id: 'primary',
        label: 'Primary (openai_compatible)',
        providerKey: 'openai_compatible',
        source: 'primary',
        config: {
          provider: 'openai_compatible',
          model: 'amazon.ergo-1.0',
          baseUrl: 'https://gateway-a.example/v1',
          apiKey: 'k1',
          systemPrompt: 'sys',
          isActive: true,
        },
      },
      {
        id: 'pool-1',
        label: 'Gateway A · model 2',
        providerKey: 'openai_compatible',
        source: 'connector',
        config: {
          provider: 'openai_compatible',
          model: 'amazon.nova-pro',
          baseUrl: 'https://gateway-a.example/v1',
          apiKey: 'k1',
          systemPrompt: 'sys',
          isActive: true,
        },
      },
      {
        id: 'pool-2',
        label: 'Google Gemini · gemini-2.5-flash',
        providerKey: 'gemini',
        source: 'connector',
        config: {
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          apiKey: 'k2',
          systemPrompt: 'sys',
          isActive: true,
        },
      },
    ])

    h.generateReply.mockImplementation(async ({ config }) => {
      if (config.provider === 'openai_compatible') {
        throw new Error('OpenAI-compatible provider API error (503): maintenance_mode')
      }
      return {
        text: 'Namaste! Here is your FLYONGO flight option from Darbhanga (DBR) to Delhi (DEL).',
        handoff: false,
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      }
    })

    const res = await generateBestEnsembleReply({
      db: {} as never,
      accountId: 'acc-1',
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'Hi' }],
    })

    expect(res.winner.provider).toBe('gemini')
    expect(res.winner.model).toBe('gemini-2.5-flash')
    expect(res.text).toContain('Darbhanga (DBR)')
  })
})
