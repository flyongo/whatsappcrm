import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'
import type { WhatsappMission } from '@/lib/automations/perisclaw-missions'

export async function POST() {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const nowIso = new Date().toISOString()

    const { data: dueMissions, error } = await supabase
      .from('whatsapp_missions')
      .select('*')
      .eq('account_id', accountId)
      .in('status', ['active', 'waiting_reply'])
      .lte('next_check_at', nowIso)
      .limit(25)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    let drafted = 0
    let autoSent = 0
    let escalated = 0
    let completed = 0

    for (const m of (dueMissions ?? []) as WhatsappMission[]) {
      // Check if customer sent an inbound reply since mission was created/updated
      if (m.conversation_id) {
        const { data: latestMsg } = await supabase
          .from('messages')
          .select('direction, created_at')
          .eq('conversation_id', m.conversation_id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (
          latestMsg?.direction === 'inbound' &&
          m.status === 'waiting_reply'
        ) {
          await supabase
            .from('whatsapp_missions')
            .update({
              status: 'completed',
              last_action_summary: 'Customer replied — mission ready for review',
            })
            .eq('id', m.id)
          completed += 1
          continue
        }
      }

      const nextMiss = m.miss_count + 1
      if (nextMiss > m.max_misses) {
        await supabase
          .from('whatsapp_missions')
          .update({
            status: 'escalated',
            miss_count: nextMiss,
            last_action_summary: `Escalated after ${m.max_misses} missed follow-ups`,
          })
          .eq('id', m.id)
        escalated += 1
        continue
      }

      const nextCheck = new Date(
        Date.now() + m.follow_up_interval_hours * 3600_000,
      ).toISOString()
      const followUpText = `Hi! Just following up (${nextMiss}/${m.max_misses}) on: ${m.title}. Please let us know when convenient.`

      if (m.require_approval || !m.conversation_id) {
        await supabase.from('whatsapp_mission_drafts').insert({
          account_id: accountId,
          mission_id: m.id,
          conversation_id: m.conversation_id,
          draft_text: followUpText,
          status: 'pending',
        })
        await supabase
          .from('whatsapp_missions')
          .update({
            status: 'needs_approval',
            miss_count: nextMiss,
            next_check_at: nextCheck,
            last_action_summary: `Draft #${nextMiss} queued for approval`,
          })
          .eq('id', m.id)
        drafted += 1
      } else {
        await sendMessageToConversation(supabase, accountId, {
          conversationId: m.conversation_id,
          messageType: 'text',
          contentText: followUpText,
          senderId: userId,
        })
        await supabase
          .from('whatsapp_missions')
          .update({
            status: 'waiting_reply',
            miss_count: nextMiss,
            next_check_at: nextCheck,
            last_action_summary: `Auto-sent follow-up #${nextMiss}`,
          })
          .eq('id', m.id)
        autoSent += 1
      }
    }

    return NextResponse.json({
      checked: (dueMissions ?? []).length,
      drafted,
      autoSent,
      escalated,
      completed,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
