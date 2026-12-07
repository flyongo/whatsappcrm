import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      status?: string
      draft_id?: string
      draft_action?: 'approve' | 'reject'
      draft_text?: string
    } | null

    if (body?.draft_id && body?.draft_action) {
      const { data: draft } = await supabase
        .from('whatsapp_mission_drafts')
        .select('*')
        .eq('id', body.draft_id)
        .eq('mission_id', id)
        .eq('account_id', accountId)
        .maybeSingle()

      if (!draft) {
        return NextResponse.json({ error: 'Draft not found' }, { status: 404 })
      }

      if (body.draft_action === 'approve') {
        const textToSend = (body.draft_text ?? draft.draft_text).trim()
        if (!draft.conversation_id || !textToSend) {
          return NextResponse.json(
            { error: 'Draft is missing conversation or message text' },
            { status: 400 },
          )
        }
        await sendMessageToConversation(supabase, accountId, {
          conversationId: draft.conversation_id,
          messageType: 'text',
          contentText: textToSend,
          senderId: userId,
        })
        await supabase
          .from('whatsapp_mission_drafts')
          .update({
            status: 'approved_sent',
            draft_text: textToSend,
            resolved_by: userId,
            resolved_at: new Date().toISOString(),
          })
          .eq('id', draft.id)
          .eq('account_id', accountId)

        await supabase
          .from('whatsapp_missions')
          .update({
            status: 'waiting_reply',
            last_action_summary: 'Approved & sent WhatsApp follow-up',
          })
          .eq('id', id)
          .eq('account_id', accountId)

        return NextResponse.json({ ok: true, sent: true })
      }

      await supabase
        .from('whatsapp_mission_drafts')
        .update({
          status: 'rejected',
          resolved_by: userId,
          resolved_at: new Date().toISOString(),
        })
        .eq('id', draft.id)
        .eq('account_id', accountId)

      await supabase
        .from('whatsapp_missions')
        .update({
          status: 'active',
          last_action_summary: 'Draft rejected by agent',
        })
        .eq('id', id)
        .eq('account_id', accountId)

      return NextResponse.json({ ok: true, sent: false })
    }

    const patch: Record<string, unknown> = {}
    if (typeof body?.status === 'string') patch.status = body.status

    const { data, error } = await supabase
      .from('whatsapp_missions')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('*')
      .maybeSingle()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Mission not found' }, { status: 404 })
    return NextResponse.json({ mission: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params
    const { supabase, accountId } = await requireRole('agent')
    const { error } = await supabase
      .from('whatsapp_missions')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ deleted: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
