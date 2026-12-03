const META_GRAPH_BASE = 'https://graph.facebook.com/v27.0'

export interface SendMetaSocialArgs {
  channel: 'messenger' | 'instagram'
  pageId: string
  accessToken: string
  recipientId: string
  text: string
  mediaUrl?: string | null
}

/**
 * Send an outbound DM via Meta Graph API v27.0 for Facebook Messenger
 * or Instagram Professional Messaging.
 */
export async function sendMetaSocialMessage(
  args: SendMetaSocialArgs,
): Promise<{ messageId: string }> {
  const { pageId, accessToken, recipientId, text, mediaUrl } = args
  if (!pageId || !accessToken || !recipientId) {
    throw new Error('Meta pageId, accessToken, and recipientId are required')
  }

  const messagePayload: Record<string, unknown> = mediaUrl
    ? {
        attachment: {
          type: 'image',
          payload: { url: mediaUrl, is_reusable: true },
        },
      }
    : { text: text.slice(0, 2000) }

  const res = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(pageId)}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      messaging_type: 'RESPONSE',
      recipient: { id: recipientId },
      message: messagePayload,
    }),
  })

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new Error(errBody.error?.message || `Meta ${args.channel} HTTP ${res.status}`)
  }

  const data = (await res.json()) as { message_id?: string }
  return { messageId: data.message_id || `meta_${Date.now()}` }
}

export interface MetaLeadData {
  leadgenId: string
  adId: string | null
  formId: string | null
  fullName: string | null
  email: string | null
  phone: string | null
  rawFields: Record<string, string>
}

/**
 * Retrieve field values for a Meta Lead Ads (`leadgen`) webhook event.
 */
export async function fetchMetaLeadDetails(params: {
  leadgenId: string
  accessToken: string
}): Promise<MetaLeadData> {
  const res = await fetch(
    `${META_GRAPH_BASE}/${encodeURIComponent(params.leadgenId)}?fields=id,created_time,ad_id,form_id,field_data`,
    { headers: { Authorization: `Bearer ${params.accessToken}` } },
  )

  if (!res.ok) {
    throw new Error(`Meta Lead Ads fetch HTTP ${res.status}`)
  }

  const data = (await res.json()) as {
    id?: string
    ad_id?: string
    form_id?: string
    field_data?: Array<{ name?: string; values?: string[] }>
  }

  const rawFields: Record<string, string> = {}
  for (const item of data.field_data ?? []) {
    if (item.name && item.values?.[0]) {
      rawFields[item.name] = item.values[0]
    }
  }

  return {
    leadgenId: data.id || params.leadgenId,
    adId: data.ad_id ?? null,
    formId: data.form_id ?? null,
    fullName:
      rawFields.full_name ||
      [rawFields.first_name, rawFields.last_name].filter(Boolean).join(' ') ||
      null,
    email: rawFields.email ?? null,
    phone: rawFields.phone_number || rawFields.phone || null,
    rawFields,
  }
}
