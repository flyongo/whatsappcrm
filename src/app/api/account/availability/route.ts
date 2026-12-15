import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET() {
  try {
    const { supabase, accountId, userId } = await requireRole('viewer')
    const { data } = await supabase
      .from('member_presence')
      .select('status, last_seen_at')
      .eq('account_id', accountId)
      .eq('user_id', userId)
      .maybeSingle()

    const staleMs = 10 * 60 * 1000
    const isStale =
      !data?.last_seen_at || Date.now() - Date.parse(data.last_seen_at) > staleMs
    const availability =
      isStale || (data?.status !== 'online' && data?.status !== 'away' && data?.status !== 'offline')
        ? 'online'
        : (data.status as string)

    return NextResponse.json({
      availability,
      last_seen_at: data?.last_seen_at ?? null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('viewer')
    const body = (await request.json().catch(() => null)) as { availability?: string } | null
    const next =
      body?.availability === 'away' || body?.availability === 'offline' || body?.availability === 'online'
        ? body.availability
        : 'online'

    const { error } = await supabase.from('member_presence').upsert(
      {
        account_id: accountId,
        user_id: userId,
        status: next,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'account_id,user_id' },
    )
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ availability: next })
  } catch (err) {
    return toErrorResponse(err)
  }
}
