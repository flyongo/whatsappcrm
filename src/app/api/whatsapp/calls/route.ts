import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  initiateOutboundCall,
  respondToWhatsAppCall,
} from '@/lib/whatsapp/calling-api'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { searchParams } = new URL(request.url)
    const conversationId = searchParams.get('conversation_id')

    let query = supabase
      .from('whatsapp_calls')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(50)

    if (conversationId) {
      query = query.eq('conversation_id', conversationId)
    }

    const { data, error } = await query
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ calls: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const rl = checkRateLimit(`whatsapp-calls:${userId}`, RATE_LIMITS.send)
    if (!rl.success) return rateLimitResponse(rl)

    const body = (await request.json().catch(() => null)) as {
      action?: 'connect' | 'pre_accept' | 'accept' | 'reject' | 'terminate'
      call_id?: string
      to?: string
      contact_id?: string
      conversation_id?: string
      sdp?: string
    } | null

    if (!body?.action) {
      return NextResponse.json({ error: 'action is required' }, { status: 400 })
    }

    const { data: config } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!config?.phone_number_id || !config.access_token) {
      return NextResponse.json(
        { error: 'WhatsApp is not connected for this account' },
        { status: 400 },
      )
    }

    const accessToken = decrypt(config.access_token)

    if (body.action === 'connect') {
      if (!body.to || !body.sdp) {
        return NextResponse.json(
          { error: 'to and WebRTC offer sdp are required to initiate a call' },
          { status: 400 },
        )
      }
      const { callId } = await initiateOutboundCall({
        phoneNumberId: config.phone_number_id,
        accessToken,
        to: body.to,
        sdpOffer: body.sdp,
      })

      const { data: callRow, error: insertErr } = await supabase
        .from('whatsapp_calls')
        .upsert(
          {
            account_id: accountId,
            contact_id: body.contact_id ?? null,
            conversation_id: body.conversation_id ?? null,
            handled_by: userId,
            call_id: callId,
            direction: 'outbound',
            status: 'ringing',
            to_number: body.to,
            offer_sdp: body.sdp,
            started_at: new Date().toISOString(),
          },
          { onConflict: 'call_id' },
        )
        .select('*')
        .single()

      if (insertErr) {
        return NextResponse.json({ error: insertErr.message }, { status: 500 })
      }
      return NextResponse.json({ call: callRow })
    }

    if (!body.call_id) {
      return NextResponse.json({ error: 'call_id is required' }, { status: 400 })
    }

    await respondToWhatsAppCall({
      phoneNumberId: config.phone_number_id,
      accessToken,
      callId: body.call_id,
      action: body.action,
      sdpAnswer: body.sdp,
    })

    const nextStatus =
      body.action === 'pre_accept'
        ? 'pre_accepted'
        : body.action === 'accept'
          ? 'connected'
          : body.action === 'reject'
            ? 'rejected'
            : 'ended'

    const patch: Record<string, unknown> = {
      status: nextStatus,
      handled_by: userId,
    }
    if (body.sdp && (body.action === 'pre_accept' || body.action === 'accept')) {
      patch.answer_sdp = body.sdp
    }
    if (body.action === 'reject' || body.action === 'terminate') {
      patch.ended_at = new Date().toISOString()
    }

    const { data: updated, error: updErr } = await supabase
      .from('whatsapp_calls')
      .update(patch)
      .eq('account_id', accountId)
      .eq('call_id', body.call_id)
      .select('*')
      .maybeSingle()

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 })
    }

    return NextResponse.json({ call: updated })
  } catch (err) {
    return toErrorResponse(err)
  }
}
