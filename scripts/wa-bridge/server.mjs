import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

const BRIDGE_VERSION = '3.1.0';
const MIN_CLOUD_SECRET_LEN = 16;
const ACCOUNT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const LOCAL_ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://whatsappcrm-orpin.vercel.app',
]);

export function isCloudMode(env = process.env) {
  return (
    env.WA_BRIDGE_CLOUD === 'true' ||
    env.RENDER === 'true' ||
    env.NODE_ENV === 'production'
  );
}

export function validateCloudSecret(secret, cloud) {
  if (!cloud) return { ok: true };
  if (typeof secret !== 'string' || secret.trim().length < MIN_CLOUD_SECRET_LEN) {
    return {
      ok: false,
      error: `WA_BRIDGE_SECRET must be at least ${MIN_CLOUD_SECRET_LEN} characters in cloud mode.`,
    };
  }
  return { ok: true };
}

export function verifyBridgeSecret(provided, expected) {
  if (!expected) return true;
  if (typeof provided !== 'string' || provided.length === 0) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveAccountId(rawHeader, cloud) {
  if (typeof rawHeader !== 'string' || rawHeader.trim() === '') {
    return cloud ? null : 'default';
  }
  const trimmed = rawHeader.trim();
  if (!ACCOUNT_ID_RE.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function safeAuthDir(authRoot, accountId) {
  const root = path.resolve(authRoot);
  const target = path.resolve(root, accountId);
  if (!target.startsWith(root + path.sep)) {
    throw new Error('Unsafe account auth path');
  }
  return target;
}

function jidToPhone(jid) {
  if (!jid || typeof jid !== 'string') return '';
  if (jid.endsWith('@lid')) return '';
  const base = jid.split('@')[0].split(':')[0];
  return base.replace(/\D/g, '');
}

function extractPhone(item) {
  return jidToPhone(item?.phoneNumber) || jidToPhone(item?.jid) || jidToPhone(item?.id);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 64_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function createBridgeApp(options = {}) {
  const cloud = options.cloud ?? isCloudMode();
  const secret = (options.secret ?? process.env.WA_BRIDGE_SECRET ?? '').trim();
  const authRoot = path.resolve(
    options.authRoot ?? path.resolve(process.cwd(), 'wa-bridge-auth'),
  );
  const allowedOrigin = (options.allowedOrigin ?? process.env.WA_BRIDGE_ALLOWED_ORIGIN ?? '').trim();

  /**
   * Multi-tenant session store: each CRM accountId gets its own isolated
   * Baileys socket, QR state, contact cache, group cache, and auth directory.
   */
  const sessions = new Map();

  function getSession(accountId) {
    let s = sessions.get(accountId);
    if (!s) {
      s = {
        accountId,
        authDir: safeAuthDir(authRoot, accountId),
        sock: null,
        status: 'disconnected', // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
        latestQrDataUrl: null,
        lastError: null,
        reconnectAttempts: 0,
        manualLogout: false,
        pendingCredsSave: Promise.resolve(),
        cachedGroups: null,
        cachedGroupsAt: 0,
        contactStore: new Map(),
      };
      sessions.set(accountId, s);
    }
    return s;
  }

  function corsHeadersFor(req) {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const headers = {};
    if (cloud) {
      if (allowedOrigin && origin === allowedOrigin) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Vary'] = 'Origin';
      }
    } else if (
      origin &&
      (LOCAL_ALLOWED_ORIGINS.has(origin) || origin.startsWith('http://localhost:'))
    ) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
      headers['Access-Control-Allow-Private-Network'] = 'true';
    }
    if (headers['Access-Control-Allow-Origin']) {
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, x-bridge-secret, x-account-id';
    }
    return headers;
  }

  function sendJson(req, res, code, body) {
    res.writeHead(code, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeadersFor(req),
    });
    res.end(JSON.stringify(body));
  }

  function clearAuthDir(session) {
    if (fs.existsSync(session.authDir)) {
      fs.rmSync(session.authDir, { recursive: true, force: true });
    }
  }

  async function startSocket(session, { isReconnect = false } = {}) {
    if (
      !isReconnect &&
      session.sock &&
      (session.status === 'connecting' ||
        session.status === 'qr_ready' ||
        session.status === 'connected')
    ) {
      return;
    }

    session.manualLogout = false;
    if (!isReconnect) {
      session.reconnectAttempts = 0;
      session.lastError = null;
    }
    session.status = 'connecting';
    session.latestQrDataUrl = null;

    fs.mkdirSync(session.authDir, { recursive: true });
    await session.pendingCredsSave.catch(() => {});
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Baileys auth helper, not a React hook
    const { state, saveCreds } = await useMultiFileAuthState(session.authDir);
    const { version } = await fetchLatestBaileysVersion();

    // Strictly read-only, low-footprint WhatsApp Web session:
    // - syncFullHistory: false avoids downloading gigabytes of old chat history
    // - markOnlineOnConnect: false keeps the phone offline/quiet
    const sock = makeWASocket({
      version,
      auth: state,
      browser: Browsers.macOS('Chrome'),
      printQRInTerminal: !cloud && session.accountId === 'default',
      syncFullHistory: false,
      markOnlineOnConnect: false,
      connectTimeoutMs: 60_000,
      keepAliveIntervalMs: 30_000,
    });
    session.sock = sock;

    sock.ev.on('creds.update', () => {
      session.pendingCredsSave = session.pendingCredsSave
        .then(() => saveCreds())
        .catch(() => {});
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const c of contacts) {
        const phone = extractPhone(c);
        if (phone.length >= 7) {
          session.contactStore.set(phone, {
            phone,
            name: c.name || c.notify || c.verifiedName || phone,
          });
        }
      }
    });

    sock.ev.on('contacts.update', (updates) => {
      for (const c of updates) {
        const phone = extractPhone(c);
        if (phone.length >= 7 && (c.name || c.notify)) {
          const prev = session.contactStore.get(phone);
          session.contactStore.set(phone, {
            phone,
            name: c.name || c.notify || prev?.name || phone,
          });
        }
      }
    });

    sock.ev.on('messaging-history.set', ({ contacts }) => {
      for (const c of contacts || []) {
        const phone = extractPhone(c);
        if (phone.length >= 7) {
          session.contactStore.set(phone, {
            phone,
            name: c.name || c.notify || phone,
          });
        }
      }
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        session.status = 'qr_ready';
        session.lastError = null;
        session.latestQrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
      }
      if (connection === 'open') {
        session.status = 'connected';
        session.latestQrDataUrl = null;
        session.lastError = null;
        session.reconnectAttempts = 0;
        console.log(
          `[wa-bridge][${session.accountId}] Connected (read-only safe mode) as`,
          sock?.user?.id,
        );
      } else if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        const reasonMsg =
          lastDisconnect?.error?.message || `Connection closed (${code || 'unknown'})`;
        session.sock = null;
        session.latestQrDataUrl = null;

        if (session.manualLogout) {
          session.status = 'disconnected';
          return;
        }

        const isBadSession =
          code === DisconnectReason.loggedOut ||
          code === DisconnectReason.badSession ||
          code === 401 ||
          code === 403 ||
          code === 405;

        if (isBadSession) {
          clearAuthDir(session);
          session.status = 'disconnected';
          session.lastError = `Session rejected (${code}). Click Generate QR to pair freshly.`;
          return;
        }

        const isRestart =
          code === DisconnectReason.restartRequired || code === 515;
        if (isRestart || session.reconnectAttempts < 8) {
          session.reconnectAttempts += 1;
          session.status = 'connecting';
          const delayMs = isRestart
            ? 500
            : Math.min(30_000, 1500 * session.reconnectAttempts);
          console.log(
            `[wa-bridge][${session.accountId}] Reconnecting after code=${code} (attempt ${session.reconnectAttempts})...`,
          );
          await session.pendingCredsSave.catch(() => {});
          setTimeout(() => {
            void startSocket(session, { isReconnect: true }).catch((err) => {
              session.status = 'disconnected';
              session.lastError = err instanceof Error ? err.message : 'Reconnect failed';
            });
          }, delayMs);
          return;
        }

        session.status = 'disconnected';
        session.lastError = reasonMsg;
      }
    });
  }

  function restoreExistingSessions() {
    if (!fs.existsSync(authRoot)) return;
    const entries = fs.readdirSync(authRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!ACCOUNT_ID_RE.test(entry.name) && (cloud || entry.name !== 'default')) continue;
      const credsPath = path.join(safeAuthDir(authRoot, entry.name), 'creds.json');
      if (fs.existsSync(credsPath)) {
        const session = getSession(entry.name);
        console.log(`[wa-bridge] Auto-restoring 24/7 session for account=${session.accountId}`);
        void startSocket(session, { isReconnect: true }).catch((err) => {
          session.status = 'disconnected';
          session.lastError = err instanceof Error ? err.message : 'Restore failed';
        });
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeadersFor(req));
      res.end();
      return;
    }

    const url = (req.url || '/').split('?')[0];

    // Minimal unauthenticated liveness endpoint for Render / load balancers.
    // Exposes zero account, QR, or session state.
    if ((url === '/healthz' || url === '/') && req.method === 'GET') {
      sendJson(req, res, 200, {
        ok: true,
        service: 'wa-bridge',
        version: BRIDGE_VERSION,
      });
      return;
    }

    const secretCheck = validateCloudSecret(secret, cloud);
    if (!secretCheck.ok) {
      sendJson(req, res, 503, { error: secretCheck.error });
      return;
    }

    if (!verifyBridgeSecret(req.headers['x-bridge-secret'], secret)) {
      sendJson(req, res, 401, { error: 'Invalid x-bridge-secret' });
      return;
    }

    const accountId = resolveAccountId(req.headers['x-account-id'], cloud);
    if (!accountId) {
      sendJson(req, res, 400, {
        error: 'Valid x-account-id header is required in cloud mode.',
      });
      return;
    }

    const session = getSession(accountId);

    try {
      if (url === '/health' && req.method === 'GET') {
        sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: BRIDGE_VERSION,
          multiTenant: true,
          accountId: session.accountId,
          status: session.status,
          me: session.sock?.user
            ? { id: session.sock.user.id, name: session.sock.user.name }
            : null,
          contactsCount: session.contactStore.size,
          error: session.lastError,
          safeMode: 'read-only',
        });
        return;
      }

      if (url === '/qr' && req.method === 'GET') {
        sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: BRIDGE_VERSION,
          accountId: session.accountId,
          status: session.status,
          qrDataUrl: session.latestQrDataUrl,
          me: session.sock?.user
            ? { id: session.sock.user.id, name: session.sock.user.name }
            : null,
          error: session.lastError,
        });
        return;
      }

      if (url === '/connect' && req.method === 'POST') {
        await startSocket(session);
        const deadline = Date.now() + 3500;
        while (
          !session.latestQrDataUrl &&
          session.status === 'connecting' &&
          Date.now() < deadline
        ) {
          await new Promise((r) => setTimeout(r, 200));
        }
        sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: BRIDGE_VERSION,
          accountId: session.accountId,
          status: session.status,
          qrDataUrl: session.latestQrDataUrl,
          me: session.sock?.user
            ? { id: session.sock.user.id, name: session.sock.user.name }
            : null,
          error: session.lastError,
        });
        return;
      }

      if (url === '/pair-code' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const digits = String(body.phone || '').replace(/\D/g, '');
        if (digits.length < 10) {
          sendJson(req, res, 400, {
            error: 'Enter full phone number with country code (e.g. 919876543210)',
          });
          return;
        }
        await startSocket(session);
        const deadline = Date.now() + 4000;
        while (!session.sock && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 200));
        }
        if (!session.sock) {
          sendJson(req, res, 500, { error: 'Socket not ready yet. Try again.' });
          return;
        }
        const code = await session.sock.requestPairingCode(digits);
        sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: BRIDGE_VERSION,
          pairingCode: code,
          status: session.status,
        });
        return;
      }

      if (url === '/contacts' && req.method === 'GET') {
        sendJson(req, res, 200, {
          ok: true,
          contacts: Array.from(session.contactStore.values()),
        });
        return;
      }

      if (url === '/groups' && req.method === 'GET') {
        if (!session.sock || session.status !== 'connected') {
          sendJson(req, res, 400, { error: 'WhatsApp is not connected yet. Scan QR first.' });
          return;
        }
        if (session.cachedGroups && Date.now() - session.cachedGroupsAt < 60_000) {
          sendJson(req, res, 200, { ok: true, groups: session.cachedGroups, cached: true });
          return;
        }
        const rawGroups = await session.sock.groupFetchAllParticipating();
        const groups = Object.values(rawGroups || {}).map((g) => ({
          id: g.id,
          subject: g.subject || 'Unnamed Group',
          size: g.participants?.length || 0,
          participants: (g.participants || [])
            .map((p) => {
              const phone = extractPhone(p);
              const cached = session.contactStore.get(phone);
              return {
                phone,
                name: cached?.name || phone,
                isAdmin: Boolean(p.admin),
              };
            })
            .filter((p) => p.phone.length >= 7),
        }));
        session.cachedGroups = groups;
        session.cachedGroupsAt = Date.now();
        sendJson(req, res, 200, { ok: true, groups });
        return;
      }

      if (url === '/check-whatsapp' && req.method === 'POST') {
        if (!session.sock || session.status !== 'connected') {
          sendJson(req, res, 400, {
            error:
              'WhatsApp QR bridge is not connected. Scan QR first to verify WhatsApp numbers.',
          });
          return;
        }
        const body = await readJsonBody(req);
        const rawPhones = Array.isArray(body.phones) ? body.phones : [];
        const uniqueDigits = [
          ...new Set(
            rawPhones
              .map((p) => String(p || '').replace(/\D/g, ''))
              .filter((d) => d.length >= 7 && d.length <= 15),
          ),
        ].slice(0, 500);

        const results = {};
        const toQuery = [];
        for (const d of uniqueDigits) {
          if (session.contactStore.has(d)) {
            results[d] = true;
          } else {
            toQuery.push(d);
          }
        }

        for (let i = 0; i < toQuery.length; i += 25) {
          const chunk = toQuery.slice(i, i + 25);
          const jids = chunk.map((d) => `${d}@s.whatsapp.net`);
          try {
            const waRes = await session.sock.onWhatsApp(...jids);
            const foundSet = new Set();
            for (const entry of waRes || []) {
              if (entry?.exists) {
                const clean = jidToPhone(entry.jid);
                if (clean) foundSet.add(clean);
              }
            }
            for (const d of chunk) {
              results[d] = foundSet.has(d);
            }
          } catch {
            for (const d of chunk) {
              results[d] = false;
            }
          }
          if (i + 25 < toQuery.length) {
            await new Promise((r) => setTimeout(r, 300));
          }
        }

        const verifiedPhones = uniqueDigits.filter((d) => results[d] === true);
        const nonWhatsappPhones = uniqueDigits.filter((d) => results[d] !== true);
        sendJson(req, res, 200, {
          ok: true,
          results,
          verifiedPhones,
          nonWhatsappPhones,
        });
        return;
      }

      if (url === '/logout' && req.method === 'POST') {
        session.manualLogout = true;
        try {
          await session.sock?.logout();
        } catch {
          // ignore
        }
        session.sock = null;
        session.status = 'disconnected';
        session.latestQrDataUrl = null;
        session.lastError = null;
        session.cachedGroups = null;
        session.cachedGroupsAt = 0;
        session.contactStore.clear();
        clearAuthDir(session);
        sendJson(req, res, 200, { ok: true, status: session.status });
        return;
      }

      sendJson(req, res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(req, res, 500, {
        error: err instanceof Error ? err.message : 'Bridge error',
      });
    }
  });

  return { server, sessions, getSession, restoreExistingSessions };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  const cloud = isCloudMode();
  const secret = (process.env.WA_BRIDGE_SECRET ?? '').trim();
  const check = validateCloudSecret(secret, cloud);
  if (!check.ok) {
    console.error(`[wa-bridge] FATAL: ${check.error}`);
    process.exit(1);
  }
  const PORT = Number(process.env.PORT || 3101);
  const { server, restoreExistingSessions } = createBridgeApp({ cloud, secret });
  server.listen(PORT, () => {
    console.log(
      `[flyongo-wa-bridge v${BRIDGE_VERSION}] ${cloud ? 'Cloud Multi-Tenant' : 'Local'} Safe-Sync Bridge listening on port ${PORT}`,
    );
    restoreExistingSessions();
  });
}
