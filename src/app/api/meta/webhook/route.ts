import { NextResponse, after } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { verifyMetaWebhookSignature } from '@/lib/whatsapp/webhook-signature'
import { fetchMetaLeadDetails, sendMetaSocialMessage } from '@/lib/meta/omnichannel-send'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'
import { trackCustomEvent } from '@/lib/events/engine'

export const maxDuration = 60

/**
 * Meta Graph Webhook verification (`hub.verify_token` challenge) for
 * Facebook Messenger, Instagram Messaging, and Meta Lead Ads.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const mode = url.searchParams.get('hub.mode')
  const token = url.searchParams.get('hub.verify_token')
  const challenge = url.searchParams.get('hub.challenge')

  if (mode !== 'subscribe' || !token || !challenge) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  const admin = supabaseAdmin()
  const { data: matched } = await admin
    .from('meta_channels')
    .select('id')
    .eq('verify_token', token)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  if (!matched && token !== process.env.WHATSAPP_VERIFY_TOKEN && token !== 'flyongo_meta_verify') {
    return new NextResponse('Forbidden', { status: 403 })
  }

  return new NextResponse(challenge, { status: 200 })
}

export async function POST(request: Request) {
  const rawBody = await request.text()
  const sig = request.headers.get('x-hub-signature-256')
  if (process.env.META_APP_SECRET && sig && !verifyMetaWebhookSignature(rawBody, sig)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let body: {
    object?: string
    entry?: Array<{
      id?: string
      messaging?: Array<{
        sender?: { id?: string }
        recipient?: { id?: string }
        message?: { mid?: string; text?: string; is_echo?: boolean }
      }>
      changes?: Array<{
        field?: string
        value?: {
          leadgen_id?: string
          form_id?: string
          page_id?: string
          ad_id?: string
          from?: { id?: string; username?: string }
          text?: string
        }
      }>
    }>
  }
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  after(async () => {
    await processMetaWebhook(body).catch((err) =>
      console.error('[meta/webhook] processing failed:', err),
    )
  })

  return NextResponse.json({ received: true })
}

async function processMetaWebhook(body: {
  object?: string
  entry?: Array<{
    id?: string
    messaging?: Array<{
      sender?: { id?: string }
      recipient?: { id?: string }
      message?: { mid?: string; text?: string; is_echo?: boolean }
    }>
    changes?: Array<{
      field?: string
      value?: {
        leadgen_id?: string
        form_id?: string
        page_id?: string
        ad_id?: string
        from?: { id?: string; username?: string }
        text?: string
      }
    }>
  }>
}) {
  const admin = supabaseAdmin()
  const obj = body.object

  for (const entry of body.entry ?? []) {
    const externalId = entry.id
    if (!externalId) continue

    // 1. Messenger / Instagram Direct Messages (`messaging[]`)
    if ((obj === 'page' || obj === 'instagram') && Array.isArray(entry.messaging)) {
      const channelType = obj === 'instagram' ? 'instagram' : 'messenger'
      const { data: channelRow } = await admin
        .from('meta_channels')
        .select('*')
        .eq('channel', channelType)
        .or(`external_account_id.eq.${externalId},page_id.eq.${externalId}`)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle()

      if (!channelRow) continue

      await admin
        .from('meta_channels')
        .update({ last_webhook_at: new Date().toISOString() })
        .eq('id', channelRow.id)

      const { data: acct } = await admin
        .from('accounts')
        .select('owner_user_id')
        .eq('id', channelRow.account_id)
        .single()

      for (const ev of entry.messaging) {
        if (ev.message?.is_echo || !ev.sender?.id || !ev.message?.text) continue
        const senderId = ev.sender.id
        const handleKey = `${channelType}:${senderId}`

        let contactId: string | null = null
        const { data: existing } = await admin
          .from('contacts')
          .select('id')
          .eq('account_id', channelRow.account_id)
          .eq('phone_normalized', handleKey)
          .maybeSingle()
        contactId = existing?.id ?? null

        if (!contactId) {
          const { data: created } = await admin
            .from('contacts')
            .insert({
              account_id: channelRow.account_id,
              user_id: acct?.owner_user_id,
              name: `${channelType === 'instagram' ? 'IG' : 'Messenger'} User ${senderId.slice(-4)}`,
              phone: handleKey,
              phone_normalized: handleKey,
              notes: `Meta ${channelType} ID: ${senderId}`,
            })
            .select('id')
            .single()
          contactId = created?.id ?? null
        }
        if (!contactId) continue

        const { data: conv } = await admin
          .from('conversations')
          .select('id')
          .eq('account_id', channelRow.account_id)
          .eq('contact_id', contactId)
          .eq('channel', channelType)
          .maybeSingle()

        let conversationId = conv?.id as string | undefined
        let isNew = false
        if (!conversationId) {
          isNew = true
          const { data: createdConv } = await admin
            .from('conversations')
            .insert({
              account_id: channelRow.account_id,
              user_id: acct?.owner_user_id,
              contact_id: contactId,
              channel: channelType,
              external_thread_id: senderId,
              status: 'open',
              last_message_text: ev.message.text.slice(0, 200),
              last_message_at: new Date().toISOString(),
              unread_count: 1,
              last_replied_by: 'customer',
            })
            .select('id')
            .single()
          conversationId = createdConv?.id
        } else {
          await admin
            .from('conversations')
            .update({
              external_thread_id: senderId,
              status: 'open',
              last_message_text: ev.message.text.slice(0, 200),
              last_message_at: new Date().toISOString(),
              last_replied_by: 'customer',
            })
            .eq('id', conversationId)
        }

        if (conversationId) {
          await admin.from('messages').insert({
            conversation_id: conversationId,
            sender_type: 'customer',
            content_type: 'text',
            content_text: ev.message.text,
            message_id: ev.message.mid || `${channelType}_${Date.now()}`,
            status: 'delivered',
          })
        }

        if (
          isNew &&
          channelRow.auto_welcome_enabled &&
          channelRow.auto_welcome_text &&
          channelRow.access_token_enc &&
          conversationId
        ) {
          try {
            const token = decrypt(channelRow.access_token_enc)
            await sendMetaSocialMessage({
              channel: channelType,
              pageId: channelRow.page_id || channelRow.external_account_id,
              accessToken: token,
              recipientId: senderId,
              text: channelRow.auto_welcome_text,
            })
            await admin.from('messages').insert({
              conversation_id: conversationId,
              sender_type: 'bot',
              content_type: 'text',
              content_text: channelRow.auto_welcome_text,
              status: 'sent',
            })
          } catch (sendErr) {
            console.warn('[meta/webhook] auto-welcome send failed:', sendErr)
          }
        }
      }
    }

    // 2. Meta Lead Ads Instant Forms (`changes[].field === 'leadgen'`)
    if (obj === 'page' && Array.isArray(entry.changes)) {
      for (const ch of entry.changes) {
        if (ch.field !== 'leadgen' || !ch.value?.leadgen_id) continue
        const pageId = ch.value.page_id || externalId
        const { data: leadChannel } = await admin
          .from('meta_channels')
          .select('*')
          .eq('channel', 'meta_lead_ads')
          .or(`external_account_id.eq.${pageId},page_id.eq.${pageId}`)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle()

        if (!leadChannel) continue

        let fullName: string | null = null
        let email: string | null = null
        let phone: string | null = null
        let rawFields: Record<string, string> = {}

        if (leadChannel.access_token_enc) {
          try {
            const token = decrypt(leadChannel.access_token_enc)
            const lead = await fetchMetaLeadDetails({
              leadgenId: ch.value.leadgen_id,
              accessToken: token,
            })
            fullName = lead.fullName
            email = lead.email
            phone = lead.phone
            rawFields = lead.rawFields
          } catch (err) {
            console.warn('[meta/webhook] leadgen fetch failed:', err)
          }
        }

        const { data: acct } = await admin
          .from('accounts')
          .select('owner_user_id')
          .eq('id', leadChannel.account_id)
          .single()

        let contactId: string | null = null
        if (phone) {
          const norm = normalizePhone(phone)
          if (norm) {
            const { data: existing } = await admin
              .from('contacts')
              .select('id')
              .eq('account_id', leadChannel.account_id)
              .eq('phone_normalized', norm)
              .maybeSingle()
            contactId = existing?.id ?? null
            if (!contactId) {
              const { data: created } = await admin
                .from('contacts')
                .insert({
                  account_id: leadChannel.account_id,
                  user_id: acct?.owner_user_id,
                  name: fullName || norm,
                  phone: norm,
                  phone_normalized: norm,
                  email,
                  lead_stage: 'qualifying',
                  ctwa_source_id: ch.value.ad_id || null,
                })
                .select('id')
                .single()
              contactId = created?.id ?? null
            }
          }
        }

        await admin.from('meta_lead_submissions').upsert(
          {
            account_id: leadChannel.account_id,
            contact_id: contactId,
            leadgen_id: ch.value.leadgen_id,
            form_id: ch.value.form_id || null,
            page_id: pageId,
            ad_id: ch.value.ad_id || null,
            full_name: fullName,
            email,
            phone,
            raw_fields: rawFields,
          },
          { onConflict: 'account_id,leadgen_id' },
        )

        await trackCustomEvent({
          admin,
          accountId: leadChannel.account_id,
          contactId,
          eventKey: 'meta_lead_submitted',
          payload: { leadgen_id: ch.value.leadgen_id, form_id: ch.value.form_id, email, phone },
          source: 'meta_lead_ads',
        }).catch(() => {})
      }
    }
  }
}
