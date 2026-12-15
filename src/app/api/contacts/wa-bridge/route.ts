import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'

function getCloudBridgeConfig() {
  const raw = (process.env.WA_BRIDGE_URL ?? '').trim().replace(/\/+$/, '')
  const url = raw.replace(/\/(health|qr|connect)$/i, '')
  const secret = (process.env.WA_BRIDGE_SECRET ?? '').trim()
  return { url, secret }
}

/**
 * GET /api/contacts/wa-bridge
 * Reports whether a managed 24/7 cloud bridge (WA_BRIDGE_URL) is configured
 * on the server and currently reachable for this account — without ever
 * exposing the internal bridge URL or secret to the browser.
 */
export async function GET() {
  try {
    const { accountId } = await requireRole('agent')
    const { url, secret } = getCloudBridgeConfig()
    if (!url) {
      return NextResponse.json({ configured: false, online: false })
    }
    if (url.includes('whatsappcrm-orpin.vercel.app')) {
      return NextResponse.json({
        configured: true,
        online: false,
        error:
          'WA_BRIDGE_URL points to the CRM website itself. It must point to your deployed scripts/wa-bridge container service.',
      })
    }
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'x-account-id': accountId,
      }
      if (secret) headers['x-bridge-secret'] = secret
      const res = await fetch(`${url}/health`, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
      const isBridgePayload = Boolean(res.ok && json && json.ok === true)
      return NextResponse.json({
        configured: true,
        online: isBridgePayload,
        statusCode: res.status,
        error: isBridgePayload
          ? null
          : res.status === 401
            ? 'WA_BRIDGE_SECRET mismatch (bridge returned 401).'
            : `Cloud bridge /health returned HTTP ${res.status}.`,
        ...(isBridgePayload && json ? json : {}),
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unreachable'
      return NextResponse.json({
        configured: true,
        online: false,
        error: `Cloud bridge unreachable: ${msg}`,
      })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      bridge_url?: string
      secret?: string
      action?: 'health' | 'connect' | 'qr' | 'contacts' | 'groups' | 'logout' | 'check-whatsapp'
      phones?: string[]
    } | null

    const cloud = getCloudBridgeConfig()
    const explicitUrl = body?.bridge_url?.trim().replace(/\/$/, '') ?? ''
    const useCloud = !explicitUrl || explicitUrl === 'cloud'
    const baseUrl = useCloud ? cloud.url : explicitUrl
    const action = body?.action ?? 'health'
    if (!baseUrl) {
      return NextResponse.json(
        { error: 'bridge_url is required (or configure WA_BRIDGE_URL on the server)' },
        { status: 400 },
      )
    }

    if (!useCloud && !(await isDeliverableUrl(baseUrl))) {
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
      'x-account-id': accountId,
    }
    const secretToSend = useCloud ? cloud.secret : body?.secret?.trim()
    if (secretToSend) {
      headers['x-bridge-secret'] = secretToSend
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
