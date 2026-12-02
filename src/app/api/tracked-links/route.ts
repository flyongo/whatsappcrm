import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const broadcastId = new URL(request.url).searchParams.get('broadcast_id')
    let query = supabase
      .from('tracked_links')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(100)
    if (broadcastId) query = query.eq('broadcast_id', broadcastId)
    const { data, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ links: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      target_url?: string
      broadcast_id?: string | null
      label?: string | null
      card_index?: number | null
    } | null

    const rawUrl = body?.target_url?.trim() ?? ''
    if (!rawUrl) {
      return NextResponse.json({ error: 'target_url is required' }, { status: 400 })
    }
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Protocol must be http or https')
      }
    } catch {
      return NextResponse.json({ error: 'Valid https:// target_url required' }, { status: 400 })
    }

    const shortCode = crypto.randomBytes(5).toString('base64url')
    const { data, error } = await supabase
      .from('tracked_links')
      .insert({
        account_id: accountId,
        broadcast_id: body?.broadcast_id || null,
        short_code: shortCode,
        target_url: parsed.toString(),
        label: body?.label?.trim() || null,
        card_index: typeof body?.card_index === 'number' ? body.card_index : null,
      })
      .select()
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ link: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
