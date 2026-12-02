import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { runLiveWebSearch } from '@/lib/connectors/search-providers'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      query?: string
      url?: string
    } | null

    const query = body?.query?.trim()
    if (!query && !body?.url) {
      return NextResponse.json({ error: 'query or url is required' }, { status: 400 })
    }

    const res = await runLiveWebSearch(
      supabase,
      accountId,
      query || body?.url || '',
      body?.url,
    )
    return NextResponse.json(res)
  } catch (err) {
    return toErrorResponse(err)
  }
}
