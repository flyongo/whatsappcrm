import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  normalizeFallbackChannels,
  normalizeInstagramQuickflows,
} from '@/lib/settings/workspace-settings'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('accounts')
      .select('fallback_channels, instagram_quickflows')
      .eq('id', accountId)
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({
      fallback_channels: normalizeFallbackChannels(data?.fallback_channels),
      instagram_quickflows: normalizeInstagramQuickflows(data?.instagram_quickflows),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    if (body.fallback_channels !== undefined) {
      patch.fallback_channels = normalizeFallbackChannels(body.fallback_channels)
    }
    if (body.instagram_quickflows !== undefined) {
      patch.instagram_quickflows = normalizeInstagramQuickflows(body.instagram_quickflows)
    }

    const { data, error } = await supabase
      .from('accounts')
      .update(patch)
      .eq('id', accountId)
      .select('fallback_channels, instagram_quickflows')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({
      fallback_channels: normalizeFallbackChannels(data?.fallback_channels),
      instagram_quickflows: normalizeInstagramQuickflows(data?.instagram_quickflows),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
