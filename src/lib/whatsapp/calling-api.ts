/**
 * Meta WhatsApp Business Calling API (Graph API v27.0)
 *
 * Implements permission checks, permission-request messages, calling settings
 * (status, icon visibility, business hours), outbound call initiation, and
 * inbound call signaling (`pre_accept`, `accept`, `reject`, `terminate`).
 */

import { META_API_BASE, throwMetaError } from './meta-api'

export type CallPermissionStatus = 'granted' | 'pending' | 'denied' | 'expired' | 'unknown'

export interface CallPermissionsResult {
  status: CallPermissionStatus
  actions: string[]
  raw: Record<string, unknown>
}

export interface CallingHoursDay {
  day_of_week:
    | 'MONDAY'
    | 'TUESDAY'
    | 'WEDNESDAY'
    | 'THURSDAY'
    | 'FRIDAY'
    | 'SATURDAY'
    | 'SUNDAY'
  open_time: string
  close_time: string
}

export interface WhatsAppCallingSettings {
  status?: 'ENABLED' | 'DISABLED'
  call_icon_visibility?: 'DEFAULT' | 'DISABLE_ALL'
  callback_permission_status?: 'ENABLED' | 'DISABLED'
  call_hours?: {
    status?: 'ENABLED' | 'DISABLED'
    timezone_id?: string
    weekly_operating_hours?: CallingHoursDay[]
  }
}

export async function getCallPermissions(args: {
  phoneNumberId: string
  accessToken: string
  userWaId: string
}): Promise<CallPermissionsResult> {
  const { phoneNumberId, accessToken, userWaId } = args
  const url = `${META_API_BASE}/${phoneNumberId}/call_permissions?user_wa_id=${encodeURIComponent(userWaId)}`
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!res.ok) {
    await throwMetaError(res, `Failed to inspect call permissions (${res.status})`)
  }
  const raw = (await res.json()) as {
    permission?: { status?: string }
    actions?: Array<{ action_name?: string; can_perform_action?: boolean }>
  }
  const rawStatus = (raw.permission?.status ?? '').toLowerCase()
  const status: CallPermissionStatus =
    rawStatus === 'granted' ||
    rawStatus === 'pending' ||
    rawStatus === 'denied' ||
    rawStatus === 'expired'
      ? rawStatus
      : 'unknown'
  const actions = (raw.actions ?? [])
    .filter((a) => a.can_perform_action && a.action_name)
    .map((a) => a.action_name!)
  return { status, actions, raw: raw as Record<string, unknown> }
}

export async function sendCallPermissionRequest(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  bodyText?: string
}): Promise<{ messageId: string }> {
  const { phoneNumberId, accessToken, to, bodyText } = args
  const res = await fetch(`${META_API_BASE}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive: {
        type: 'call_permission_request',
        action: { name: 'call_permission_request' },
        body: {
          text:
            bodyText?.trim() ||
            'May our travel specialist call you on WhatsApp to confirm your flight or tour details?',
        },
      },
    }),
  })
  if (!res.ok) {
    await throwMetaError(res, `Failed to send call permission request (${res.status})`)
  }
  const data = (await res.json()) as { messages?: Array<{ id: string }> }
  return { messageId: data.messages?.[0]?.id ?? '' }
}

export async function getCallingSettings(args: {
  phoneNumberId: string
  accessToken: string
}): Promise<WhatsAppCallingSettings> {
  const { phoneNumberId, accessToken } = args
  const res = await fetch(
    `${META_API_BASE}/${phoneNumberId}/settings?include_sip_credentials=false`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  if (!res.ok) {
    await throwMetaError(res, `Failed to read calling settings (${res.status})`)
  }
  const data = (await res.json()) as { calling?: WhatsAppCallingSettings }
  return data.calling ?? {}
}

export async function updateCallingSettings(args: {
  phoneNumberId: string
  accessToken: string
  calling: WhatsAppCallingSettings
}): Promise<{ success: boolean }> {
  const { phoneNumberId, accessToken, calling } = args
  const res = await fetch(`${META_API_BASE}/${phoneNumberId}/settings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ calling }),
  })
  if (!res.ok) {
    await throwMetaError(res, `Failed to update calling settings (${res.status})`)
  }
  const data = (await res.json()) as { success?: boolean }
  return { success: Boolean(data.success ?? true) }
}

export async function initiateOutboundCall(args: {
  phoneNumberId: string
  accessToken: string
  to: string
  sdpOffer: string
}): Promise<{ callId: string }> {
  const { phoneNumberId, accessToken, to, sdpOffer } = args
  const res = await fetch(`${META_API_BASE}/${phoneNumberId}/calls`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      action: 'connect',
      session: {
        sdp_type: 'offer',
        sdp: sdpOffer,
      },
    }),
  })
  if (!res.ok) {
    await throwMetaError(res, `Failed to initiate WhatsApp call (${res.status})`)
  }
  const data = (await res.json()) as {
    calls?: Array<{ id?: string }>
    id?: string
  }
  const callId = data.calls?.[0]?.id ?? data.id ?? ''
  return { callId }
}

export async function respondToWhatsAppCall(args: {
  phoneNumberId: string
  accessToken: string
  callId: string
  action: 'pre_accept' | 'accept' | 'reject' | 'terminate'
  sdpAnswer?: string
}): Promise<{ success: boolean }> {
  const { phoneNumberId, accessToken, callId, action, sdpAnswer } = args
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    call_id: callId,
    action,
  }
  if ((action === 'pre_accept' || action === 'accept') && sdpAnswer) {
    payload.session = { sdp_type: 'answer', sdp: sdpAnswer }
  }
  const res = await fetch(`${META_API_BASE}/${phoneNumberId}/calls`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    await throwMetaError(res, `Failed call signaling action ${action} (${res.status})`)
  }
  return { success: true }
}
