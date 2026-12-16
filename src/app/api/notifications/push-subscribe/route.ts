import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  getOrCreateVapidKeys,
  sendWebPushToAccount,
} from '@/lib/notifications/web-push-server'

export async function GET() {
  try {
    const { supabase, accountId, userId } = await requireRole('viewer')
    const [vapid, subsRes] = await Promise.all([
      getOrCreateVapidKeys(),
      supabase
        .from('web_push_subscriptions')
        .select('id, endpoint, sound_enabled')
        .eq('account_id', accountId)
        .eq('user_id', userId),
    ])

    return NextResponse.json({
      publicKey: vapid.publicKey,
      count: subsRes.data?.length ?? 0,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('viewer')
    const body = (await request.json().catch(() => null)) as {
      endpoint?: string
      keys?: { p256dh?: string; auth?: string }
      soundEnabled?: boolean
      userAgent?: string
      test?: boolean
    } | null

    if (body?.test) {
      const result = await sendWebPushToAccount({
        accountId,
        title: 'CRM Background Push Active',
        body: 'You will receive customer messages & call alerts even when the browser is closed.',
        url: '/inbox',
        tag: 'wacrm-push-test',
      })
      return NextResponse.json({ ok: true, ...result })
    }

    const endpoint = body?.endpoint?.trim()
    const p256dh = body?.keys?.p256dh?.trim()
    const auth = body?.keys?.auth?.trim()
    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json(
        { error: 'Invalid PushSubscription payload' },
        { status: 400 },
      )
    }

    const { error } = await supabase.from('web_push_subscriptions').upsert(
      {
        account_id: accountId,
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        sound_enabled: body?.soundEnabled !== false,
        user_agent: body?.userAgent?.slice(0, 240) || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' },
    )

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('viewer')
    const body = (await request.json().catch(() => null)) as {
      soundEnabled?: boolean
    } | null
    if (typeof body?.soundEnabled !== 'boolean') {
      return NextResponse.json({ error: 'soundEnabled boolean required' }, { status: 400 })
    }

    const { error } = await supabase
      .from('web_push_subscriptions')
      .update({
        sound_enabled: body.soundEnabled,
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', accountId)
      .eq('user_id', userId)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('viewer')
    const body = (await request.json().catch(() => null)) as {
      endpoint?: string
    } | null

    let query = supabase
      .from('web_push_subscriptions')
      .delete()
      .eq('account_id', accountId)
      .eq('user_id', userId)

    if (body?.endpoint) {
      query = query.eq('endpoint', body.endpoint)
    }

    const { error } = await query
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
