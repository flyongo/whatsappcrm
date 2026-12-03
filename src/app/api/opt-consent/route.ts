import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { maskPhoneNumber, normalizeChatSettings, shouldMaskPhones } from '@/lib/settings/workspace-settings'
import type { OptConsentEvent } from '@/types'

export async function GET(request: Request) {
  try {
    const { supabase, accountId, role } = await requireRole('viewer')
    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action')
    const from = searchParams.get('from')
    const to = searchParams.get('to')
    const format = searchParams.get('format')

    const { data: acct } = await supabase
      .from('accounts')
      .select('chat_settings')
      .eq('id', accountId)
      .maybeSingle()
    const mask = shouldMaskPhones(role, normalizeChatSettings(acct?.chat_settings))

    let query = supabase
      .from('opt_consent_events')
      .select('id, contact_id, phone, contact_name, action, keyword, source, created_at')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(500)

    if (action === 'opt_in' || action === 'opt_out') {
      query = query.eq('action', action)
    }
    if (from) {
      query = query.gte('created_at', new Date(from).toISOString())
    }
    if (to) {
      const end = new Date(to)
      end.setHours(23, 59, 59, 999)
      query = query.lte('created_at', end.toISOString())
    }

    const { data, error } = await query
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const events = ((data ?? []) as OptConsentEvent[]).map((ev) => ({
      ...ev,
      phone: mask ? maskPhoneNumber(ev.phone, true) : ev.phone,
    }))

    if (format === 'csv') {
      const header = ['Date', 'Contact Name', 'Phone', 'Action', 'Keyword', 'Source']
      const rows = events.map((ev) => [
        ev.created_at,
        ev.contact_name ?? '',
        ev.phone,
        ev.action,
        ev.keyword ?? '',
        ev.source,
      ])
      const escape = (v: string) => `"${String(v).replace(/"/g, '""')}"`
      const csv = `\uFEFF${[header, ...rows].map((r) => r.map(escape).join(',')).join('\n')}`
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="optin-optout-report-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      })
    }

    return NextResponse.json({ events })
  } catch (err) {
    return toErrorResponse(err)
  }
}
