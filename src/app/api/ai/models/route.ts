import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { normalizeOpenAiCompatibleBaseUrl } from '@/lib/ai/providers/openai-compatible'
import { AI_MODEL_CATALOG, type AiModelOption } from '@/lib/ai/models'
import type { AiProvider } from '@/lib/ai/types'

async function fetchLiveProviderModels(args: {
  provider: AiProvider
  apiKey: string
  baseUrl?: string | null
}): Promise<AiModelOption[] | null> {
  const { provider, apiKey, baseUrl } = args
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)

  try {
    if (provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      })
      if (!res.ok) return null
      const json = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null
      const raw = (json?.data ?? [])
        .map((m) => String(m.id || '').trim())
        .filter((id) => /^(gpt-|o[134]-|chatgpt-)/i.test(id) && !/(audio|realtime|transcribe|tts|image|embedding|moderation)/i.test(id))
      if (raw.length === 0) return null
      raw.sort((a, b) => b.localeCompare(a))
      return raw.slice(0, 25).map((id) => ({
        id,
        label: id,
        tier: id.includes('mini') || id.includes('nano') ? 'fast' : 'flagship',
        description: 'Live active model from OpenAI API',
      }))
    }

    if (provider === 'gemini') {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=50`,
        { signal: controller.signal },
      )
      if (!res.ok) return null
      const json = (await res.json().catch(() => null)) as {
        models?: Array<{
          name?: string
          displayName?: string
          supportedGenerationMethods?: string[]
        }>
      } | null
      const list = (json?.models ?? [])
        .filter(
          (m) =>
            m.supportedGenerationMethods?.includes('generateContent') &&
            typeof m.name === 'string' &&
            /gemini-/i.test(m.name) &&
            !/gemini-1\./i.test(m.name),
        )
        .map((m) => {
          const id = String(m.name).replace(/^models\//, '')
          return {
            id,
            label: m.displayName || id,
            tier: (id.includes('lite') || id.includes('flash') ? 'fast' : 'flagship') as AiModelOption['tier'],
            description: 'Live active model from Google Gemini API',
          }
        })
      return list.length > 0 ? list.slice(0, 25) : null
    }

    if (provider === 'anthropic') {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: controller.signal,
      })
      if (!res.ok) return null
      const json = (await res.json().catch(() => null)) as {
        data?: Array<{ id?: string; display_name?: string }>
      } | null
      const list = (json?.data ?? [])
        .filter((m) => typeof m.id === 'string' && !/claude-3-(opus|sonnet|haiku)-2024/i.test(m.id))
        .map((m) => ({
          id: String(m.id),
          label: m.display_name || String(m.id),
          tier: (String(m.id).includes('haiku') ? 'fast' : String(m.id).includes('opus') ? 'reasoning' : 'flagship') as AiModelOption['tier'],
          description: 'Live active model from Anthropic API',
        }))
      return list.length > 0 ? list.slice(0, 20) : null
    }

    if (provider === 'openai_compatible' && baseUrl?.trim()) {
      const root = normalizeOpenAiCompatibleBaseUrl(baseUrl)
      if (!root) return null
      const res = await fetch(`${root}/models`, {
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
        signal: controller.signal,
      })
      if (!res.ok) return null
      const json = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null
      const raw = (json?.data ?? []).map((m) => String(m.id || '').trim()).filter(Boolean)
      if (raw.length === 0) return null
      return raw.slice(0, 30).map((id) => ({
        id,
        label: id,
        tier: 'fast',
        description: `Live active model from ${root}`,
      }))
    }

    return null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      provider?: AiProvider
      api_key?: string
      base_url?: string | null
    } | null

    const provider: AiProvider =
      body?.provider === 'anthropic' ||
      body?.provider === 'gemini' ||
      body?.provider === 'openai_compatible'
        ? body.provider
        : 'openai'

    let apiKey = typeof body?.api_key === 'string' ? body.api_key.trim() : ''
    let baseUrl = typeof body?.base_url === 'string' ? body.base_url.trim() : null

    if (!apiKey) {
      const { data: cfg } = await supabase
        .from('ai_configs')
        .select('provider, api_key, base_url')
        .eq('account_id', accountId)
        .maybeSingle()
      if (cfg?.api_key && cfg.provider === provider) {
        apiKey = decrypt(cfg.api_key)
        if (!baseUrl && cfg.base_url) baseUrl = cfg.base_url
      }
    }

    if (!apiKey) {
      const { data: poolRows } = await supabase
        .from('crm_connectors')
        .select('provider, config, secrets_encrypted')
        .eq('account_id', accountId)
        .eq('category', 'llm_fallback')
        .eq('is_active', true)
      for (const row of poolRows ?? []) {
        if (!row.secrets_encrypted) continue
        const mapped: AiProvider =
          row.provider === 'openai' || row.provider === 'anthropic' || row.provider === 'gemini'
            ? row.provider
            : 'openai_compatible'
        if (mapped !== provider) continue
        try {
          const parsed = JSON.parse(decrypt(row.secrets_encrypted as string)) as { api_key?: string }
          if (parsed.api_key) {
            apiKey = parsed.api_key
            const cfgObj = (row.config ?? {}) as { base_url?: string }
            if (!baseUrl && cfgObj.base_url) baseUrl = cfgObj.base_url
            break
          }
        } catch {
          // skip invalid secret
        }
      }
    }

    const isCoarena = Boolean(baseUrl && baseUrl.toLowerCase().includes('coarena.ai'))
    const liveModels =
      apiKey || isCoarena
        ? await fetchLiveProviderModels({ provider, apiKey, baseUrl })
        : null

    const catalog = AI_MODEL_CATALOG[provider] ?? []
    if (liveModels && liveModels.length > 0) {
      // Merge live models with curated descriptions when IDs match
      const catalogMap = new Map(catalog.map((c) => [c.id, c]))
      const merged = liveModels.map((m) => catalogMap.get(m.id) ?? m)
      return NextResponse.json({ models: merged, usedLive: true })
    }

    return NextResponse.json({ models: catalog, usedLive: false })
  } catch (err) {
    return toErrorResponse(err)
  }
}
