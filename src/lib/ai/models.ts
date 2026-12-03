import type { AiProvider } from './types'

export interface AiModelOption {
  id: string
  label: string
  tier: 'recommended' | 'fast' | 'reasoning' | 'flagship' | 'legacy'
  description: string
}

/**
 * Curated active models per provider (retired/shutdown models excluded).
 * Users can also click "Fetch Live Models" in Setup to query their
 * provider's live `/models` endpoint directly with their API key.
 */
export const AI_MODEL_CATALOG: Record<AiProvider, AiModelOption[]> = {
  openai: [
    {
      id: 'gpt-5.4-mini',
      label: 'GPT-5.4 Mini',
      tier: 'recommended',
      description: 'Best balance of speed, cost & WhatsApp CRM quality',
    },
    {
      id: 'gpt-5.4',
      label: 'GPT-5.4',
      tier: 'flagship',
      description: 'Flagship reasoning & complex multi-step workflows',
    },
    {
      id: 'gpt-4.1',
      label: 'GPT-4.1',
      tier: 'flagship',
      description: '1M-token context, strong instruction following',
    },
    {
      id: 'gpt-4.1-mini',
      label: 'GPT-4.1 Mini',
      tier: 'fast',
      description: 'Fast & economical for high-volume replies',
    },
    {
      id: 'gpt-4.1-nano',
      label: 'GPT-4.1 Nano',
      tier: 'fast',
      description: 'Ultra-low latency classification & routing',
    },
    {
      id: 'gpt-4o',
      label: 'GPT-4o',
      tier: 'legacy',
      description: 'Multimodal vision + text stable model',
    },
    {
      id: 'gpt-4o-mini',
      label: 'GPT-4o Mini',
      tier: 'legacy',
      description: 'Lightweight multimodal model',
    },
    {
      id: 'o4-mini',
      label: 'o4-mini',
      tier: 'reasoning',
      description: 'Fast STEM & pricing/logic reasoning model',
    },
  ],
  gemini: [
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      tier: 'recommended',
      description: 'Fast multimodal workhorse with 1M context',
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      tier: 'flagship',
      description: 'Deep reasoning, complex itineraries & analysis',
    },
    {
      id: 'gemini-2.5-flash-lite',
      label: 'Gemini 2.5 Flash-Lite',
      tier: 'fast',
      description: 'Ultra-fast & lowest cost for high-volume chats',
    },
    {
      id: 'gemini-2.0-flash',
      label: 'Gemini 2.0 Flash',
      tier: 'legacy',
      description: 'Previous stable Flash generation',
    },
  ],
  anthropic: [
    {
      id: 'claude-haiku-4-5-20251001',
      label: 'Claude Haiku 4.5',
      tier: 'recommended',
      description: 'Near-instant replies with strong safety & tone',
    },
    {
      id: 'claude-sonnet-4-6',
      label: 'Claude Sonnet 4.6',
      tier: 'flagship',
      description: 'Latest balanced flagship for sales & templates',
    },
    {
      id: 'claude-opus-4-6',
      label: 'Claude Opus 4.6',
      tier: 'reasoning',
      description: 'Highest intelligence for complex strategy & QA',
    },
    {
      id: 'claude-sonnet-4-5-20250929',
      label: 'Claude Sonnet 4.5',
      tier: 'legacy',
      description: 'Previous Sonnet 4.5 snapshot',
    },
  ],
  openai_compatible: [
    {
      id: 'google/gemini-2.5-flash',
      label: 'OpenRouter · Gemini 2.5 Flash',
      tier: 'recommended',
      description: 'Via OpenRouter (openrouter.ai/api/v1)',
    },
    {
      id: 'openai/gpt-5.4-mini',
      label: 'OpenRouter · GPT-5.4 Mini',
      tier: 'fast',
      description: 'Via OpenRouter (openrouter.ai/api/v1)',
    },
    {
      id: 'anthropic/claude-sonnet-4-6',
      label: 'OpenRouter · Claude Sonnet 4.6',
      tier: 'flagship',
      description: 'Via OpenRouter (openrouter.ai/api/v1)',
    },
    {
      id: 'llama-3.3-70b-versatile',
      label: 'Groq · Llama 3.3 70B',
      tier: 'fast',
      description: 'Ultra-fast inference via api.groq.com/openai/v1',
    },
    {
      id: 'llama-3.1-8b-instant',
      label: 'Groq · Llama 3.1 8B Instant',
      tier: 'fast',
      description: 'Sub-second responses via api.groq.com/openai/v1',
    },
    {
      id: 'sonar-pro',
      label: 'Perplexity · Sonar Pro',
      tier: 'reasoning',
      description: 'Live web-grounded search via api.perplexity.ai',
    },
    {
      id: 'deepseek-chat',
      label: 'DeepSeek · V3 Chat',
      tier: 'fast',
      description: 'Economical chat via api.deepseek.com/v1',
    },
    {
      id: 'grok-3-mini',
      label: 'xAI · Grok 3 Mini',
      tier: 'fast',
      description: 'Fast reasoning via api.x.ai/v1',
    },
  ],
}

/**
 * Retired/deprecated model IDs mapped to their recommended active replacement.
 * Used to warn admins in Setup and offer a 1-click upgrade.
 */
export const DEPRECATED_MODEL_REPLACEMENTS: Record<string, string> = {
  'gpt-3.5-turbo': 'gpt-4.1-mini',
  'gpt-4-turbo-preview': 'gpt-4.1',
  'gpt-4-0613': 'gpt-4.1',
  'gpt-4-32k': 'gpt-4.1',
  'gemini-1.0-pro': 'gemini-2.5-flash',
  'gemini-1.5-pro': 'gemini-2.5-pro',
  'gemini-1.5-pro-latest': 'gemini-2.5-pro',
  'gemini-1.5-flash': 'gemini-2.5-flash',
  'gemini-1.5-flash-latest': 'gemini-2.5-flash',
  'gemini-1.5-flash-8b': 'gemini-2.5-flash-lite',
  'claude-3-opus-20240229': 'claude-opus-4-6',
  'claude-3-sonnet-20240229': 'claude-sonnet-4-6',
  'claude-3-haiku-20240307': 'claude-haiku-4-5-20251001',
  'claude-3-5-sonnet-20240620': 'claude-sonnet-4-6',
  'claude-3-5-sonnet-20241022': 'claude-sonnet-4-6',
}

export function getDeprecatedReplacement(model: string): string | null {
  const key = model.trim().toLowerCase()
  return DEPRECATED_MODEL_REPLACEMENTS[key] ?? null
}
