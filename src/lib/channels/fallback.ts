import type { InstagramQuickflowsConfig, WorkspaceFallbackChannels } from '@/types'

/**
 * Matches an Instagram comment, DM, or story reply against configured Quickflows
 * (Price Please, Giveaway, Lead Gen, Story Auto-Reply).
 */
export function matchInstagramQuickflow(
  cfg: InstagramQuickflowsConfig,
  text: string,
  kind: 'dm' | 'comment' | 'story_reply' = 'dm',
): { matchedType: 'story_reply' | 'price_please' | 'giveaway' | 'leadgen'; replyText: string } | null {
  if (!cfg.enabled) return null
  if (kind === 'story_reply' && cfg.story_reply_enabled) {
    return { matchedType: 'story_reply', replyText: cfg.story_reply_text }
  }
  const clean = text.trim().toLowerCase()
  if (!clean) return null

  const checks: Array<{
    type: 'price_please' | 'giveaway' | 'leadgen'
    enabled: boolean
    keywords: string[]
    reply: string
  }> = [
    {
      type: 'price_please',
      enabled: cfg.price_please_enabled,
      keywords: cfg.price_please_keywords,
      reply: cfg.price_please_reply,
    },
    {
      type: 'giveaway',
      enabled: cfg.giveaway_enabled,
      keywords: cfg.giveaway_keywords,
      reply: cfg.giveaway_reply,
    },
    {
      type: 'leadgen',
      enabled: cfg.leadgen_enabled,
      keywords: cfg.leadgen_keywords,
      reply: cfg.leadgen_reply,
    },
  ]

  for (const item of checks) {
    if (!item.enabled) continue
    if (item.keywords.some((kw) => clean.includes(kw.toLowerCase()))) {
      return { matchedType: item.type, replyText: item.reply }
    }
  }
  return null
}

/**
 * Sends a fallback message via RCS (1st fallback) or SMS (2nd fallback)
 * when a WhatsApp broadcast fails due to undelivered/non-WhatsApp or cap.
 */
export async function dispatchFallbackMessage(params: {
  fallback: WorkspaceFallbackChannels
  channel: 'rcs' | 'sms'
  phone: string
  text: string
}): Promise<{ ok: boolean; detail?: string }> {
  const { fallback, channel, phone, text } = params
  if (channel === 'rcs') {
    if (!fallback.rcs_enabled || !fallback.rcs_webhook_url) {
      return { ok: false, detail: 'RCS fallback not configured' }
    }
    const res = await fetch(fallback.rcs_webhook_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'rcs', to: phone, text }),
      signal: AbortSignal.timeout(8000),
    })
    return { ok: res.ok, detail: res.ok ? 'RCS dispatched' : `HTTP ${res.status}` }
  }

  if (!fallback.sms_enabled) {
    return { ok: false, detail: 'SMS fallback disabled' }
  }

  const webhookUrl = fallback.sms_webhook_url
  if (fallback.sms_provider === 'custom_webhook' || webhookUrl) {
    if (!webhookUrl) return { ok: false, detail: 'SMS webhook URL missing' }
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(fallback.sms_api_key ? { Authorization: `Bearer ${fallback.sms_api_key}` } : {}),
      },
      body: JSON.stringify({
        provider: fallback.sms_provider,
        sender_id: fallback.sms_sender_id,
        to: phone,
        text,
      }),
      signal: AbortSignal.timeout(8000),
    })
    return { ok: res.ok, detail: res.ok ? 'SMS dispatched' : `HTTP ${res.status}` }
  }

  if (fallback.sms_provider === 'msg91' && fallback.sms_api_key) {
    const res = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authkey: fallback.sms_api_key,
      },
      body: JSON.stringify({
        sender: fallback.sms_sender_id || 'FLYONG',
        mobiles: phone.replace(/\D/g, ''),
        VAR1: text.slice(0, 160),
      }),
      signal: AbortSignal.timeout(8000),
    })
    return { ok: res.ok, detail: res.ok ? 'MSG91 SMS dispatched' : `HTTP ${res.status}` }
  }

  return { ok: false, detail: 'SMS credentials incomplete' }
}
