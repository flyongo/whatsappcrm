import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

const PORT = Number(process.env.PORT || 3101);
const SECRET = process.env.WA_BRIDGE_SECRET || '';
const BRIDGE_VERSION = '3.0.0';
const AUTH_ROOT = path.resolve(process.cwd(), 'wa-bridge-auth');

/**
 * Multi-tenant session store: each CRM accountId gets its own isolated
 * Baileys socket, QR state, contact cache, group cache, and auth directory.
 * Defaults to "default" when x-account-id is omitted (local single-user mode).
 */
const sessions = new Map();

function sanitizeAccountId(raw) {
  if (typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.length > 0 && cleaned.length <= 64 ? cleaned : 'default';
}

function getSession(accountId) {
  const id = sanitizeAccountId(accountId);
  let s = sessions.get(id);
  if (!s) {
    s = {
      accountId: id,
      authDir: path.join(AUTH_ROOT, id),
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
    sessions.set(id, s);
  }
  return s;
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

function sendJson(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-bridge-secret, x-account-id',
    'Access-Control-Allow-Private-Network': 'true',
  });
  res.end(JSON.stringify(body));
}

function clearAuthDir(session) {
  if (fs.existsSync(session.authDir)) {
    fs.rmSync(session.authDir, { recursive: true, force: true });
  }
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
    printQRInTerminal: session.accountId === 'default',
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

      // WhatsApp Multi-Device closes with 515 (restartRequired) right after QR scan,
      // or transient network drops in 24/7 cloud mode. Reconnect with backoff.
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
  if (!fs.existsSync(AUTH_ROOT)) return;
  const entries = fs.readdirSync(AUTH_ROOT, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const credsPath = path.join(AUTH_ROOT, entry.name, 'creds.json');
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
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-bridge-secret, x-account-id',
      'Access-Control-Allow-Private-Network': 'true',
    });
    res.end();
    return;
  }

  if (SECRET && req.headers['x-bridge-secret'] !== SECRET) {
    sendJson(res, 401, { error: 'Invalid x-bridge-secret' });
    return;
  }

  const url = (req.url || '/').split('?')[0];
  const session = getSession(req.headers['x-account-id']);

  try {
    if (url === '/' || url === '/health' || url === '/qr') {
      sendJson(res, 200, {
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        multiTenant: true,
        accountId: session.accountId,
        status: session.status,
        qrDataUrl: session.latestQrDataUrl,
        me: session.sock?.user
          ? { id: session.sock.user.id, name: session.sock.user.name }
          : null,
        contactsCount: session.contactStore.size,
        activeSessions: sessions.size,
        error: session.lastError,
        safeMode: 'read-only',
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
      sendJson(res, 200, {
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
        sendJson(res, 400, {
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
        sendJson(res, 500, { error: 'Socket not ready yet. Try again.' });
        return;
      }
      const code = await session.sock.requestPairingCode(digits);
      sendJson(res, 200, {
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        pairingCode: code,
        status: session.status,
      });
      return;
    }

    if (url === '/contacts') {
      sendJson(res, 200, {
        ok: true,
        contacts: Array.from(session.contactStore.values()),
      });
      return;
    }

    if (url === '/groups') {
      if (!session.sock || session.status !== 'connected') {
        sendJson(res, 400, { error: 'WhatsApp is not connected yet. Scan QR first.' });
        return;
      }
      if (session.cachedGroups && Date.now() - session.cachedGroupsAt < 60_000) {
        sendJson(res, 200, { ok: true, groups: session.cachedGroups, cached: true });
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
      sendJson(res, 200, { ok: true, groups });
      return;
    }

    if (url === '/check-whatsapp' && req.method === 'POST') {
      if (!session.sock || session.status !== 'connected') {
        sendJson(res, 400, {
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

      // Rate-limited chunks of 25 with 300ms delay for anti-ban safety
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
      sendJson(res, 200, {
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
      sendJson(res, 200, { ok: true, status: session.status });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Bridge error',
    });
  }
});

server.listen(PORT, () => {
  console.log(
    `[flyongo-wa-bridge v${BRIDGE_VERSION}] Multi-tenant 24/7 Safe-Sync Bridge (Baileys 7) listening on http://localhost:${PORT}`,
  );
  restoreExistingSessions();
});
