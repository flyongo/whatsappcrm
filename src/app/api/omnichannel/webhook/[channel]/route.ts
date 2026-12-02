import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { normalizeInstagramQuickflows } from '@/lib/settings/workspace-settings'
import { matchInstagramQuickflow } from '@/lib/channels/fallback'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'

export async function POST(
  request: Request,
  context: { params: Promise<{ channel: string }> },
) {
  const { channel } = await context.params
  if (!['instagram', 'rcs', 'sms'].includes(channel)) {
    return NextResponse.json({ error: 'Unsupported omnichannel channel' }, { status: 400 })
  }

  const body = (await request.json().catch(() => null)) as {
    account_id?: string
    sender_id?: string
    sender_name?: string
    phone?: string
    text?: string
    kind?: 'dm' | 'comment' | 'story_reply'
  } | null

  if (!body?.account_id || !body?.text) {
    return NextResponse.json({ error: 'account_id and text are required' }, { status: 400 })
  }

  const admin = supabaseAdmin()
  const { data: acct } = await admin
    .from('accounts')
    .select('id, owner_user_id, instagram_quickflows')
    .eq('id', body.account_id)
    .maybeSingle()

  if (!acct) return NextResponse.json({ error: 'Account not found' }, { status: 404 })

  const normalizedPhone = body.phone ? normalizePhone(body.phone) : null
  const handleKey = body.sender_id || normalizedPhone || `ig_${Date.now()}`

  let contactId: string | null = null
  if (normalizedPhone) {
    const { data: existing } = await admin
      .from('contacts')
      .select('id')
      .eq('account_id', acct.id)
      .eq('phone_normalized', normalizedPhone)
      .maybeSingle()
    contactId = existing?.id ?? null
  }
  if (!contactId) {
    const { data: created } = await admin
      .from('contacts')
      .insert({
        account_id: acct.id,
        user_id: acct.owner_user_id,
        name: body.sender_name || `${channel.toUpperCase()} User`,
        phone: normalizedPhone || handleKey,
        phone_normalized: normalizedPhone || handleKey,
        notes: `Channel handle: ${handleKey}`,
      })
      .select('id')
      .single()
    contactId = created?.id ?? null
  }
  if (!contactId) return NextResponse.json({ error: 'Could not resolve contact' }, { status: 500 })

  const { data: conv } = await admin
    .from('conversations')
    .select('id')
    .eq('account_id', acct.id)
    .eq('contact_id', contactId)
    .eq('channel', channel)
    .maybeSingle()

  let conversationId = conv?.id as string | undefined
  if (!conversationId) {
    const { data: createdConv } = await admin
      .from('conversations')
      .insert({
        account_id: acct.id,
        user_id: acct.owner_user_id,
        contact_id: contactId,
        channel,
        status: 'open',
        last_message_text: body.text.slice(0, 200),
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
        last_message_text: body.text.slice(0, 200),
        last_message_at: new Date().toISOString(),
        status: 'open',
        last_replied_by: 'customer',
      })
      .eq('id', conversationId)
  }

  if (conversationId) {
    await admin.from('messages').insert({
      conversation_id: conversationId,
      sender_type: 'customer',
      content_type: 'text',
      content_text: body.text,
      status: 'delivered',
    })
  }

  let quickflowReply: { matchedType: string; replyText: string } | null = null
  if (channel === 'instagram') {
    const igCfg = normalizeInstagramQuickflows(acct.instagram_quickflows)
    quickflowReply = matchInstagramQuickflow(igCfg, body.text, body.kind || 'dm')
    if (quickflowReply && conversationId) {
      await admin.from('messages').insert({
        conversation_id: conversationId,
        sender_type: 'bot',
        content_type: 'text',
        content_text: quickflowReply.replyText,
        status: 'sent',
      })
      await admin
        .from('conversations')
        .update({ last_replied_by: 'bot', last_message_text: quickflowReply.replyText.slice(0, 200) })
        .eq('id', conversationId)
    }
  }

  return NextResponse.json({
    ok: true,
    channel,
    conversation_id: conversationId,
    quickflow_reply: quickflowReply,
  })
}
