import type { SupabaseClient } from '@supabase/supabase-js'

export interface DetectedCommitment {
  title: string
  description: string
  dueAt: string
  remindBeforeMinutes: number
  priority: 'low' | 'medium' | 'high' | 'urgent'
  category:
    | 'payment'
    | 'web_checkin'
    | 'boarding_pass'
    | 'tour_package'
    | 'callback'
    | 'billing'
    | 'general'
}

const DEFAULT_TZ_OFFSET_MINUTES = 330 // IST (+05:30)

function parseTimeFromText(text: string): { hour: number; minute: number } | null {
  // Match "10 pm", "10:00 pm", "9:30am", "at 10", "22:00"
  const ampm = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i)
  if (ampm) {
    let hour = Number(ampm[1])
    const minute = ampm[2] ? Number(ampm[2]) : 0
    const mer = ampm[3].toLowerCase()
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute < 60) {
      if (mer === 'pm' && hour < 12) hour += 12
      if (mer === 'am' && hour === 12) hour = 0
      return { hour, minute }
    }
  }
  const h24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/)
  if (h24) {
    return { hour: Number(h24[1]), minute: Number(h24[2]) }
  }
  return null
}

function resolveDueAtIso(text: string, now = new Date()): string | null {
  const lower = text.toLowerCase()

  // Relative minutes/hours: "in 30 mins", "after 2 hours"
  const rel = lower.match(/\b(?:in|after)\s+(\d{1,2})\s*(min|mins|minute|minutes|hr|hrs|hour|hours)\b/i)
  if (rel) {
    const qty = Number(rel[1])
    const isHour = /hr|hour/i.test(rel[2])
    const target = new Date(now.getTime() + qty * (isHour ? 3600_000 : 60_000))
    return target.toISOString()
  }

  const parsedTime = parseTimeFromText(lower)
  const isTomorrow = /\b(tomorrow|tmrw|kal|next day)\b/i.test(lower)
  const isToday = /\b(today|tonight|aaj|this evening|this afternoon)\b/i.test(lower)

  if (!parsedTime && !isTomorrow && !isToday) {
    return null
  }

  // Work in IST wall-clock then convert back to UTC ISO
  const localNow = new Date(now.getTime() + DEFAULT_TZ_OFFSET_MINUTES * 60_000)
  const targetLocal = new Date(localNow.getTime())

  if (isTomorrow) {
    targetLocal.setUTCDate(targetLocal.getUTCDate() + 1)
  }

  if (parsedTime) {
    targetLocal.setUTCHours(parsedTime.hour, parsedTime.minute, 0, 0)
    // If no "today"/"tomorrow" was specified and the time already passed today, bump to tomorrow
    if (!isTomorrow && !isToday && targetLocal.getTime() <= localNow.getTime()) {
      targetLocal.setUTCDate(targetLocal.getUTCDate() + 1)
    }
  } else if (/\b(evening|shaam)\b/i.test(lower)) {
    targetLocal.setUTCHours(18, 0, 0, 0)
  } else if (/\b(tonight|night|raat)\b/i.test(lower)) {
    targetLocal.setUTCHours(20, 0, 0, 0)
  } else if (/\b(afternoon|dopahar)\b/i.test(lower)) {
    targetLocal.setUTCHours(14, 0, 0, 0)
  } else {
    // Default follow-up time: 10:00 AM
    targetLocal.setUTCHours(10, 0, 0, 0)
  }

  const utcMs = targetLocal.getTime() - DEFAULT_TZ_OFFSET_MINUTES * 60_000
  return new Date(utcMs).toISOString()
}

export function extractCommitmentFromMessage(
  messageText: string,
  customerLabel: string,
): DetectedCommitment | null {
  const clean = (messageText || '').trim()
  if (clean.length < 6) return null
  const lower = clean.toLowerCase()

  const dueAt = resolveDueAtIso(clean)

  // 1. Web Check-in / Boarding Pass (Travel Ops)
  if (/\b(web\s*check[\s-]?in|checkin)\b/i.test(lower)) {
    return {
      title: `Web Check-In for ${customerLabel}`,
      description: `Auto-detected from customer message: "${clean.slice(0, 180)}"`,
      dueAt: dueAt ?? new Date(Date.now() + 2 * 3600_000).toISOString(),
      remindBeforeMinutes: 10,
      priority: 'high',
      category: 'web_checkin',
    }
  }

  if (/\b(boarding\s*pass|send\s*ticket|e-?ticket)\b/i.test(lower) && dueAt) {
    return {
      title: `Send Boarding Pass / Ticket to ${customerLabel}`,
      description: `Auto-detected from customer message: "${clean.slice(0, 180)}"`,
      dueAt,
      remindBeforeMinutes: 10,
      priority: 'high',
      category: 'boarding_pass',
    }
  }

  // 2. Payment Promise (Travel & Non-Travel)
  if (
    /\b(pay|payment|transfer|upi|neft|imps|gpay|phonepe|paytm|settle|amount|balance|advance|bhej)\b/i.test(
      lower,
    ) &&
    (/\b(will|tomorrow|tmrw|kal|today|tonight|later|evening|morning|by|at|after)\b/i.test(lower) ||
      Boolean(dueAt))
  ) {
    return {
      title: `Payment Follow-Up: ${customerLabel}`,
      description: `Customer commitment: "${clean.slice(0, 180)}"`,
      dueAt: dueAt ?? resolveDueAtIso('tomorrow')!,
      remindBeforeMinutes: 10,
      priority: 'high',
      category: 'payment',
    }
  }

  // 3. Tour Package / Itinerary / Quote Follow-Up
  if (
    /\b(tour\s*package|itinerary|holiday\s*package|quote|quotation|invoice|proposal)\b/i.test(
      lower,
    ) &&
    dueAt
  ) {
    return {
      title: `Send Package / Quote to ${customerLabel}`,
      description: `Auto-detected from customer message: "${clean.slice(0, 180)}"`,
      dueAt,
      remindBeforeMinutes: 10,
      priority: 'medium',
      category: /\b(invoice|quote|quotation|proposal)\b/i.test(lower)
        ? 'billing'
        : 'tour_package',
    }
  }

  // 4. Callback / Scheduled Call
  if (
    /\b(call\s*me|call\s*back|callback|ring\s*me|baat\s*kar|schedule\s*a?\s*call)\b/i.test(lower) &&
    dueAt
  ) {
    return {
      title: `Callback Requested: ${customerLabel}`,
      description: `Auto-detected from customer message: "${clean.slice(0, 180)}"`,
      dueAt,
      remindBeforeMinutes: 10,
      priority: 'medium',
      category: 'callback',
    }
  }

  // 5. Generic explicit reminder with date/time
  if (/\b(remind|follow[\s-]?up|remember\s*to)\b/i.test(lower) && dueAt) {
    return {
      title: `Follow Up with ${customerLabel}`,
      description: `Auto-detected from customer message: "${clean.slice(0, 180)}"`,
      dueAt,
      remindBeforeMinutes: 10,
      priority: 'medium',
      category: 'general',
    }
  }

  return null
}

export async function detectAndCreateCommitmentTask(params: {
  admin: SupabaseClient
  accountId: string
  conversationId: string
  contactId: string
  customerLabel: string
  assignedAgentId?: string | null
  messageText: string
}): Promise<string | null> {
  const {
    admin,
    accountId,
    conversationId,
    contactId,
    customerLabel,
    assignedAgentId,
    messageText,
  } = params

  const detected = extractCommitmentFromMessage(messageText, customerLabel)
  if (!detected) return null

  try {
    // Deduplicate: skip if an open task in the same category was created for this thread in the last 15 minutes
    const cutoff = new Date(Date.now() - 15 * 60_000).toISOString()
    const { data: existing } = await admin
      .from('crm_tasks')
      .select('id')
      .eq('account_id', accountId)
      .eq('conversation_id', conversationId)
      .eq('task_category', detected.category)
      .neq('status', 'completed')
      .neq('status', 'cancelled')
      .gte('created_at', cutoff)
      .limit(1)

    if (existing && existing.length > 0) return null

    let assignee = assignedAgentId || null
    if (!assignee) {
      const { data: ownerProfile } = await admin
        .from('profiles')
        .select('user_id')
        .eq('account_id', accountId)
        .eq('account_role', 'owner')
        .limit(1)
        .maybeSingle()
      assignee = ownerProfile?.user_id ?? null
    }

    const { data: created, error } = await admin
      .from('crm_tasks')
      .insert({
        account_id: accountId,
        contact_id: contactId,
        conversation_id: conversationId,
        assigned_to: assignee,
        created_by: assignee,
        created_by_name: 'AI Auto-Task',
        title: detected.title,
        description: detected.description,
        due_at: detected.dueAt,
        remind_before_minutes: detected.remindBeforeMinutes,
        task_category: detected.category,
        auto_detected: true,
        priority: detected.priority,
        status: 'todo',
      })
      .select('id')
      .single()

    if (error) {
      console.warn('[commitment-task-detector] insert failed:', error.message)
      return null
    }
    return created?.id ?? null
  } catch (err) {
    console.warn('[commitment-task-detector] unexpected error:', err)
    return null
  }
}
