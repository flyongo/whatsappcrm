import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'

/**
 * Logs a workspace custom event (`custom_event_logs`), updates its
 * definition counter (`custom_events`), and dispatches outbound webhooks.
 */
export async function trackCustomEvent(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any
  accountId: string
  contactId?: string | null
  eventKey: string
  payload?: Record<string, unknown>
  source?: string
}): Promise<{ eventId: string | null; triggerFlowId: string | null; triggerCampaignId: string | null }> {
  const { admin, accountId, contactId = null, eventKey, payload = {}, source = 'api' } = params
  const cleanKey = eventKey.trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, '_')
  if (!cleanKey) return { eventId: null, triggerFlowId: null, triggerCampaignId: null }

  const [{ data: logRow }, { data: defRow }] = await Promise.all([
    admin
      .from('custom_event_logs')
      .insert({
        account_id: accountId,
        contact_id: contactId,
        event_key: cleanKey,
        payload,
        source,
      })
      .select('id')
      .single(),
    admin
      .from('custom_events')
      .select('id, fired_count, trigger_flow_id, trigger_campaign_id')
      .eq('account_id', accountId)
      .eq('event_key', cleanKey)
      .maybeSingle(),
  ])

  if (defRow) {
    await admin
      .from('custom_events')
      .update({
        fired_count: Number(defRow.fired_count ?? 0) + 1,
        last_fired_at: new Date().toISOString(),
      })
      .eq('id', defRow.id)
  }

  await dispatchWebhookEvent(admin, accountId, 'message.received', {
    custom_event: cleanKey,
    contact_id: contactId,
    source,
    data: payload,
  }).catch(() => {})

  return {
    eventId: (logRow?.id as string | undefined) ?? null,
    triggerFlowId: (defRow?.trigger_flow_id as string | undefined) ?? null,
    triggerCampaignId: (defRow?.trigger_campaign_id as string | undefined) ?? null,
  }
}
