import type { AiProvider } from './types'

export interface AiModelOption {
  id: string
  label: string
  tier: 'recommended' | 'fast' | 'reasoning' | 'flagship' | 'legacy'
  description: string
}

export interface AiProviderPreset {
  id: string
  label: string
  provider: AiProvider
  connectorProvider: string
  defaultModel: string
  baseUrl: string
  badge: string
}

/**
 * Master quick-setup directory covering Amazon Bedrock (Ergo & Nova),
 * Google Gemini, OpenAI, Anthropic, xAI Grok, DeepSeek, Mistral, Cohere,
 * Moonshot Kimi, OpenRouter, Groq, Fireworks AI, Perplexity, and Ollama.
 */
export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    provider: 'gemini',
    connectorProvider: 'gemini',
    defaultModel: 'gemini-2.5-flash',
    baseUrl: '',
    badge: 'Free Tier + 1M Context',
  },
  {
    id: 'openai',
    label: 'OpenAI GPT',
    provider: 'openai',
    connectorProvider: 'openai',
    defaultModel: 'gpt-5.4-mini',
    baseUrl: '',
    badge: 'Flagship Agents',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    provider: 'anthropic',
    connectorProvider: 'anthropic',
    defaultModel: 'claude-haiku-4-5-20251001',
    baseUrl: '',
    badge: 'Coding & Safety',
  },
  {
    id: 'amazon_bedrock',
    label: 'Amazon Bedrock (Ergo / Nova)',
    provider: 'openai_compatible',
    connectorProvider: 'amazon_bedrock',
    defaultModel: 'amazon.ergo-1.0',
    baseUrl: 'https://bedrock-mantle.us-east-1.api.aws/v1',
    badge: '1.1T MoE · 400+ tok/s',
  },
  {
    id: 'xai_grok',
    label: 'xAI Grok',
    provider: 'openai_compatible',
    connectorProvider: 'xai_grok',
    defaultModel: 'grok-4.7',
    baseUrl: 'https://api.x.ai/v1',
    badge: 'Live Web/X Search',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    provider: 'openai_compatible',
    connectorProvider: 'deepseek',
    defaultModel: 'deepseek-v4-pro',
    baseUrl: 'https://api.deepseek.com/v1',
    badge: 'Ultra-Low Cost',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    provider: 'openai_compatible',
    connectorProvider: 'mistral',
    defaultModel: 'mistral-large-4',
    baseUrl: 'https://api.mistral.ai/v1',
    badge: 'EU / OCR 4.1',
  },
  {
    id: 'cohere',
    label: 'Cohere Command',
    provider: 'openai_compatible',
    connectorProvider: 'cohere',
    defaultModel: 'command-a',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    badge: 'Enterprise RAG',
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi',
    provider: 'openai_compatible',
    connectorProvider: 'moonshot',
    defaultModel: 'kimi-k3',
    baseUrl: 'https://api.moonshot.ai/v1',
    badge: 'Long Context',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (All Models)',
    provider: 'openai_compatible',
    connectorProvider: 'openrouter',
    defaultModel: 'openrouter/auto',
    baseUrl: 'https://openrouter.ai/api/v1',
    badge: 'Unified Gateway',
  },
  {
    id: 'groq',
    label: 'Groq (Llama 4 / Qwen 3)',
    provider: 'openai_compatible',
    connectorProvider: 'groq',
    defaultModel: 'meta-llama/llama-4-maverick-17b-128e-instruct',
    baseUrl: 'https://api.groq.com/openai/v1',
    badge: '1000+ tok/s',
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    provider: 'openai_compatible',
    connectorProvider: 'fireworks',
    defaultModel: 'accounts/fireworks/models/ergo-1-0',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    badge: 'Fast Open-Weights',
  },
  {
    id: 'perplexity',
    label: 'Perplexity Sonar',
    provider: 'openai_compatible',
    connectorProvider: 'perplexity',
    defaultModel: 'sonar-pro',
    baseUrl: 'https://api.perplexity.ai',
    badge: 'Live Web Grounded',
  },
  {
    id: 'ollama',
    label: 'Ollama / Local GPU',
    provider: 'openai_compatible',
    connectorProvider: 'ollama',
    defaultModel: 'llama4',
    baseUrl: 'http://localhost:11434/v1',
    badge: 'Zero API Fees',
  },
]

/**
 * Complete master catalog of active models across all supported providers.
 * Deprecated/shutdown models are excluded and mapped in DEPRECATED_MODEL_REPLACEMENTS.
 */
export const AI_MODEL_CATALOG: Record<AiProvider, AiModelOption[]> = {
  openai: [
    { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', tier: 'flagship', description: 'Hardest multi-step reasoning & planning' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', tier: 'recommended', description: 'Everyday coding, sales & autonomous agents' },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', tier: 'flagship', description: 'Visual reasoning & computer-use agents' },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', tier: 'fast', description: '$0.10/1M input high-volume tier' },
    { id: 'gpt-5.6', label: 'GPT-5.6', tier: 'legacy', description: 'Active legacy GPT-5 generation' },
    { id: 'gpt-5.5', label: 'GPT-5.5', tier: 'legacy', description: 'Active legacy GPT-5 generation' },
    { id: 'gpt-5.4-mini', label: 'GPT-5.4 Mini', tier: 'fast', description: 'Fast & economical WhatsApp CRM default' },
    { id: 'gpt-5.4', label: 'GPT-5.4', tier: 'flagship', description: 'Flagship GPT-5.4 reasoning' },
    { id: 'gpt-4.1', label: 'GPT-4.1', tier: 'flagship', description: '1M-token context workhorse' },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', tier: 'fast', description: 'Economical fast replies' },
    { id: 'gpt-4o', label: 'GPT-4o', tier: 'legacy', description: 'Multimodal vision + text' },
    { id: 'o4-mini', label: 'o4-mini', tier: 'reasoning', description: 'Fast STEM & pricing logic' },
  ],
  gemini: [
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', tier: 'flagship', description: 'Deepest frontier reasoning & coding' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon', tier: 'fast', description: 'Fast coding, travel & data analysis' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', tier: 'recommended', description: 'Everyday agents, free-tier eligible' },
    { id: 'gemini-4-argon', label: 'Gemini 4 Argon', tier: 'flagship', description: '1M+ token frontier reasoning' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', tier: 'fast', description: 'High-speed production multimodal' },
    { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', tier: 'fast', description: 'Balanced speed & quality' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', tier: 'fast', description: 'Ultra-fast, lowest cost' },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', tier: 'fast', description: 'Lightweight high-volume routing' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', tier: 'recommended', description: 'Stable multimodal workhorse' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', tier: 'reasoning', description: 'Complex reasoning & itineraries' },
    { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', tier: 'fast', description: 'Low-cost classification' },
  ],
  anthropic: [
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', tier: 'flagship', description: 'Primary agentic coding & complex QA model' },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', tier: 'recommended', description: 'Balanced speed & intelligence' },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', tier: 'fast', description: 'Ultra-fast subagents & routing' },
    { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', tier: 'reasoning', description: 'Ultra-frontier creative & strategic reasoning' },
    { id: 'claude-fable-5-1', label: 'Claude Fable 5.1', tier: 'legacy', description: 'Previous Fable 5.1 tier' },
    { id: 'claude-sonnet-5', label: 'Claude Sonnet 5', tier: 'legacy', description: 'Active legacy Sonnet 5' },
    { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', tier: 'flagship', description: 'Balanced Sonnet 4.6' },
    { id: 'claude-opus-4-6', label: 'Claude Opus 4.6', tier: 'reasoning', description: 'Deep Opus 4.6 reasoning' },
    { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5', tier: 'fast', description: 'Near-instant Haiku 4.5' },
  ],
  openai_compatible: [
    // Amazon Bedrock (Ergo & Nova)
    { id: 'amazon.ergo-1.0', label: 'Amazon Ergo 1.0 (Bedrock)', tier: 'recommended', description: '1.1T MoE · 400+ tok/s · $1/$3 per 1M tokens' },
    { id: 'amazon.nova-2-lite-v1:0', label: 'Amazon Nova 2 Lite (Bedrock)', tier: 'reasoning', description: '1M context + Web Grounding + MCP' },
    { id: 'amazon.nova-2.5-sonic-v1:0', label: 'Amazon Nova 2.5 Sonic (Bedrock)', tier: 'fast', description: 'Low-latency speech & agentic voice' },
    { id: 'amazon.nova-pro-v1:0', label: 'Amazon Nova Pro (Bedrock)', tier: 'flagship', description: 'Multimodal text/image/video' },
    { id: 'amazon.nova-lite-v1:0', label: 'Amazon Nova Lite (Bedrock)', tier: 'fast', description: 'Low-cost multimodal' },
    { id: 'amazon.nova-micro-v1:0', label: 'Amazon Nova Micro (Bedrock)', tier: 'fast', description: 'Ultra-low-cost text classification' },
    // xAI Grok
    { id: 'grok-4.7', label: 'xAI · Grok 4.7', tier: 'flagship', description: '1M context + real-time web/X grounding' },
    { id: 'grok-4.6', label: 'xAI · Grok 4.6', tier: 'flagship', description: 'High-accuracy research & chat' },
    { id: 'grok-4.20-reasoning', label: 'xAI · Grok 4.20 Reasoning', tier: 'reasoning', description: 'Deep analytical reasoning' },
    { id: 'grok-3-mini', label: 'xAI · Grok 3 Mini', tier: 'fast', description: 'Fast economical Grok' },
    // DeepSeek
    { id: 'deepseek-v4-pro', label: 'DeepSeek · V4 Pro', tier: 'flagship', description: '1M context · Thinking & Non-Thinking modes' },
    { id: 'deepseek-v4.1-flash', label: 'DeepSeek · V4.1 Flash', tier: 'fast', description: 'Extreme cost-efficiency & speed' },
    { id: 'deepseek-chat', label: 'DeepSeek · V3 Chat', tier: 'fast', description: 'Economical general chat' },
    { id: 'deepseek-reasoner', label: 'DeepSeek · R1 Reasoner', tier: 'reasoning', description: 'Step-by-step math & logic' },
    // Mistral
    { id: 'mistral-large-4', label: 'Mistral · Large 4', tier: 'flagship', description: 'Frontier EU GDPR-compliant model' },
    { id: 'mistral-small-4', label: 'Mistral · Small 4', tier: 'fast', description: 'Apache 2.0 fast edge model' },
    { id: 'ministral-3', label: 'Mistral · Ministral 3', tier: 'fast', description: 'Ultra-lightweight edge inference' },
    // Meta Llama 4 & Alibaba Qwen 3 & Moonshot Kimi
    { id: 'meta-llama/llama-4-maverick-17b-128e-instruct', label: 'Meta · Llama 4 Maverick (Groq)', tier: 'recommended', description: '400-1000+ tok/s on Groq' },
    { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Meta · Llama 4 Scout (Groq)', tier: 'fast', description: 'Long-context fast Llama 4' },
    { id: 'llama-3.3-70b-versatile', label: 'Meta · Llama 3.3 70B (Groq)', tier: 'fast', description: 'Reliable versatile open weights' },
    { id: 'qwen/qwen3-32b', label: 'Alibaba · Qwen 3 32B', tier: 'fast', description: 'Multilingual & coding specialist' },
    { id: 'kimi-k3', label: 'Moonshot · Kimi K3', tier: 'reasoning', description: 'Long-context agentic reasoning' },
    { id: 'kimi-k2', label: 'Moonshot · Kimi K2', tier: 'fast', description: 'Fast Kimi K2 open-weights' },
    // Cohere & Perplexity & OpenRouter
    { id: 'command-a', label: 'Cohere · Command A', tier: 'flagship', description: 'Enterprise multilingual RAG & tools' },
    { id: 'command-r-plus', label: 'Cohere · Command R+', tier: 'legacy', description: 'Enterprise RAG' },
    { id: 'sonar-pro', label: 'Perplexity · Sonar Pro', tier: 'reasoning', description: 'Live web-grounded research' },
    { id: 'openrouter/auto', label: 'OpenRouter · Auto Best Router', tier: 'recommended', description: 'Auto-routes across Gemini 4, GPT-6, Claude 5.5, Ergo & Grok' },
    { id: 'google/gemini-4-hydrogen', label: 'OpenRouter · Gemini 4 Hydrogen', tier: 'fast', description: 'Via OpenRouter' },
    { id: 'openai/gpt-6.2-sol', label: 'OpenRouter · GPT-6.2 Sol', tier: 'flagship', description: 'Via OpenRouter' },
    { id: 'anthropic/claude-sonnet-5-5', label: 'OpenRouter · Claude Sonnet 5.5', tier: 'flagship', description: 'Via OpenRouter' },
    { id: 'amazon/ergo-1.0', label: 'OpenRouter · Amazon Ergo 1.0', tier: 'fast', description: 'Via OpenRouter' },
    { id: 'accounts/fireworks/models/ergo-1-0', label: 'Fireworks · Amazon Ergo 1.0', tier: 'fast', description: 'Via Fireworks AI' },
    { id: 'llama4', label: 'Ollama · Llama 4 (Local)', tier: 'fast', description: 'Zero API fee local GPU inference' },
  ],
}

/**
 * Retired/deprecated model IDs mapped to their recommended active replacement.
 */
export const DEPRECATED_MODEL_REPLACEMENTS: Record<string, string> = {
  'gpt-3.5-turbo': 'gpt-5.4-mini',
  'gpt-4-turbo-preview': 'gpt-6.2-sol',
  'gpt-4-0613': 'gpt-6.2-sol',
  'gpt-4-32k': 'gpt-6.2-sol',
  'gpt-5': 'gpt-6.2-sol',
  'gpt-5-mini': 'gpt-6-luna',
  'o3': 'gpt-6.2-astra',
  'gemini-1.0-pro': 'gemini-4-hydrogen',
  'gemini-1.5-pro': 'gemini-4-carbon',
  'gemini-1.5-pro-latest': 'gemini-4-carbon',
  'gemini-1.5-flash': 'gemini-3.8-flash',
  'gemini-1.5-flash-latest': 'gemini-3.8-flash',
  'gemini-1.5-flash-8b': 'gemini-3.5-flash-lite',
  'claude-3-opus-20240229': 'claude-opus-5-5',
  'claude-3-sonnet-20240229': 'claude-sonnet-5-5',
  'claude-3-haiku-20240307': 'claude-haiku-5-5',
  'claude-3-5-sonnet-20240620': 'claude-sonnet-5-5',
  'claude-3-5-sonnet-20241022': 'claude-sonnet-5-5',
  'claude-sonnet-4': 'claude-sonnet-5-5',
  'claude-sonnet-4-20250514': 'claude-sonnet-5-5',
  'claude-opus-4': 'claude-opus-5-5',
}

export function getDeprecatedReplacement(model: string): string | null {
  const key = model.trim().toLowerCase()
  return DEPRECATED_MODEL_REPLACEMENTS[key] ?? null
}
