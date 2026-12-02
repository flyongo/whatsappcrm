import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  getCallingSettings,
  updateCallingSettings,
  type WhatsAppCallingSettings,
} from '@/lib/whatsapp/calling-api'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('admin')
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

    const calling = await getCallingSettings({
      phoneNumberId: config.phone_number_id,
      accessToken: decrypt(config.access_token),
    })

    return NextResponse.json({ calling })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      calling?: WhatsAppCallingSettings
    } | null

    if (!body?.calling) {
      return NextResponse.json(
        { error: 'calling settings object is required' },
        { status: 400 },
      )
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

    const result = await updateCallingSettings({
      phoneNumberId: config.phone_number_id,
      accessToken: decrypt(config.access_token),
      calling: body.calling,
    })

    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
