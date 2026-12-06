import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadActiveAiPool } from '@/lib/ai/config'

/**
 * POST /api/ai/coarena-feedback
 *
 * Forwards reply ratings (`thumbs_up` / `thumbs_down`) to Coarena's
 * `POST https://coarena.ai/api/v1/feedback` endpoint using the workspace's
 * configured Coarena API key.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      model?: string
      rating?: 'up' | 'down' | number
      prompt?: string
      reply?: string
      comment?: string
    } | null

    if (!body || !body.rating) {
      return NextResponse.json({ error: 'Rating is required' }, { status: 400 })
    }

    const pool = await loadActiveAiPool(supabase, accountId)
    const coarenaEntry = pool.find((p) =>
      (p.config.baseUrl ?? '').toLowerCase().includes('coarena.ai'),
    )
    if (!coarenaEntry?.config.apiKey) {
      return NextResponse.json(
        { error: 'Coarena AI API key is not configured for this workspace' },
        { status: 400 },
      )
    }

    const ratingValue =
      body.rating === 'up' || body.rating === 1 ? 'positive' : 'negative'

    const res = await fetch('https://coarena.ai/api/v1/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${coarenaEntry.config.apiKey}`,
      },
      body: JSON.stringify({
        model: body.model || coarenaEntry.config.model,
        rating: ratingValue,
        prompt: body.prompt,
        response: body.reply,
        comment: body.comment,
      }),
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message || data?.error || `Coarena feedback HTTP ${res.status}` },
        { status: res.status },
      )
    }

    return NextResponse.json({ ok: true, data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
