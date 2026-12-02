import type {
  DayKey,
  WorkspaceCampaignSettings,
  WorkspaceChatSettings,
  WorkspaceOptinSettings,
  WorkspaceWaPayConfig,
} from '@/types'
import type { AccountRole } from '@/lib/auth/roles'

export const DEFAULT_OPTIN_SETTINGS: WorkspaceOptinSettings = {
  api_campaign_opt_out: true,
  opt_out_keywords: ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'OPTOUT', 'DND'],
  opt_out_reply_enabled: true,
  opt_out_reply_text:
    'You have been unsubscribed from promotional messages. Reply START anytime to opt back in.',
  opt_in_keywords: ['START', 'ALLOW', 'YES', 'SUBSCRIBE', 'OPTIN'],
  opt_in_reply_enabled: true,
  opt_in_reply_text:
    'Thank you! You are now opted in to receive WhatsApp updates from us.',
}

export const DEFAULT_CHAT_SETTINGS: WorkspaceChatSettings = {
  auto_resolve_enabled: false,
  auto_resolve_hours: 24,
  manage_read_receipts: true,
  show_typing_indicators: true,
  number_masking_for_agents: false,
  welcome_message_enabled: false,
  welcome_message_text:
    'Namaste! Welcome to FLYONGO. How can we help with your trip today?',
  off_hours_message_enabled: false,
  off_hours_message_text:
    'Thanks for messaging FLYONGO! Our travel desk is currently offline. We will reply first thing during business hours.',
  working_hours: {
    timezone: 'Asia/Kolkata',
    mon: { open: true, start: '09:30', end: '19:30' },
    tue: { open: true, start: '09:30', end: '19:30' },
    wed: { open: true, start: '09:30', end: '19:30' },
    thu: { open: true, start: '09:30', end: '19:30' },
    fri: { open: true, start: '09:30', end: '19:30' },
    sat: { open: true, start: '10:00', end: '18:00' },
    sun: { open: false, start: '10:00', end: '16:00' },
  },
}

export const DEFAULT_CAMPAIGN_SETTINGS: WorkspaceCampaignSettings = {
  auto_pause_on_utility_to_marketing: true,
  auto_resume_on_marketing_to_utility: true,
  auto_retry_failed_messages: true,
  auto_retry_max_attempts: 2,
  paused_template_names: [],
}

export const DEFAULT_WA_PAY_CONFIG: WorkspaceWaPayConfig = {
  enabled: false,
  payment_configuration_id: '',
  gateway: 'upi',
  zero_fee_india: true,
  order_confirmation_text:
    'Thank you! Your WhatsApp Pay order of ₹{{amount}} is confirmed.',
}

export function normalizeOptinSettings(raw: unknown): WorkspaceOptinSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorkspaceOptinSettings>
  return {
    api_campaign_opt_out:
      typeof src.api_campaign_opt_out === 'boolean'
        ? src.api_campaign_opt_out
        : DEFAULT_OPTIN_SETTINGS.api_campaign_opt_out,
    opt_out_keywords: Array.isArray(src.opt_out_keywords)
      ? src.opt_out_keywords.map((k) => String(k).trim()).filter(Boolean)
      : [...DEFAULT_OPTIN_SETTINGS.opt_out_keywords],
    opt_out_reply_enabled:
      typeof src.opt_out_reply_enabled === 'boolean'
        ? src.opt_out_reply_enabled
        : DEFAULT_OPTIN_SETTINGS.opt_out_reply_enabled,
    opt_out_reply_text:
      typeof src.opt_out_reply_text === 'string' && src.opt_out_reply_text.trim()
        ? src.opt_out_reply_text.trim()
        : DEFAULT_OPTIN_SETTINGS.opt_out_reply_text,
    opt_in_keywords: Array.isArray(src.opt_in_keywords)
      ? src.opt_in_keywords.map((k) => String(k).trim()).filter(Boolean)
      : [...DEFAULT_OPTIN_SETTINGS.opt_in_keywords],
    opt_in_reply_enabled:
      typeof src.opt_in_reply_enabled === 'boolean'
        ? src.opt_in_reply_enabled
        : DEFAULT_OPTIN_SETTINGS.opt_in_reply_enabled,
    opt_in_reply_text:
      typeof src.opt_in_reply_text === 'string' && src.opt_in_reply_text.trim()
        ? src.opt_in_reply_text.trim()
        : DEFAULT_OPTIN_SETTINGS.opt_in_reply_text,
  }
}

export function normalizeChatSettings(raw: unknown): WorkspaceChatSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorkspaceChatSettings>
  const whRaw = (src.working_hours && typeof src.working_hours === 'object'
    ? src.working_hours
    : {}) as Partial<WorkspaceChatSettings['working_hours']>
  const days: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const working_hours: WorkspaceChatSettings['working_hours'] = {
    timezone:
      typeof whRaw.timezone === 'string' && whRaw.timezone.trim()
        ? whRaw.timezone.trim()
        : DEFAULT_CHAT_SETTINGS.working_hours.timezone,
    mon: DEFAULT_CHAT_SETTINGS.working_hours.mon,
    tue: DEFAULT_CHAT_SETTINGS.working_hours.tue,
    wed: DEFAULT_CHAT_SETTINGS.working_hours.wed,
    thu: DEFAULT_CHAT_SETTINGS.working_hours.thu,
    fri: DEFAULT_CHAT_SETTINGS.working_hours.fri,
    sat: DEFAULT_CHAT_SETTINGS.working_hours.sat,
    sun: DEFAULT_CHAT_SETTINGS.working_hours.sun,
  }
  for (const d of days) {
    const val = whRaw[d]
    if (val && typeof val === 'object') {
      working_hours[d] = {
        open: typeof val.open === 'boolean' ? val.open : DEFAULT_CHAT_SETTINGS.working_hours[d].open,
        start: typeof val.start === 'string' && /^\d{2}:\d{2}$/.test(val.start)
          ? val.start
          : DEFAULT_CHAT_SETTINGS.working_hours[d].start,
        end: typeof val.end === 'string' && /^\d{2}:\d{2}$/.test(val.end)
          ? val.end
          : DEFAULT_CHAT_SETTINGS.working_hours[d].end,
      }
    }
  }
  return {
    auto_resolve_enabled:
      typeof src.auto_resolve_enabled === 'boolean'
        ? src.auto_resolve_enabled
        : DEFAULT_CHAT_SETTINGS.auto_resolve_enabled,
    auto_resolve_hours:
      typeof src.auto_resolve_hours === 'number' && src.auto_resolve_hours >= 1 && src.auto_resolve_hours <= 720
        ? Math.round(src.auto_resolve_hours)
        : DEFAULT_CHAT_SETTINGS.auto_resolve_hours,
    manage_read_receipts:
      typeof src.manage_read_receipts === 'boolean'
        ? src.manage_read_receipts
        : DEFAULT_CHAT_SETTINGS.manage_read_receipts,
    show_typing_indicators:
      typeof src.show_typing_indicators === 'boolean'
        ? src.show_typing_indicators
        : DEFAULT_CHAT_SETTINGS.show_typing_indicators,
    number_masking_for_agents:
      typeof src.number_masking_for_agents === 'boolean'
        ? src.number_masking_for_agents
        : DEFAULT_CHAT_SETTINGS.number_masking_for_agents,
    welcome_message_enabled:
      typeof src.welcome_message_enabled === 'boolean'
        ? src.welcome_message_enabled
        : DEFAULT_CHAT_SETTINGS.welcome_message_enabled,
    welcome_message_text:
      typeof src.welcome_message_text === 'string' && src.welcome_message_text.trim()
        ? src.welcome_message_text.trim()
        : DEFAULT_CHAT_SETTINGS.welcome_message_text,
    off_hours_message_enabled:
      typeof src.off_hours_message_enabled === 'boolean'
        ? src.off_hours_message_enabled
        : DEFAULT_CHAT_SETTINGS.off_hours_message_enabled,
    off_hours_message_text:
      typeof src.off_hours_message_text === 'string' && src.off_hours_message_text.trim()
        ? src.off_hours_message_text.trim()
        : DEFAULT_CHAT_SETTINGS.off_hours_message_text,
    working_hours,
  }
}

export function normalizeCampaignSettings(raw: unknown): WorkspaceCampaignSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorkspaceCampaignSettings>
  return {
    auto_pause_on_utility_to_marketing:
      typeof src.auto_pause_on_utility_to_marketing === 'boolean'
        ? src.auto_pause_on_utility_to_marketing
        : DEFAULT_CAMPAIGN_SETTINGS.auto_pause_on_utility_to_marketing,
    auto_resume_on_marketing_to_utility:
      typeof src.auto_resume_on_marketing_to_utility === 'boolean'
        ? src.auto_resume_on_marketing_to_utility
        : DEFAULT_CAMPAIGN_SETTINGS.auto_resume_on_marketing_to_utility,
    auto_retry_failed_messages:
      typeof src.auto_retry_failed_messages === 'boolean'
        ? src.auto_retry_failed_messages
        : DEFAULT_CAMPAIGN_SETTINGS.auto_retry_failed_messages,
    auto_retry_max_attempts:
      typeof src.auto_retry_max_attempts === 'number' &&
      src.auto_retry_max_attempts >= 0 &&
      src.auto_retry_max_attempts <= 5
        ? Math.round(src.auto_retry_max_attempts)
        : DEFAULT_CAMPAIGN_SETTINGS.auto_retry_max_attempts,
    paused_template_names: Array.isArray(src.paused_template_names)
      ? src.paused_template_names.map((s) => String(s)).filter(Boolean)
      : [],
  }
}

export function normalizeWaPayConfig(raw: unknown): WorkspaceWaPayConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorkspaceWaPayConfig>
  const gateway =
    src.gateway === 'razorpay' || src.gateway === 'payu' || src.gateway === 'upi'
      ? src.gateway
      : DEFAULT_WA_PAY_CONFIG.gateway
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_WA_PAY_CONFIG.enabled,
    payment_configuration_id:
      typeof src.payment_configuration_id === 'string' ? src.payment_configuration_id.trim() : '',
    gateway,
    zero_fee_india:
      typeof src.zero_fee_india === 'boolean' ? src.zero_fee_india : DEFAULT_WA_PAY_CONFIG.zero_fee_india,
    order_confirmation_text:
      typeof src.order_confirmation_text === 'string' && src.order_confirmation_text.trim()
        ? src.order_confirmation_text.trim()
        : DEFAULT_WA_PAY_CONFIG.order_confirmation_text,
  }
}

const WEEKDAY_MAP: Record<string, DayKey> = {
  Mon: 'mon',
  Tue: 'tue',
  Wed: 'wed',
  Thu: 'thu',
  Fri: 'fri',
  Sat: 'sat',
  Sun: 'sun',
}

/**
 * Evaluate whether `now` falls inside the workspace's configured working hours
 * (defaulting to IST `Asia/Kolkata`).
 */
export function isWithinWorkingHours(
  chatSettings: WorkspaceChatSettings,
  now: Date = new Date(),
): boolean {
  try {
    const tz = chatSettings.working_hours?.timezone || 'Asia/Kolkata'
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now)

    const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon'
    const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '12'
    const minStr = parts.find((p) => p.type === 'minute')?.value ?? '00'
    const dayKey = WEEKDAY_MAP[weekdayStr] ?? 'mon'
    const daySchedule = chatSettings.working_hours[dayKey]
    if (!daySchedule || !daySchedule.open) return false

    const hhmm = `${hourStr === '24' ? '00' : hourStr}:${minStr}`
    return hhmm >= daySchedule.start && hhmm <= daySchedule.end
  } catch {
    return true
  }
}

/**
 * AiSensy PREMIUM: Number Masking for Agents.
 * Agents & viewers only see the prefix + last 4 digits (e.g. `+91 ••••••8507`).
 */
export function shouldMaskPhones(
  role: AccountRole | undefined,
  chatSettings: Pick<WorkspaceChatSettings, 'number_masking_for_agents'> | null | undefined,
): boolean {
  if (!chatSettings?.number_masking_for_agents) return false
  return role === 'agent' || role === 'viewer'
}

export function maskPhoneNumber(phone: string | null | undefined, shouldMask = true): string {
  const raw = (phone ?? '').trim()
  if (!raw) return ''
  if (!shouldMask) return raw
  const digits = raw.replace(/\D/g, '')
  if (digits.length <= 4) return '••••'
  const last4 = digits.slice(-4)
  if (digits.startsWith('91') && digits.length >= 10) {
    return `+91 ${'•'.repeat(Math.max(4, digits.length - 6))}${last4}`
  }
  const hasPlus = raw.startsWith('+')
  return `${hasPlus ? '+' : ''}${'•'.repeat(digits.length - 4)}${last4}`
}
