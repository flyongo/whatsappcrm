import type {
  AccountBusinessType,
  AccountEnabledModules,
  DayKey,
  InstagramQuickflowsConfig,
  RolePermissionMatrix,
  RoutingCustomRule,
  WorkspaceCampaignSettings,
  WorkspaceChatSettings,
  WorkspaceFallbackChannels,
  WorkspaceOptinSettings,
  WorkspaceRoutingSettings,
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
  scam_alert_enabled: true,
  welcome_message_enabled: false,
  welcome_message_text:
    'Namaste! Welcome to FLYONGO. How can we help with your trip today?',
  off_hours_message_enabled: false,
  off_hours_message_text:
    'Thanks for messaging FLYONGO! Our travel desk is currently offline. We will reply first thing during business hours.',
  delayed_response_enabled: false,
  delayed_response_minutes: 10,
  delayed_response_text:
    'Sorry for the brief wait! All our travel specialists are currently assisting other guests. We will respond shortly.',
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
    scam_alert_enabled:
      typeof src.scam_alert_enabled === 'boolean'
        ? src.scam_alert_enabled
        : true,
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
    delayed_response_enabled:
      typeof src.delayed_response_enabled === 'boolean'
        ? src.delayed_response_enabled
        : DEFAULT_CHAT_SETTINGS.delayed_response_enabled,
    delayed_response_minutes:
      typeof src.delayed_response_minutes === 'number' &&
      src.delayed_response_minutes >= 1 &&
      src.delayed_response_minutes <= 1440
        ? Math.round(src.delayed_response_minutes)
        : DEFAULT_CHAT_SETTINGS.delayed_response_minutes,
    delayed_response_text:
      typeof src.delayed_response_text === 'string' && src.delayed_response_text.trim()
        ? src.delayed_response_text.trim()
        : DEFAULT_CHAT_SETTINGS.delayed_response_text,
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

export const DEFAULT_ROUTING_SETTINGS: WorkspaceRoutingSettings = {
  enabled: true,
  strategy: 'round_robin',
  online_only: false,
  reopen_reassign: true,
  custom_rules: [],
}

export function normalizeRoutingSettings(raw: unknown): WorkspaceRoutingSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorkspaceRoutingSettings>
  const strategy =
    src.strategy === 'equal_load' || src.strategy === 'unassigned' || src.strategy === 'round_robin'
      ? src.strategy
      : DEFAULT_ROUTING_SETTINGS.strategy
  const custom_rules: RoutingCustomRule[] = Array.isArray(src.custom_rules)
    ? src.custom_rules
        .filter((r): r is RoutingCustomRule => Boolean(r && typeof r === 'object' && r.assign_to_user_id))
        .map((r) => ({
          id: String(r.id || crypto.randomUUID()),
          name: String(r.name || 'Custom Rule').trim(),
          field:
            r.field === 'tag' ||
            r.field === 'source' ||
            r.field === 'lead_stage' ||
            r.field === 'channel' ||
            r.field === 'country' ||
            r.field === 'keyword'
              ? r.field
              : 'keyword',
          operator: r.operator === 'equals' ? 'equals' : 'contains',
          value: String(r.value || '').trim(),
          assign_to_user_id: String(r.assign_to_user_id),
        }))
    : []

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_ROUTING_SETTINGS.enabled,
    strategy,
    online_only: typeof src.online_only === 'boolean' ? src.online_only : DEFAULT_ROUTING_SETTINGS.online_only,
    reopen_reassign:
      typeof src.reopen_reassign === 'boolean' ? src.reopen_reassign : DEFAULT_ROUTING_SETTINGS.reopen_reassign,
    custom_rules,
  }
}

export const DEFAULT_FALLBACK_CHANNELS: WorkspaceFallbackChannels = {
  rcs_enabled: false,
  rcs_provider: 'custom_webhook',
  rcs_webhook_url: '',
  sms_enabled: false,
  sms_provider: 'msg91',
  sms_sender_id: '',
  sms_webhook_url: '',
  sms_api_key: '',
}

export function normalizeFallbackChannels(raw: unknown): WorkspaceFallbackChannels {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorkspaceFallbackChannels>
  return {
    rcs_enabled: typeof src.rcs_enabled === 'boolean' ? src.rcs_enabled : false,
    rcs_provider: src.rcs_provider === 'rcs_business' ? 'rcs_business' : 'custom_webhook',
    rcs_webhook_url: typeof src.rcs_webhook_url === 'string' ? src.rcs_webhook_url.trim() : '',
    sms_enabled: typeof src.sms_enabled === 'boolean' ? src.sms_enabled : false,
    sms_provider:
      src.sms_provider === 'twilio' || src.sms_provider === 'custom_webhook' || src.sms_provider === 'msg91'
        ? src.sms_provider
        : 'msg91',
    sms_sender_id: typeof src.sms_sender_id === 'string' ? src.sms_sender_id.trim() : '',
    sms_webhook_url: typeof src.sms_webhook_url === 'string' ? src.sms_webhook_url.trim() : '',
    sms_api_key: typeof src.sms_api_key === 'string' ? src.sms_api_key.trim() : '',
  }
}

export const DEFAULT_INSTAGRAM_QUICKFLOWS: InstagramQuickflowsConfig = {
  enabled: false,
  page_name: '',
  ig_business_id: '',
  price_please_enabled: false,
  price_please_keywords: ['pp', 'price', 'cost', 'rate'],
  price_please_reply: 'Hi! Thanks for asking — check out the full price & itinerary in your DM!',
  giveaway_enabled: false,
  giveaway_keywords: ['giveaway', 'join', 'win'],
  giveaway_reply: 'Awesome! You are entered into our giveaway. Reply with your WhatsApp number for updates!',
  leadgen_enabled: false,
  leadgen_keywords: ['info', 'details', 'book', 'quote'],
  leadgen_reply: 'Hey! Drop your preferred travel date & city and our team will send a tailored quote.',
  story_reply_enabled: false,
  story_reply_text: 'Thanks for reacting to our story! How can we help you today?',
}

export function normalizeInstagramQuickflows(raw: unknown): InstagramQuickflowsConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<InstagramQuickflowsConfig>
  const arr = (v: unknown, fallback: string[]) =>
    Array.isArray(v) ? v.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [...fallback]
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : false,
    page_name: typeof src.page_name === 'string' ? src.page_name.trim() : '',
    ig_business_id: typeof src.ig_business_id === 'string' ? src.ig_business_id.trim() : '',
    price_please_enabled: Boolean(src.price_please_enabled),
    price_please_keywords: arr(src.price_please_keywords, DEFAULT_INSTAGRAM_QUICKFLOWS.price_please_keywords),
    price_please_reply:
      typeof src.price_please_reply === 'string' && src.price_please_reply.trim()
        ? src.price_please_reply.trim()
        : DEFAULT_INSTAGRAM_QUICKFLOWS.price_please_reply,
    giveaway_enabled: Boolean(src.giveaway_enabled),
    giveaway_keywords: arr(src.giveaway_keywords, DEFAULT_INSTAGRAM_QUICKFLOWS.giveaway_keywords),
    giveaway_reply:
      typeof src.giveaway_reply === 'string' && src.giveaway_reply.trim()
        ? src.giveaway_reply.trim()
        : DEFAULT_INSTAGRAM_QUICKFLOWS.giveaway_reply,
    leadgen_enabled: Boolean(src.leadgen_enabled),
    leadgen_keywords: arr(src.leadgen_keywords, DEFAULT_INSTAGRAM_QUICKFLOWS.leadgen_keywords),
    leadgen_reply:
      typeof src.leadgen_reply === 'string' && src.leadgen_reply.trim()
        ? src.leadgen_reply.trim()
        : DEFAULT_INSTAGRAM_QUICKFLOWS.leadgen_reply,
    story_reply_enabled: Boolean(src.story_reply_enabled),
    story_reply_text:
      typeof src.story_reply_text === 'string' && src.story_reply_text.trim()
        ? src.story_reply_text.trim()
        : DEFAULT_INSTAGRAM_QUICKFLOWS.story_reply_text,
  }
}

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionMatrix = {
  agent: {
    hide_phone_number: false,
    hide_custom_fields: false,
    can_manage_commerce: true,
    can_manage_campaigns: true,
    can_manage_workflows: false,
    can_view_analytics: true,
    can_export_data: false,
  },
  viewer: {
    hide_phone_number: true,
    hide_custom_fields: true,
    can_manage_commerce: false,
    can_manage_campaigns: false,
    can_manage_workflows: false,
    can_view_analytics: true,
    can_export_data: false,
  },
}

export function normalizeRolePermissions(raw: unknown): RolePermissionMatrix {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<RolePermissionMatrix>
  const pick = (role: 'agent' | 'viewer') => {
    const val = (src[role] && typeof src[role] === 'object' ? src[role] : {}) as Partial<
      RolePermissionMatrix['agent']
    >
    const d = DEFAULT_ROLE_PERMISSIONS[role]
    return {
      hide_phone_number: typeof val.hide_phone_number === 'boolean' ? val.hide_phone_number : d.hide_phone_number,
      hide_custom_fields: typeof val.hide_custom_fields === 'boolean' ? val.hide_custom_fields : d.hide_custom_fields,
      can_manage_commerce: typeof val.can_manage_commerce === 'boolean' ? val.can_manage_commerce : d.can_manage_commerce,
      can_manage_campaigns:
        typeof val.can_manage_campaigns === 'boolean' ? val.can_manage_campaigns : d.can_manage_campaigns,
      can_manage_workflows:
        typeof val.can_manage_workflows === 'boolean' ? val.can_manage_workflows : d.can_manage_workflows,
      can_view_analytics: typeof val.can_view_analytics === 'boolean' ? val.can_view_analytics : d.can_view_analytics,
      can_export_data: typeof val.can_export_data === 'boolean' ? val.can_export_data : d.can_export_data,
    }
  }
  return {
    agent: pick('agent'),
    viewer: pick('viewer'),
  }
}

export const DEFAULT_ENABLED_MODULES_TRAVEL: AccountEnabledModules = {
  travel_desk: true,
  travel_catalogs: true,
  commerce: true,
  ads: true,
  ai_concierge: true,
}

export const DEFAULT_ENABLED_MODULES_GENERAL: AccountEnabledModules = {
  travel_desk: false,
  travel_catalogs: false,
  commerce: true,
  ads: true,
  ai_concierge: true,
}

export function normalizeBusinessType(raw: unknown): AccountBusinessType {
  return raw === 'general' ? 'general' : 'travel'
}

export function normalizeEnabledModules(
  raw: unknown,
  businessType: AccountBusinessType = 'travel',
): AccountEnabledModules {
  const defaults =
    businessType === 'general' ? DEFAULT_ENABLED_MODULES_GENERAL : DEFAULT_ENABLED_MODULES_TRAVEL
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<AccountEnabledModules>
  return {
    travel_desk: typeof src.travel_desk === 'boolean' ? src.travel_desk : defaults.travel_desk,
    travel_catalogs:
      typeof src.travel_catalogs === 'boolean' ? src.travel_catalogs : defaults.travel_catalogs,
    commerce: typeof src.commerce === 'boolean' ? src.commerce : defaults.commerce,
    ads: typeof src.ads === 'boolean' ? src.ads : defaults.ads,
    ai_concierge: typeof src.ai_concierge === 'boolean' ? src.ai_concierge : defaults.ai_concierge,
  }
}
