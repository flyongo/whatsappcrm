import { requireApiKey } from '@/lib/auth/api-context'
import { fail, ok, toApiErrorResponse } from '@/lib/api/v1/respond'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { trackCustomEvent } from '@/lib/events/engine'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request)
    const body = (await request.json().catch(() => null)) as {
      event?: string
      phone?: string
      contact_id?: string
      traits?: Record<string, unknown>
    } | null

    const eventKey = body?.event?.trim()
    if (!eventKey) {
      return fail('validation_error', '`event` name is required', 400)
    }

    const admin = supabaseAdmin()
    let contactId = body?.contact_id ?? null

    if (!contactId && body?.phone) {
      const normalized = normalizePhone(body.phone)
      if (normalized) {
        const { data: contactRow } = await admin
          .from('contacts')
          .select('id')
          .eq('account_id', ctx.accountId)
          .eq('phone_normalized', normalized)
          .maybeSingle()
        contactId = contactRow?.id ?? null
      }
    }

    const tracked = await trackCustomEvent({
      admin,
      accountId: ctx.accountId,
      contactId,
      eventKey,
      payload: body?.traits ?? {},
      source: 'public_api_v1',
    })

    return ok({ tracked: true, event: eventKey, contact_id: contactId, ...tracked })
  } catch (err) {
    return toApiErrorResponse(err)
  }
}
