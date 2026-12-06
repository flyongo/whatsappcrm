import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'

/**
 * POST /api/ai/concierge-catchup
 * Detects if the latest message(s) in an active Concierge thread (or recent
 * open threads for this account) came from a customer with NO reply after them,
 * and immediately sends Flyongo's Travel Concierge reply so no message is ever missed.
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as {
      conversationId?: string
    }

    const db = supabaseAdmin()

    // Resolve the WhatsApp config owner for audit columns on outbound send
    const { data: waCfg } = await db
      .from('whatsapp_config')
      .select('user_id')
      .eq('account_id', accountId)
      .maybeSingle()
    const configOwnerUserId = (waCfg?.user_id as string | undefined) ?? userId

    if (body.conversationId) {
      const { data: conv } = await db
        .from('conversations')
        .select('id, contact_id, assigned_agent_id, ai_autoreply_disabled')
        .eq('id', body.conversationId)
        .eq('account_id', accountId)
        .maybeSingle()

      if (!conv) {
        return NextResponse.json({ recovered: false, reason: 'Conversation not found' }, { status: 404 })
      }
      if (conv.assigned_agent_id || conv.ai_autoreply_disabled) {
        return NextResponse.json({ recovered: false, reason: 'Thread is paused or assigned to human' })
      }

      const { data: latestMsg } = await db
        .from('messages')
        .select('message_id, sender_type, created_at')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (!latestMsg || latestMsg.sender_type !== 'customer') {
        return NextResponse.json({ recovered: false, reason: 'Latest message is already answered' })
      }

      let diagnosticReason = ''
      const replied = await dispatchInboundToAiReply({
        accountId,
        conversationId: conv.id,
        contactId: conv.contact_id,
        configOwnerUserId,
        inboundMessageId: latestMsg.message_id ?? undefined,
        forceCatchup: true,
        onDiagnostic: (r) => {
          diagnosticReason = r
        },
      })

      if (replied) {
        await db.from('conversations').update({ last_replied_by: 'ai' }).eq('id', conv.id)
      }

      return NextResponse.json({
        recovered: replied,
        conversationId: conv.id,
        ...(diagnosticReason ? { reason: diagnosticReason } : {}),
      })
    }

    // Account-wide sweep of recent unassigned, active Concierge threads (up to 10)
    const { data: openConvs } = await db
      .from('conversations')
      .select('id, contact_id')
      .eq('account_id', accountId)
      .eq('ai_autoreply_disabled', false)
      .is('assigned_agent_id', null)
      .order('last_message_at', { ascending: false })
      .limit(10)

    let recoveredCount = 0
    for (const conv of openConvs ?? []) {
      const { data: latestMsg } = await db
        .from('messages')
        .select('message_id, sender_type')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (!latestMsg || latestMsg.sender_type !== 'customer') continue

      const replied = await dispatchInboundToAiReply({
        accountId,
        conversationId: conv.id,
        contactId: conv.contact_id,
        configOwnerUserId,
        inboundMessageId: latestMsg.message_id ?? undefined,
        forceCatchup: true,
      })
      if (replied) {
        recoveredCount += 1
        await db.from('conversations').update({ last_replied_by: 'ai' }).eq('id', conv.id)
      }
    }

    return NextResponse.json({ recovered: recoveredCount > 0, recoveredCount })
  } catch (err) {
    return toErrorResponse(err)
  }
}
