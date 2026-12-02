import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'

/**
 * Redirect handler for Tracked Links (`Campaign Click Tracking` &
 * `Carousel Template Click Tracking PRO`).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params
  const urlObj = new URL(request.url)
  const contactId = urlObj.searchParams.get('c')

  const admin = supabaseAdmin()
  const { data: link, error } = await admin
    .from('tracked_links')
    .select('id, account_id, broadcast_id, target_url, clicks_count')
    .eq('short_code', code)
    .maybeSingle()

  if (error || !link || !link.target_url) {
    return NextResponse.json({ error: 'Link not found' }, { status: 404 })
  }

  let safeTarget: URL
  try {
    safeTarget = new URL(link.target_url)
    if (safeTarget.protocol !== 'http:' && safeTarget.protocol !== 'https:') {
      return NextResponse.json({ error: 'Invalid link protocol' }, { status: 400 })
    }
  } catch {
    return NextResponse.json({ error: 'Invalid target URL' }, { status: 400 })
  }

  // Record click best-effort
  try {
    await admin.from('tracked_link_clicks').insert({
      tracked_link_id: link.id,
      account_id: link.account_id,
      broadcast_id: link.broadcast_id,
      contact_id: contactId || null,
      user_agent: request.headers.get('user-agent')?.slice(0, 250) ?? null,
    })

    await admin
      .from('tracked_links')
      .update({ clicks_count: (link.clicks_count ?? 0) + 1 })
      .eq('id', link.id)

    if (link.broadcast_id) {
      const { data: bRow } = await admin
        .from('broadcasts')
        .select('clicks_count')
        .eq('id', link.broadcast_id)
        .maybeSingle()
      await admin
        .from('broadcasts')
        .update({ clicks_count: ((bRow?.clicks_count as number | undefined) ?? 0) + 1 })
        .eq('id', link.broadcast_id)

      if (contactId) {
        await admin
          .from('broadcast_recipients')
          .update({ clicked_at: new Date().toISOString() })
          .eq('broadcast_id', link.broadcast_id)
          .eq('contact_id', contactId)
          .is('clicked_at', null)
      }
    }
  } catch (err) {
    console.warn('[tracked-link] click record warning:', err)
  }

  return NextResponse.redirect(safeTarget.toString(), 302)
}
