import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn(async () => 'data:image/png;base64,synthetic') },
}))

vi.mock('@whiskeysockets/baileys', () => ({
  default: vi.fn(),
  Browsers: { macOS: (n: string) => [n] },
  DisconnectReason: { loggedOut: 401, badSession: 500, restartRequired: 515 },
  fetchLatestBaileysVersion: vi.fn(async () => ({ version: [2, 3000, 0] })),
  useMultiFileAuthState: vi.fn(async () => ({ state: {}, saveCreds: vi.fn() })),
}))

import {
  createBridgeApp,
  resolveAccountId,
  safeAuthDir,
  validateCloudSecret,
  verifyBridgeSecret,
} from './server.mjs'

async function startTestServer(opts: { cloud: boolean; secret: string; authRoot: string }) {
  const app = createBridgeApp(opts)
  await new Promise<void>((resolve) => {
    app.server.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = app.server.address() as { port: number }
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    app,
    close: () => new Promise<void>((resolve) => app.server.close(() => resolve())),
  }
}

describe('wa-bridge security hardening', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('requires a strong nonempty WA_BRIDGE_SECRET in cloud mode and fails closed', () => {
    expect(validateCloudSecret('', true).ok).toBe(false)
    expect(validateCloudSecret('short', true).ok).toBe(false)
    expect(validateCloudSecret('a-strong-secret-over-16-chars', true).ok).toBe(true)
    expect(validateCloudSecret('', false).ok).toBe(true)
  })

  it('rejects path traversal and invalid account IDs in cloud mode while preserving local fallback', () => {
    expect(resolveAccountId('', true)).toBeNull()
    expect(resolveAccountId('../etc/passwd', true)).toBeNull()
    expect(resolveAccountId('acct/../../root', true)).toBeNull()
    expect(resolveAccountId('acc_tenant_12345678', true)).toBe('acc_tenant_12345678')
    expect(resolveAccountId('', false)).toBe('default')

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bridge-path-'))
    tempDirs.push(root)
    expect(() => safeAuthDir(root, '../escape')).toThrow()
    expect(safeAuthDir(root, 'acc_tenant_12345678')).toBe(
      path.join(path.resolve(root), 'acc_tenant_12345678'),
    )
  })

  it('verifies bridge secrets in constant time', () => {
    expect(verifyBridgeSecret('my-secret-value-1234', 'my-secret-value-1234')).toBe(true)
    expect(verifyBridgeSecret('my-secret-value-1235', 'my-secret-value-1234')).toBe(false)
    expect(verifyBridgeSecret('', 'my-secret-value-1234')).toBe(false)
  })

  it('serves unauthenticated minimal /healthz without leaking QR/account data and blocks protected routes on missing/wrong secret', async () => {
    const authRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bridge-cloud-'))
    tempDirs.push(authRoot)
    const secret = 'synthetic-cloud-bridge-secret-2026'
    const srv = await startTestServer({ cloud: true, secret, authRoot })
    try {
      const healthz = await fetch(`${srv.baseUrl}/healthz`)
      expect(healthz.status).toBe(200)
      const hzBody = await healthz.json()
      expect(hzBody).toEqual({ ok: true, service: 'wa-bridge', version: '3.1.0' })
      expect(hzBody.qrDataUrl).toBeUndefined()
      expect(hzBody.accountId).toBeUndefined()
      expect(healthz.headers.get('access-control-allow-origin')).toBeNull()

      const noSecret = await fetch(`${srv.baseUrl}/qr`, {
        headers: { 'x-account-id': 'tenant_alpha_001' },
      })
      expect(noSecret.status).toBe(401)

      const wrongSecret = await fetch(`${srv.baseUrl}/contacts`, {
        headers: {
          'x-bridge-secret': 'wrong-secret',
          'x-account-id': 'tenant_alpha_001',
        },
      })
      expect(wrongSecret.status).toBe(401)

      const badAccount = await fetch(`${srv.baseUrl}/health`, {
        headers: {
          'x-bridge-secret': secret,
          'x-account-id': '../escape',
        },
      })
      expect(badAccount.status).toBe(400)
    } finally {
      await srv.close()
    }
  })

  it('isolates contacts and session state across synthetic accounts', async () => {
    const authRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bridge-tenant-'))
    tempDirs.push(authRoot)
    const secret = 'synthetic-cloud-bridge-secret-2026'
    const srv = await startTestServer({ cloud: true, secret, authRoot })
    try {
      const sA = srv.app.getSession('tenant_alpha_001')
      sA.contactStore.set('919999000001', { phone: '919999000001', name: 'Alpha Synthetic' })

      const sB = srv.app.getSession('tenant_beta_002')
      sB.contactStore.set('919999000002', { phone: '919999000002', name: 'Beta Synthetic' })

      const resA = await fetch(`${srv.baseUrl}/contacts`, {
        headers: { 'x-bridge-secret': secret, 'x-account-id': 'tenant_alpha_001' },
      })
      const bodyA = await resA.json()
      expect(bodyA.contacts).toEqual([{ phone: '919999000001', name: 'Alpha Synthetic' }])

      const resB = await fetch(`${srv.baseUrl}/contacts`, {
        headers: { 'x-bridge-secret': secret, 'x-account-id': 'tenant_beta_002' },
      })
      const bodyB = await resB.json()
      expect(bodyB.contacts).toEqual([{ phone: '919999000002', name: 'Beta Synthetic' }])
    } finally {
      await srv.close()
    }
  })

  it('preserves local Windows bridge CORS for localhost and CRM origin when not in cloud mode', async () => {
    const authRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bridge-local-'))
    tempDirs.push(authRoot)
    const srv = await startTestServer({ cloud: false, secret: '', authRoot })
    try {
      const res = await fetch(`${srv.baseUrl}/health`, {
        headers: { Origin: 'https://whatsappcrm-orpin.vercel.app' },
      })
      expect(res.status).toBe(200)
      expect(res.headers.get('access-control-allow-origin')).toBe(
        'https://whatsappcrm-orpin.vercel.app',
      )
      const body = await res.json()
      expect(body.accountId).toBe('default')
    } finally {
      await srv.close()
    }
  })
})
