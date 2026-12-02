import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { sendTextMessage } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('voice_ai_logs')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(100)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ logs: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const callerPhone = String(body.caller_phone || '').trim()
    if (!callerPhone) return NextResponse.json({ error: 'caller_phone required' }, { status: 400 })

    let whatsappSummarySent = false
    if (body.send_whatsapp_summary) {
      const { data: cfg } = await supabase
        .from('whatsapp_config')
        .select('phone_number_id, access_token')
        .eq('account_id', accountId)
        .maybeSingle()
      if (cfg?.phone_number_id && cfg?.access_token) {
        const text = `Namaste${body.caller_name ? ` ${body.caller_name}` : ''}! Thanks for calling us. Summary: ${body.ai_summary || 'Missed call logged.'}${body.callback_date ? ` Callback scheduled for ${body.callback_date} ${body.callback_time || ''}.` : ''}`
        await sendTextMessage({
          phoneNumberId: cfg.phone_number_id,
          accessToken: decrypt(cfg.access_token),
          to: callerPhone.replace(/[^\d+]/g, ''),
          text,
        })
          .then(() => {
            whatsappSummarySent = true
          })
          .catch(() => {})
      }
    }

    const { data, error } = await supabase
      .from('voice_ai_logs')
      .insert({
        account_id: accountId,
        contact_id: body.contact_id ? String(body.contact_id) : null,
        caller_name: typeof body.caller_name === 'string' ? body.caller_name.trim() || null : null,
        caller_phone: callerPhone,
        call_type: body.call_type || 'answered_ai',
        spam_score: Math.min(1, Math.max(0, Number(body.spam_score) || 0)),
        ai_summary: typeof body.ai_summary === 'string' ? body.ai_summary.trim() || null : null,
        callback_date: typeof body.callback_date === 'string' ? body.callback_date.trim() || null : null,
        callback_time: typeof body.callback_time === 'string' ? body.callback_time.trim() || null : null,
        notes: typeof body.notes === 'string' ? body.notes.trim() || null : null,
        whatsapp_summary_sent: whatsappSummarySent,
      })
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ log: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
