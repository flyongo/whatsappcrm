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
  keyPlaceholder: string
  badge: string
  models: AiModelOption[]
}

/**
 * Master quick-setup directory covering every major AI provider with
 * provider-scoped model lists, exact Base URLs, and key format hints.
 */
export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    provider: 'gemini',
    connectorProvider: 'gemini',
    defaultModel: 'gemini-2.5-flash',
    baseUrl: '',
    keyPlaceholder: 'AIza...',
    badge: 'Free Tier + 1M Context',
    models: [
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', tier: 'recommended', description: 'Everyday agents, free-tier eligible' },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', tier: 'flagship', description: 'Deepest frontier reasoning & coding' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon', tier: 'fast', description: 'Fast coding, travel & data analysis' },
      { id: 'gemini-4-argon', label: 'Gemini 4 Argon', tier: 'flagship', description: '1M+ token frontier reasoning' },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', tier: 'fast', description: 'High-speed production multimodal' },
      { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', tier: 'fast', description: 'Balanced speed & quality' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', tier: 'fast', description: 'Ultra-fast, lowest cost' },
      { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', tier: 'fast', description: 'Lightweight high-volume routing' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', tier: 'recommended', description: 'Stable multimodal workhorse' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', tier: 'reasoning', description: 'Complex reasoning & itineraries' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', tier: 'fast', description: 'Low-cost classification' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI GPT',
    provider: 'openai',
    connectorProvider: 'openai',
    defaultModel: 'gpt-5.4-mini',
    baseUrl: '',
    keyPlaceholder: 'sk-...',
    badge: 'Flagship Agents',
    models: [
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', tier: 'recommended', description: 'Everyday coding, sales & autonomous agents' },
      { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', tier: 'flagship', description: 'Hardest multi-step reasoning & planning' },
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
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    provider: 'anthropic',
    connectorProvider: 'anthropic',
    defaultModel: 'claude-haiku-4-5-20251001',
    baseUrl: '',
    keyPlaceholder: 'sk-ant-...',
    badge: 'Coding & Safety',
    models: [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', tier: 'recommended', description: 'Balanced speed & intelligence' },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', tier: 'flagship', description: 'Primary agentic coding & complex QA model' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', tier: 'fast', description: 'Ultra-fast subagents & routing' },
      { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', tier: 'reasoning', description: 'Ultra-frontier creative & strategic reasoning' },
      { id: 'claude-fable-5-1', label: 'Claude Fable 5.1', tier: 'legacy', description: 'Previous Fable 5.1 tier' },
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5', tier: 'legacy', description: 'Active legacy Sonnet 5' },
      { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', tier: 'flagship', description: 'Balanced Sonnet 4.6' },
      { id: 'claude-opus-4-6', label: 'Claude Opus 4.6', tier: 'reasoning', description: 'Deep Opus 4.6 reasoning' },
      { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5', tier: 'fast', description: 'Near-instant Haiku 4.5' },
    ],
  },
  {
    id: 'amazon_bedrock',
    label: 'Amazon Bedrock (Ergo / Nova)',
    provider: 'openai_compatible',
    connectorProvider: 'amazon_bedrock',
    defaultModel: 'amazon.ergo-1.0',
    baseUrl: 'https://bedrock-mantle.us-east-1.api.aws/v1',
    keyPlaceholder: 'ABSK...',
    badge: '1.1T MoE · 400+ tok/s',
    models: [
      { id: 'amazon.ergo-1.0', label: 'Amazon Ergo 1.0', tier: 'recommended', description: '1.1T MoE · 400+ tok/s · $1/$3 per 1M tokens' },
      { id: 'amazon.nova-2-lite-v1:0', label: 'Amazon Nova 2 Lite', tier: 'reasoning', description: '1M context + Web Grounding + MCP' },
      { id: 'amazon.nova-2.5-sonic-v1:0', label: 'Amazon Nova 2.5 Sonic', tier: 'fast', description: 'Low-latency speech & agentic voice' },
      { id: 'amazon.nova-2-sonic-v1:0', label: 'Amazon Nova 2 Sonic', tier: 'fast', description: 'Speech-to-speech voice model' },
      { id: 'amazon.nova-pro-v1:0', label: 'Amazon Nova Pro', tier: 'flagship', description: 'Multimodal text/image/video' },
      { id: 'amazon.nova-lite-v1:0', label: 'Amazon Nova Lite', tier: 'fast', description: 'Low-cost multimodal' },
      { id: 'amazon.nova-micro-v1:0', label: 'Amazon Nova Micro', tier: 'fast', description: 'Ultra-low-cost text classification' },
    ],
  },
  {
    id: 'xai_grok',
    label: 'xAI Grok',
    provider: 'openai_compatible',
    connectorProvider: 'xai_grok',
    defaultModel: 'grok-4.7',
    baseUrl: 'https://api.x.ai/v1',
    keyPlaceholder: 'xai-...',
    badge: 'Live Web/X Search',
    models: [
      { id: 'grok-4.7', label: 'Grok 4.7', tier: 'recommended', description: '1M context + real-time web/X grounding' },
      { id: 'grok-4.6', label: 'Grok 4.6', tier: 'flagship', description: 'High-accuracy research & chat' },
      { id: 'grok-4.5', label: 'Grok 4.5', tier: 'flagship', description: 'General reasoning & coding' },
      { id: 'grok-4.20-reasoning', label: 'Grok 4.20 Reasoning', tier: 'reasoning', description: 'Deep analytical reasoning' },
      { id: 'grok-4.20-non-reasoning', label: 'Grok 4.20 Fast', tier: 'fast', description: 'Low-latency Grok 4.20' },
      { id: 'grok-3', label: 'Grok 3', tier: 'legacy', description: 'Stable Grok 3 model' },
      { id: 'grok-3-mini', label: 'Grok 3 Mini', tier: 'fast', description: 'Fast economical Grok' },
    ],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    provider: 'openai_compatible',
    connectorProvider: 'deepseek',
    defaultModel: 'deepseek-v4-pro',
    baseUrl: 'https://api.deepseek.com/v1',
    keyPlaceholder: 'sk-...',
    badge: 'Ultra-Low Cost',
    models: [
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', tier: 'recommended', description: '1M context · Thinking & Non-Thinking modes' },
      { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', tier: 'fast', description: 'Extreme cost-efficiency & speed' },
      { id: 'deepseek-chat', label: 'DeepSeek V3 Chat', tier: 'fast', description: 'Economical general chat' },
      { id: 'deepseek-reasoner', label: 'DeepSeek R1 Reasoner', tier: 'reasoning', description: 'Step-by-step math & logic' },
    ],
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    provider: 'openai_compatible',
    connectorProvider: 'mistral',
    defaultModel: 'mistral-large-4',
    baseUrl: 'https://api.mistral.ai/v1',
    keyPlaceholder: 'mistral_...',
    badge: 'EU / OCR 4.1',
    models: [
      { id: 'mistral-large-4', label: 'Mistral Large 4', tier: 'recommended', description: 'Frontier EU GDPR-compliant model' },
      { id: 'mistral-small-4', label: 'Mistral Small 4', tier: 'fast', description: 'Apache 2.0 fast edge model' },
      { id: 'ministral-3', label: 'Ministral 3', tier: 'fast', description: 'Ultra-lightweight edge inference' },
      { id: 'mistral-large-latest', label: 'Mistral Large Latest', tier: 'legacy', description: 'Rolling latest Mistral Large alias' },
    ],
  },
  {
    id: 'cohere',
    label: 'Cohere Command',
    provider: 'openai_compatible',
    connectorProvider: 'cohere',
    defaultModel: 'command-a',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    keyPlaceholder: 'cohere_...',
    badge: 'Enterprise RAG',
    models: [
      { id: 'command-a', label: 'Cohere Command A', tier: 'recommended', description: 'Enterprise multilingual RAG & tool use' },
      { id: 'command-r-plus', label: 'Cohere Command R+', tier: 'flagship', description: 'Long-context enterprise RAG' },
      { id: 'command-a-03-2025', label: 'Cohere Command A (03-2025)', tier: 'legacy', description: 'Pinned Command A snapshot' },
    ],
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi',
    provider: 'openai_compatible',
    connectorProvider: 'moonshot',
    defaultModel: 'kimi-k3',
    baseUrl: 'https://api.moonshot.ai/v1',
    keyPlaceholder: 'sk-...',
    badge: 'Long Context',
    models: [
      { id: 'kimi-k3', label: 'Kimi K3', tier: 'recommended', description: 'Long-context agentic reasoning & math' },
      { id: 'kimi-k2', label: 'Kimi K2', tier: 'fast', description: 'Fast Kimi K2 open-weights' },
    ],
  },
  {
    id: 'coarena',
    label: 'Coarena AI',
    provider: 'openai_compatible',
    connectorProvider: 'coarena',
    defaultModel: 'ergo-1-0',
    baseUrl: 'https://coarena.ai/api/v1',
    keyPlaceholder: 'sk-... (from coarena.ai/account/api)',
    badge: 'Free Models + Multi-Model API',
    models: [
      { id: 'ergo-1-0', label: 'Amazon Ergo 1.0', tier: 'recommended', description: '1M context · Fast coding & agentic workflows' },
      { id: 'gpt-6-2-sol', label: 'GPT-6.2 Sol', tier: 'flagship', description: 'OpenAI GPT-6.2 Sol via Coarena' },
      { id: 'gpt-6-2-astra', label: 'GPT-6.2 Astra', tier: 'flagship', description: 'OpenAI GPT-6.2 Astra via Coarena' },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', tier: 'fast', description: 'Economical GPT-6 Luna via Coarena' },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', tier: 'flagship', description: 'Google Gemini 4 Carbon via Coarena' },
      { id: 'gemini-4-argon', label: 'Gemini 4 Argon', tier: 'flagship', description: 'Google Gemini 4 Argon via Coarena' },
      { id: 'gemini-3-8-flash', label: 'Gemini 3.8 Flash', tier: 'fast', description: 'Google Gemini 3.8 Flash via Coarena' },
      { id: 'deepseek-v4-1-flash-1017', label: 'DeepSeek V4.1 Flash', tier: 'fast', description: '1M context · Ultra-economical DeepSeek' },
      { id: 'grok-4-7', label: 'xAI Grok 4.7', tier: 'reasoning', description: 'xAI Grok 4.7 via Coarena' },
      { id: 'kimi-k3-1-pro', label: 'Moonshot Kimi K3.1 Pro', tier: 'reasoning', description: 'Long-context Kimi K3.1 Pro' },
      { id: 'kimi-k3', label: 'Moonshot Kimi K3', tier: 'fast', description: 'Kimi K3 via Coarena' },
      { id: 'mistral-large-3', label: 'Mistral Large 3', tier: 'flagship', description: 'Mistral Large 3 via Coarena' },
      { id: 'nova-2-lite', label: 'Amazon Nova 2 Lite', tier: 'fast', description: 'Amazon Nova 2 Lite via Coarena' },
      { id: 'nova-pro', label: 'Amazon Nova Pro', tier: 'fast', description: 'Amazon Nova Pro via Coarena' },
    ],
  },
  {
    id: 'freemodel',
    label: 'FreeModel AI (freemodel.in)',
    provider: 'openai_compatible',
    connectorProvider: 'freemodel',
    defaultModel: 'claude-opus-5-5',
    baseUrl: 'https://freemodel.in/v1',
    keyPlaceholder: 'fm_... (from freemodel.in)',
    badge: 'Unified Gateway',
    models: [
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (Best Flagship)', tier: 'recommended', description: '1M context · Next-Gen Ultra Reasoning & Coding Flagship' },
      { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', tier: 'flagship', description: 'Latest Astra flagship for hard reasoning' },
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5', tier: 'flagship', description: '1M context · Balanced Anthropic Sonnet 5 via FreeModel' },
      { id: 'gpt-6-astra', label: 'GPT-6 Astra', tier: 'flagship', description: 'Frontier autonomous agent & vision flagship' },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna', tier: 'fast', description: '1M context · Ultra-fast GPT-6 Luna via FreeModel' },
      { id: 'claude-haiku-5.5', label: 'Claude Haiku 5.5', tier: 'fast', description: '1M context · Instant Anthropic Haiku 5.5 via FreeModel' },
      { id: 'deepseek-v4.1-flash-1017', label: 'DeepSeek V4.1 Flash', tier: 'fast', description: '1M context · Quick, low-cost DeepSeek V4.1' },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', tier: 'reasoning', description: 'Strong coding & reasoning DeepSeek V4 Pro' },
      { id: 'qwen3.8-max', label: 'Qwen 3.8 Max', tier: 'flagship', description: '1M context · Alibaba Qwen 3.8 Max (2.4T)' },
      { id: 'qwen3.8-flash', label: 'Qwen 3.8 Flash', tier: 'fast', description: 'Fast, low-cost Qwen 3.8 Flash' },
      { id: 'glm-5.3', label: 'Zhipu GLM-5.3', tier: 'flagship', description: '1M context · Zhipu GLM-5.3 reasoning & vision' },
      { id: 'glm-5.3-flash', label: 'Zhipu GLM-5.3 Flash', tier: 'fast', description: '1M context · Ultra-fast GLM-5.3 Flash' },
      { id: 'grok-4.5', label: 'xAI Grok 4.5', tier: 'reasoning', description: '500K context · xAI Grok 4.5 via FreeModel' },
      { id: 'kimi-k3', label: 'Moonshot Kimi K3', tier: 'reasoning', description: '1M context · Kimi K3 via FreeModel' },
      { id: 'minimax-m3.1-flash', label: 'MiniMax M3.1 Flash', tier: 'fast', description: 'Fast, low-cost MiniMax M3.1 Flash' },
      { id: 'mimo-v2.6-flash', label: 'Xiaomi MiMo V2.6 Flash', tier: 'fast', description: '1M context · Multimodal vision reasoning' },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (All Models)',
    provider: 'openai_compatible',
    connectorProvider: 'openrouter',
    defaultModel: 'openrouter/auto',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyPlaceholder: 'sk-or-v1-...',
    badge: 'Unified Gateway',
    models: [
      { id: 'openrouter/auto', label: 'OpenRouter Auto Best', tier: 'recommended', description: 'Auto-routes across frontier models' },
      { id: 'google/gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', tier: 'fast', description: 'Google Gemini 4 via OpenRouter' },
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', tier: 'fast', description: 'Google Gemini 2.5 via OpenRouter' },
      { id: 'openai/gpt-6.2-sol', label: 'GPT-6.2 Sol', tier: 'flagship', description: 'OpenAI GPT-6.2 via OpenRouter' },
      { id: 'anthropic/claude-sonnet-5-5', label: 'Claude Sonnet 5.5', tier: 'flagship', description: 'Anthropic Claude 5.5 via OpenRouter' },
      { id: 'amazon/ergo-1.0', label: 'Amazon Ergo 1.0', tier: 'fast', description: 'Amazon Ergo via OpenRouter' },
      { id: 'x-ai/grok-4.7', label: 'xAI Grok 4.7', tier: 'flagship', description: 'xAI Grok 4.7 via OpenRouter' },
      { id: 'deepseek/deepseek-v4-pro', label: 'DeepSeek V4 Pro', tier: 'fast', description: 'DeepSeek V4 via OpenRouter' },
      { id: 'mistralai/mistral-large-4', label: 'Mistral Large 4', tier: 'flagship', description: 'Mistral 4 via OpenRouter' },
      { id: 'meta-llama/llama-4-maverick', label: 'Meta Llama 4 Maverick', tier: 'fast', description: 'Llama 4 via OpenRouter' },
      { id: 'qwen/qwen-3-235b-a22b', label: 'Alibaba Qwen 3 235B', tier: 'reasoning', description: 'Qwen 3 via OpenRouter' },
    ],
  },
  {
    id: 'groq',
    label: 'Groq (Llama 4 / Qwen 3)',
    provider: 'openai_compatible',
    connectorProvider: 'groq',
    defaultModel: 'meta-llama/llama-4-maverick-17b-128e-instruct',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyPlaceholder: 'gsk_...',
    badge: '1000+ tok/s',
    models: [
      { id: 'meta-llama/llama-4-maverick-17b-128e-instruct', label: 'Llama 4 Maverick 17B', tier: 'recommended', description: '400-1000+ tok/s on Groq LPU' },
      { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B', tier: 'fast', description: 'Long-context fast Llama 4' },
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile', tier: 'fast', description: 'Reliable versatile open weights' },
      { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B', tier: 'fast', description: 'Multilingual & coding specialist' },
      { id: 'moonshotai/kimi-k2-instruct', label: 'Kimi K2 Instruct', tier: 'reasoning', description: 'Agentic reasoning on Groq' },
    ],
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    provider: 'openai_compatible',
    connectorProvider: 'fireworks',
    defaultModel: 'accounts/fireworks/models/ergo-1-0',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    keyPlaceholder: 'fw_...',
    badge: 'Fast Open-Weights',
    models: [
      { id: 'accounts/fireworks/models/ergo-1-0', label: 'Amazon Ergo 1.0', tier: 'recommended', description: 'Fast open-weights inference' },
      { id: 'accounts/fireworks/models/llama4-maverick-instruct-basic', label: 'Llama 4 Maverick', tier: 'fast', description: 'Fast Llama 4 on Fireworks' },
      { id: 'accounts/fireworks/models/deepseek-v4', label: 'DeepSeek V4', tier: 'flagship', description: 'DeepSeek V4 on Fireworks' },
      { id: 'accounts/fireworks/models/qwen3-235b-a22b', label: 'Qwen 3 235B', tier: 'reasoning', description: 'Qwen 3 MoE on Fireworks' },
    ],
  },
  {
    id: 'perplexity',
    label: 'Perplexity Sonar',
    provider: 'openai_compatible',
    connectorProvider: 'perplexity',
    defaultModel: 'sonar-pro',
    baseUrl: 'https://api.perplexity.ai',
    keyPlaceholder: 'pplx-...',
    badge: 'Live Web Grounded',
    models: [
      { id: 'sonar-pro', label: 'Sonar Pro', tier: 'recommended', description: 'Live web-grounded research & citations' },
      { id: 'sonar', label: 'Sonar', tier: 'fast', description: 'Fast web-grounded Q&A' },
      { id: 'sonar-reasoning-pro', label: 'Sonar Reasoning Pro', tier: 'reasoning', description: 'Deep multi-step web research' },
    ],
  },
  {
    id: 'together',
    label: 'Together AI',
    provider: 'openai_compatible',
    connectorProvider: 'together',
    defaultModel: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8',
    baseUrl: 'https://api.together.xyz/v1',
    keyPlaceholder: 'tgp_v1_...',
    badge: 'Open-Source Cloud',
    models: [
      { id: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8', label: 'Llama 4 Maverick FP8', tier: 'recommended', description: 'Managed Llama 4 inference' },
      { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', label: 'Llama 3.3 70B Turbo', tier: 'fast', description: 'Fast Llama 3.3 Turbo' },
      { id: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3', tier: 'flagship', description: 'Managed DeepSeek V3' },
      { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', label: 'Qwen 2.5 72B Turbo', tier: 'fast', description: 'Fast Qwen 2.5' },
    ],
  },
  {
    id: 'huggingface',
    label: 'HuggingFace Router',
    provider: 'openai_compatible',
    connectorProvider: 'huggingface',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct',
    baseUrl: 'https://router.huggingface.co/v1',
    keyPlaceholder: 'hf_...',
    badge: 'HF Inference',
    models: [
      { id: 'meta-llama/Llama-3.3-70B-Instruct', label: 'Llama 3.3 70B Instruct', tier: 'recommended', description: 'Via HuggingFace Router' },
      { id: 'Qwen/Qwen2.5-72B-Instruct', label: 'Qwen 2.5 72B Instruct', tier: 'fast', description: 'Via HuggingFace Router' },
    ],
  },
  {
    id: 'alibaba_qwen',
    label: 'Alibaba Qwen (DashScope)',
    provider: 'openai_compatible',
    connectorProvider: 'alibaba_qwen',
    defaultModel: 'qwen3-max',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keyPlaceholder: 'sk-...',
    badge: 'Multilingual & Coding',
    models: [
      { id: 'qwen3-max', label: 'Qwen 3 Max', tier: 'flagship', description: 'Flagship Alibaba Qwen 3 model' },
      { id: 'qwen-plus', label: 'Qwen Plus', tier: 'recommended', description: 'Balanced multilingual & reasoning' },
      { id: 'qwen3-coder-plus', label: 'Qwen 3 Coder Plus', tier: 'fast', description: 'High-speed coding & agents' },
      { id: 'qwen-vl-max', label: 'Qwen VL Max', tier: 'flagship', description: 'Vision-language multimodal model' },
    ],
  },
  {
    id: 'ollama',
    label: 'Ollama / Local GPU / vLLM',
    provider: 'openai_compatible',
    connectorProvider: 'ollama',
    defaultModel: 'llama4',
    baseUrl: 'http://localhost:11434/v1',
    keyPlaceholder: 'ollama (not required for local)',
    badge: 'Zero API Fees',
    models: [
      { id: 'llama4', label: 'Llama 4 (Ollama)', tier: 'recommended', description: 'Local GPU inference' },
      { id: 'qwen3', label: 'Qwen 3 (Ollama)', tier: 'fast', description: 'Local multilingual Qwen 3' },
      { id: 'gemma4', label: 'Gemma 4 (Ollama)', tier: 'fast', description: 'Local Google Gemma 4' },
      { id: 'deepseek-r1', label: 'DeepSeek R1 (Ollama)', tier: 'reasoning', description: 'Local reasoning model' },
    ],
  },
  {
    id: 'meta_muse',
    label: 'Meta AI — Muse (Spark / Wonder)',
    provider: 'openai_compatible',
    connectorProvider: 'meta_muse',
    defaultModel: 'muse-spark-1.3',
    baseUrl: 'https://api.meta.ai/v1',
    keyPlaceholder: 'meta_...',
    badge: 'Meta AI Frontier',
    models: [
      { id: 'muse-spark-1.3', label: 'Muse Spark 1.3', tier: 'recommended', description: 'Meta flagship reasoning, visual & multimodal model' },
      { id: 'muse-wonder-1.0', label: 'Muse Wonder 1.0', tier: 'flagship', description: 'Deep research & high-accuracy agentic reasoning' },
      { id: 'muse-spark-1.3-contributor', label: 'Muse Spark 1.3 Contributor', tier: 'fast', description: 'Community/contributor tier endpoint' },
      { id: 'muse-spark-1.2', label: 'Muse Spark 1.2', tier: 'fast', description: 'Fast Muse Spark generation' },
      { id: 'muse-spark-1.1', label: 'Muse Spark 1.1', tier: 'legacy', description: 'Earlier Muse Spark snapshot' },
    ],
  },
  {
    id: 'cerebras',
    label: 'Cerebras Inference',
    provider: 'openai_compatible',
    connectorProvider: 'cerebras',
    defaultModel: 'llama-4-scout-17b-16e-instruct',
    baseUrl: 'https://api.cerebras.ai/v1',
    keyPlaceholder: 'csk-...',
    badge: '2000+ tok/s',
    models: [
      { id: 'llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B', tier: 'recommended', description: 'Ultra-fast wafer-scale Llama 4' },
      { id: 'llama3.3-70b', label: 'Llama 3.3 70B', tier: 'flagship', description: 'High-accuracy 70B on Cerebras' },
      { id: 'qwen-3-32b', label: 'Qwen 3 32B', tier: 'fast', description: 'Fast multilingual Qwen 3' },
    ],
  },
  {
    id: 'zhipu_glm',
    label: 'Zhipu AI (GLM-5 / Z.ai)',
    provider: 'openai_compatible',
    connectorProvider: 'zhipu_glm',
    defaultModel: 'glm-5.4',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    keyPlaceholder: 'zai_...',
    badge: 'GLM-5 Frontier',
    models: [
      { id: 'glm-5.4', label: 'GLM-5.4', tier: 'recommended', description: 'Latest Z.ai GLM-5.4 flagship model' },
      { id: 'glm-5.3-flash', label: 'GLM-5.3 Flash', tier: 'fast', description: 'Low-latency GLM-5.3 Flash' },
      { id: 'glm-5', label: 'GLM-5', tier: 'flagship', description: 'Agentic reasoning & multilingual GLM-5' },
      { id: 'glm-4.7-flash', label: 'GLM-4.7 Flash', tier: 'fast', description: 'Economical GLM-4.7 Flash' },
    ],
  },
  {
    id: 'minimax',
    label: 'MiniMax (M4 / M3.1)',
    provider: 'openai_compatible',
    connectorProvider: 'minimax',
    defaultModel: 'MiniMax-M4',
    baseUrl: 'https://api.minimax.io/v1',
    keyPlaceholder: 'eyJ...',
    badge: 'Multimodal & Voice',
    models: [
      { id: 'MiniMax-M4', label: 'MiniMax M4', tier: 'recommended', description: 'Flagship MiniMax M4 conversational & coding model' },
      { id: 'MiniMax-M3.1-Flash', label: 'MiniMax M3.1 Flash', tier: 'fast', description: 'High-speed low-cost MiniMax' },
      { id: 'MiniMax-M3', label: 'MiniMax M3', tier: 'legacy', description: 'Stable MiniMax M3' },
    ],
  },
  {
    id: 'custom_openai',
    label: 'Custom OpenAI-Compatible URL',
    provider: 'openai_compatible',
    connectorProvider: 'custom_openai',
    defaultModel: 'gpt-4o-mini',
    baseUrl: '',
    keyPlaceholder: 'sk-...',
    badge: 'Azure / LiteLLM / Custom',
    models: [
      { id: 'gpt-4o-mini', label: 'Custom Model ID', tier: 'recommended', description: 'Enter any Base URL and Model ID' },
    ],
  },
]

export function getProviderPreset(presetId: string): AiProviderPreset | undefined {
  return AI_PROVIDER_PRESETS.find((p) => p.id === presetId)
}

/**
 * Resolve which UI preset matches a saved `(provider, baseUrl)` pair.
 */
export function detectPresetFromConfig(
  provider: AiProvider,
  baseUrl?: string | null,
): AiProviderPreset {
  if (provider !== 'openai_compatible') {
    return AI_PROVIDER_PRESETS.find((p) => p.provider === provider) ?? AI_PROVIDER_PRESETS[0]
  }
  const clean = (baseUrl ?? '').trim().toLowerCase().replace(/\/+$/, '')
  if (clean) {
    if (clean.includes('bedrock') || clean.includes('amazonaws.com')) {
      return getProviderPreset('amazon_bedrock')!
    }
    const matched = AI_PROVIDER_PRESETS.find(
      (p) => p.provider === 'openai_compatible' && p.baseUrl && clean.startsWith(p.baseUrl.toLowerCase()),
    )
    if (matched) return matched
  }
  return getProviderPreset('custom_openai')!
}

/**
 * Fallback flat catalog keyed by backend `AiProvider`.
 */
export const AI_MODEL_CATALOG: Record<AiProvider, AiModelOption[]> = {
  openai: getProviderPreset('openai')!.models,
  gemini: getProviderPreset('gemini')!.models,
  anthropic: getProviderPreset('anthropic')!.models,
  openai_compatible: AI_PROVIDER_PRESETS.filter((p) => p.provider === 'openai_compatible').flatMap(
    (p) => p.models,
  ),
}

export const DEPRECATED_MODEL_REPLACEMENTS: Record<string, string> = {
  'gpt-3.5-turbo': 'gpt-5.4-mini',
  'gpt-4-turbo-preview': 'gpt-6.2-sol',
  'gpt-4-0613': 'gpt-6.2-sol',
  'gpt-4-32k': 'gpt-6.2-sol',
  'gpt-5': 'gpt-6.2-sol',
  'gpt-5-mini': 'gpt-6-luna',
  o3: 'gpt-6.2-astra',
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
