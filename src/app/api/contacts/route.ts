import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const url = new URL(request.url)
    const rawLimit = Number(url.searchParams.get('limit') || 100)
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 250) : 100
    const q = url.searchParams.get('q')?.trim()

    let query = supabase
      .from('contacts')
      .select('id, name, phone, email, lead_stage')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (q) {
      query = query.or(`name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%`)
    }

    const { data, error } = await query
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ contacts: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}
