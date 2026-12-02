import { AiError, type AiUsage, type ChatMessage } from '../types'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import { getT } from '@/lib/i18n/translate'

const t = getT('LibErrors')

// ============================================================
// Bits shared by the OpenAI + Anthropic adapters.
// ============================================================

export interface ProviderArgs {
  apiKey: string
  model: string
  systemPrompt: string
  messages: ChatMessage[]
  timeoutMs: number
  /** Custom OpenAI-compatible base URL; omitted for native providers. */
  baseUrl?: string | null
}

/**
 * Coerce a provider's usage block into our normalized `AiUsage`, tolerant
 * of missing/partial fields (providers differ and older API versions may
 * omit counts). Returns null when there's nothing usable, so logging can
 * distinguish "no usage reported" from "zero tokens". `total` falls back
 * to prompt + completion when the provider doesn't send it (Anthropic).
 */
export function normalizeUsage(raw: {
  prompt?: unknown
  completion?: unknown
  total?: unknown
}): AiUsage | null {
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0
  const promptTokens = num(raw.prompt)
  const completionTokens = num(raw.completion)
  const total = num(raw.total)
  const totalTokens = total > 0 ? total : promptTokens + completionTokens
  if (promptTokens === 0 && completionTokens === 0 && totalTokens === 0) {
    return null
  }
  return { promptTokens, completionTokens, totalTokens }
}

/** Map a fetch rejection (timeout / DNS / offline) to a typed AiError. */
export function toNetworkError(err: unknown): AiError {
  if (err instanceof DOMException && err.name === 'TimeoutError') {
    return new AiError(t('ai.timeout'), {
      code: 'timeout',
      status: 504,
    })
  }
  const msg = err instanceof Error ? err.message : String(err)
  return new AiError(t('ai.unreachable', { message: msg }), {
    code: 'network_error',
    status: 502,
  })
}

/** Build a typed AiError from a non-2xx provider response, pulling the
 *  provider's own error message out of the JSON body when present. */
export async function providerHttpError(
  provider: string,
  res: Response,
): Promise<AiError> {
  let detail = ''
  try {
    const body = (await res.json()) as { error?: { message?: string } | string }
    detail =
      typeof body?.error === 'string'
        ? body.error
        : (body?.error?.message ?? '')
  } catch {
    // Non-JSON error body — fall back to the status line.
  }

  const { status } = res
  const code =
    status === 401 || status === 403
      ? 'invalid_key'
      : status === 429
        ? 'rate_limited'
        : 'provider_error'
  const base =
    code === 'invalid_key'
      ? t('ai.invalidKey', { provider })
      : code === 'rate_limited'
        ? t('ai.rateLimited', { provider })
        : t('ai.apiError', { provider, status: String(status) })

  return new AiError(detail ? `${base}: ${detail}` : base, {
    code,
    // Surface an auth failure as 401 so the settings "Test key" button
    // can show "invalid key"; everything else is an upstream 502.
    status: code === 'invalid_key' ? 401 : 502,
  })
}

/**
 * Collapse consecutive same-role turns into one (joined with blank
 * lines). Anthropic requires strictly alternating roles; merging is
 * also harmless for OpenAI and keeps the transcript compact.
 */
export function mergeConsecutive(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = []
  for (const m of messages) {
    const mediaList = m.mediaUrls
      ? [...m.mediaUrls]
      : m.mediaUrl
        ? [{ url: m.mediaUrl, mimeType: m.mediaType }]
        : []
    const last = out[out.length - 1]
    if (last && last.role === m.role) {
      last.content = `${last.content}\n\n${m.content}`
      if (mediaList.length > 0) {
        last.mediaUrls = [...(last.mediaUrls ?? []), ...mediaList]
      }
    } else {
      out.push({
        role: m.role,
        content: m.content,
        ...(mediaList.length > 0 ? { mediaUrls: mediaList } : {}),
      })
    }
  }
  return out
}

const MAX_VISION_IMAGE_BYTES = 4 * 1024 * 1024

export async function fetchImageAsBase64(
  mediaUrl: string,
  fallbackMime?: string | null,
): Promise<{ dataBase64: string; mimeType: string } | null> {
  try {
    if (!(await isDeliverableUrl(mediaUrl))) return null
    const res = await fetch(mediaUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const contentLength = Number(res.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > MAX_VISION_IMAGE_BYTES) {
      return null
    }
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.byteLength === 0 || buf.byteLength > MAX_VISION_IMAGE_BYTES) {
      return null
    }
    const headerMime = res.headers.get('content-type')?.split(';')[0]?.trim()
    const mimeType =
      headerMime && headerMime.startsWith('image/')
        ? headerMime
        : fallbackMime && fallbackMime.startsWith('image/')
          ? fallbackMime
          : 'image/jpeg'
    return { dataBase64: buf.toString('base64'), mimeType }
  } catch {
    return null
  }
}

export async function toOpenAiMessages(
  messages: ChatMessage[],
): Promise<Array<{ role: 'user' | 'assistant'; content: unknown }>> {
  const merged = mergeConsecutive(messages)
  return Promise.all(
    merged.map(async (m) => {
      if (!m.mediaUrls || m.mediaUrls.length === 0) {
        return { role: m.role, content: m.content }
      }
      const parts: Array<Record<string, unknown>> = [
        { type: 'text', text: m.content },
      ]
      for (const att of m.mediaUrls.slice(0, 4)) {
        const fetched = await fetchImageAsBase64(att.url, att.mimeType)
        if (fetched) {
          parts.push({
            type: 'image_url',
            image_url: {
              url: `data:${fetched.mimeType};base64,${fetched.dataBase64}`,
            },
          })
        }
      }
      return {
        role: m.role,
        content: parts.length > 1 ? parts : m.content,
      }
    }),
  )
}
