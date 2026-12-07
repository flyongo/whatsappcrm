import type { AutomationTriggerType } from '@/types'

export type MissionStatus =
  | 'active'
  | 'waiting_reply'
  | 'needs_approval'
  | 'escalated'
  | 'completed'
  | 'paused'

export interface WhatsappMission {
  id: string
  account_id: string
  created_by: string
  title: string
  goal_prompt: string
  contact_id: string | null
  conversation_id: string | null
  status: MissionStatus
  follow_up_interval_hours: number
  max_misses: number
  miss_count: number
  require_approval: boolean
  next_check_at: string
  last_action_summary: string | null
  created_at: string
  updated_at: string
}

export interface WhatsappMissionDraft {
  id: string
  account_id: string
  mission_id: string
  conversation_id: string | null
  draft_text: string
  status: 'pending' | 'approved_sent' | 'rejected'
  resolved_by: string | null
  resolved_at: string | null
  created_at: string
}

export interface ParsedPlainLanguagePlan {
  kind: 'automation' | 'mission'
  name: string
  description: string
  trigger_type: AutomationTriggerType
  keywords: string[]
  reply_text: string
  follow_up_interval_hours: number
  max_misses: number
  require_approval: boolean
}

/**
 * Deterministic Perisclaw-style plain-language parser (used as instant fallback
 * or alongside AI parsing) so users can type natural WhatsApp rules/missions
 * like "Ask Ravi for passport by Friday, follow up after 24h, escalate after 2 misses".
 */
export function parsePlainLanguageAutomation(
  prompt: string,
): ParsedPlainLanguagePlan {
  const clean = prompt.trim()
  const lower = clean.toLowerCase()

  const isMission =
    /\b(mission|chase|follow[- ]?up|until|by friday|by monday|get signed|collect|confirm with|escalate|miss|misses|no reply)\b/i.test(
      lower,
    )

  const missMatch = lower.match(/(\d+)\s*(?:miss|misses|attempt|attempts|tries)/i)
  const maxMisses = missMatch
    ? Math.max(1, Math.min(10, Number(missMatch[1]) || 2))
    : 2

  const hourMatch = lower.match(/every\s+(\d+)\s*(?:h|hr|hrs|hour|hours)/i)
  const dayMatch = lower.match(/every\s+(\d+)\s*(?:d|day|days)/i)
  const followUpHours = hourMatch
    ? Math.max(1, Math.min(168, Number(hourMatch[1]) || 24))
    : dayMatch
      ? Math.max(1, Math.min(168, (Number(dayMatch[1]) || 1) * 24))
      : 24

  const requireApproval = !/\b(auto[- ]?send|without approval|no approval)\b/i.test(
    lower,
  )

  let triggerType: AutomationTriggerType = 'new_message_received'
  const keywords: string[] = []

  const quotedWords = [...clean.matchAll(/["']([^"']{2,40})["']/g)].map((m) =>
    m[1].trim(),
  )
  if (quotedWords.length > 0) {
    triggerType = 'keyword_match'
    keywords.push(...quotedWords)
  } else if (/\b(every\s+(?:day|morning|evening|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|schedule|daily|weekly)\b/i.test(lower)) {
    triggerType = 'time_based'
  } else if (/\b(ad|ctwa|instagram|facebook ad|click to whatsapp)\b/i.test(lower)) {
    triggerType = 'ctwa_ad_referral'
  } else if (/\b(first|new lead|welcome|first message)\b/i.test(lower)) {
    triggerType = 'first_inbound_message'
  } else if (/\b(missed call|call missed)\b/i.test(lower)) {
    triggerType = 'whatsapp_call_missed'
  } else if (/\b(paid|payment)\b/i.test(lower)) {
    triggerType = 'booking_paid'
  }

  const title =
    clean.length <= 64 ? clean : `${clean.slice(0, 61).trimEnd()}...`

  const replyText = isMission
    ? `Hi! Quick follow-up regarding: ${title}. Please share an update when you have a moment.`
    : `Thanks for messaging Flyongo! We received your request regarding "${title}" and will assist you right away.`

  return {
    kind: isMission ? 'mission' : 'automation',
    name: title,
    description: clean,
    trigger_type: triggerType,
    keywords,
    reply_text: replyText,
    follow_up_interval_hours: followUpHours,
    max_misses: maxMisses,
    require_approval: requireApproval,
  }
}
