import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'

export async function POST(request: Request) {
  try {
    await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      bridge_url?: string
      secret?: string
      action?: 'health' | 'connect' | 'qr' | 'contacts' | 'groups' | 'logout' | 'check-whatsapp'
      phones?: string[]
    } | null

    const baseUrl = body?.bridge_url?.trim().replace(/\/$/, '') ?? ''
    const action = body?.action ?? 'health'
    if (!baseUrl) {
      return NextResponse.json(
        { error: 'bridge_url is required' },
        { status: 400 },
      )
    }

    if (!(await isDeliverableUrl(baseUrl))) {
      return NextResponse.json(
        {
          error:
            'Bridge URL must be a public HTTPS endpoint for server proxy. For localhost:3101, the browser connects directly.',
        },
        { status: 400 },
      )
    }

    const endpoint = `/${action}`
    const method =
      action === 'connect' || action === 'logout' || action === 'check-whatsapp'
        ? 'POST'
        : 'GET'

    const headers: Record<string, string> = {
      Accept: 'application/json',
    }
    if (body?.secret?.trim()) {
      headers['x-bridge-secret'] = body.secret.trim()
    }
    if (action === 'check-whatsapp') {
      headers['Content-Type'] = 'application/json'
    }

    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body:
        action === 'check-whatsapp'
          ? JSON.stringify({ phones: body?.phones ?? [] })
          : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(45_000),
    })
    const json = await res.json().catch(() => ({}))
    return NextResponse.json(json, { status: res.status })
  } catch (err) {
    return toErrorResponse(err)
  }
}
