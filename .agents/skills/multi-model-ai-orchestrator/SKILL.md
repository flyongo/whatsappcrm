---
name: multi-model-ai-orchestrator
description: >-
  Multi-provider AI orchestration covering Amazon Bedrock (Ergo/Nova), Gemini,
  OpenAI, Anthropic, xAI Grok, DeepSeek, Mistral, Cohere, Moonshot Kimi,
  OpenRouter, Groq, Fireworks, Perplexity, and Ollama with parallel best-answer
  ensemble routing and live model discovery.
---

# Multi-Model AI Orchestrator Runbook

## Architecture Rules
1. **Single Key Powers Everything**:
   - Internal CRM AI features (Templates, Ads, Analytics Q&A, Inbox Translate/Summary/Draft, Campaign Agent, Playground, Intents) must read credentials via `loadInternalAiConfig` / `loadActiveAiPool` (`requireActive: false`) so attaching a key works immediately without requiring customer auto-reply to be enabled.
2. **Provider-Scoped Catalog & Live Discovery**:
   - Keep provider selection unified (each preset owns its `provider`, `baseUrl`, `defaultModel`, `keyPlaceholder`, and scoped `models` list).
   - Provide live `/models` discovery (`POST /api/ai/models`) and flag retired/deprecated models with 1-click upgrades.
3. **Multi-Model Active Pool & Best-Answer Ensemble**:
   - When 1 model is active: execute directly for minimal latency.
   - When 2+ models are active: race up to 3 active models in parallel, fail over automatically on provider errors, and select the highest-quality answer using an AI judge + heuristic guardrails.
