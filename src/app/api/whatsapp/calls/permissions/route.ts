import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  getCallPermissions,
  sendCallPermissionRequest,
} from '@/lib/whatsapp/calling-api'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { searchParams } = new URL(request.url)
    const userWaId = searchParams.get('user_wa_id')?.trim()
    if (!userWaId) {
      return NextResponse.json({ error: 'user_wa_id is required' }, { status: 400 })
    }

    const { data: config } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!config?.phone_number_id || !config.access_token) {
      return NextResponse.json(
        { error: 'WhatsApp is not connected' },
        { status: 400 },
      )
    }

    const result = await getCallPermissions({
      phoneNumberId: config.phone_number_id,
      accessToken: decrypt(config.access_token),
      userWaId,
    })

    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      to?: string
      body_text?: string
      conversation_id?: string
    } | null

    if (!body?.to) {
      return NextResponse.json({ error: 'to is required' }, { status: 400 })
    }

    const { data: config } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!config?.phone_number_id || !config.access_token) {
      return NextResponse.json(
        { error: 'WhatsApp is not connected' },
        { status: 400 },
      )
    }

    const { messageId } = await sendCallPermissionRequest({
      phoneNumberId: config.phone_number_id,
      accessToken: decrypt(config.access_token),
      to: body.to,
      bodyText: body.body_text,
    })

    if (body.conversation_id) {
      await supabase.from('messages').insert({
        conversation_id: body.conversation_id,
        sender_type: 'agent',
        content_type: 'text',
        content_text:
          body.body_text?.trim() ||
          'Requested permission to call you on WhatsApp.',
        message_id: messageId || null,
        status: 'sent',
      })
    }

    return NextResponse.json({ message_id: messageId })
  } catch (err) {
    return toErrorResponse(err)
  }
}
