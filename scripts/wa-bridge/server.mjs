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
const AUTH_DIR = path.resolve(process.cwd(), 'wa-bridge-auth');

let sock = null;
let status = 'disconnected'; // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
let latestQrDataUrl = null;
let lastError = null;
let reconnectAttempts = 0;
let manualLogout = false;
let cachedGroups = null;
let cachedGroupsAt = 0;
const contactStore = new Map(); // phone -> { phone, name }

function jidToPhone(jid) {
  if (!jid || typeof jid !== 'string') return '';
  const base = jid.split('@')[0].split(':')[0];
  return base.replace(/\D/g, '');
}

function sendJson(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-bridge-secret',
    'Access-Control-Allow-Private-Network': 'true',
  });
  res.end(JSON.stringify(body));
}

function clearAuthDir() {
  if (fs.existsSync(AUTH_DIR)) {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  }
}

async function startSocket({ isReconnect = false } = {}) {
  if (
    !isReconnect &&
    sock &&
    (status === 'connecting' || status === 'qr_ready' || status === 'connected')
  ) {
    return;
  }

  manualLogout = false;
  if (!isReconnect) {
    reconnectAttempts = 0;
    lastError = null;
  }
  status = 'connecting';
  latestQrDataUrl = null;

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  // Strictly read-only, low-footprint WhatsApp Web session:
  // - syncFullHistory: false avoids downloading gigabytes of old chat history
  // - markOnlineOnConnect: false keeps the personal phone offline/quiet
  sock = makeWASocket({
    version,
    auth: state,
    browser: Browsers.macOS('Chrome'),
    printQRInTerminal: true,
    syncFullHistory: false,
    markOnlineOnConnect: false,
    connectTimeoutMs: 60_000,
    keepAliveIntervalMs: 30_000,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('contacts.upsert', (contacts) => {
    for (const c of contacts) {
      const phone = jidToPhone(c.id);
      if (phone.length >= 7) {
        contactStore.set(phone, {
          phone,
          name: c.name || c.notify || c.verifiedName || phone,
        });
      }
    }
  });

  sock.ev.on('contacts.update', (updates) => {
    for (const c of updates) {
      const phone = jidToPhone(c.id);
      if (phone.length >= 7 && (c.name || c.notify)) {
        const prev = contactStore.get(phone);
        contactStore.set(phone, {
          phone,
          name: c.name || c.notify || prev?.name || phone,
        });
      }
    }
  });

  sock.ev.on('messaging-history.set', ({ contacts }) => {
    for (const c of contacts || []) {
      const phone = jidToPhone(c.id);
      if (phone.length >= 7) {
        contactStore.set(phone, {
          phone,
          name: c.name || c.notify || phone,
        });
      }
    }
  });

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      status = 'qr_ready';
      lastError = null;
      latestQrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
    }
    if (connection === 'open') {
      status = 'connected';
      latestQrDataUrl = null;
      lastError = null;
      reconnectAttempts = 0;
      console.log('[wa-bridge] Connected (read-only safe mode) as', sock?.user?.id);
    } else if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const reasonMsg = lastDisconnect?.error?.message || `Connection closed (${code || 'unknown'})`;
      sock = null;
      latestQrDataUrl = null;

      if (manualLogout) {
        status = 'disconnected';
        return;
      }

      const isBadSession =
        code === DisconnectReason.loggedOut ||
        code === DisconnectReason.badSession ||
        code === 401 ||
        code === 403 ||
        code === 405;

      if (isBadSession) {
        clearAuthDir();
        status = 'disconnected';
        lastError = `Session rejected (${code}). Click Generate QR to pair freshly.`;
        return;
      }

      // WhatsApp Multi-Device ALWAYS closes with 515 (restartRequired) right after
      // scanning the QR code on the phone. We MUST immediately reconnect with saved creds!
      const shouldReconnect =
        code === DisconnectReason.restartRequired ||
        code === 515 ||
        reconnectAttempts < 5;

      if (shouldReconnect && reconnectAttempts < 6) {
        reconnectAttempts += 1;
        status = 'connecting';
        console.log(
          `[wa-bridge] Reconnecting after code=${code} (attempt ${reconnectAttempts})...`,
        );
        setTimeout(() => {
          void startSocket({ isReconnect: true }).catch((err) => {
            status = 'disconnected';
            lastError = err instanceof Error ? err.message : 'Reconnect failed';
          });
        }, code === 515 || code === DisconnectReason.restartRequired ? 400 : 1500);
        return;
      }

      status = 'disconnected';
      lastError = reasonMsg;
    }
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-bridge-secret',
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

  try {
    if (url === '/health' || url === '/qr') {
      sendJson(res, 200, {
        ok: true,
        status,
        qrDataUrl: latestQrDataUrl,
        me: sock?.user ? { id: sock.user.id, name: sock.user.name } : null,
        contactsCount: contactStore.size,
        error: lastError,
        safeMode: 'read-only',
      });
      return;
    }

    if (url === '/connect' && req.method === 'POST') {
      await startSocket();
      // Wait briefly for the first QR code or open event so the UI shows it immediately
      const deadline = Date.now() + 3500;
      while (!latestQrDataUrl && status === 'connecting' && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 200));
      }
      sendJson(res, 200, {
        ok: true,
        status,
        qrDataUrl: latestQrDataUrl,
        me: sock?.user ? { id: sock.user.id, name: sock.user.name } : null,
        error: lastError,
      });
      return;
    }

    if (url === '/contacts') {
      sendJson(res, 200, {
        ok: true,
        contacts: Array.from(contactStore.values()),
      });
      return;
    }

    if (url === '/groups') {
      if (!sock || status !== 'connected') {
        sendJson(res, 400, { error: 'WhatsApp is not connected yet. Scan QR first.' });
        return;
      }
      // Cache groups for 60s to avoid hammering WhatsApp servers
      if (cachedGroups && Date.now() - cachedGroupsAt < 60_000) {
        sendJson(res, 200, { ok: true, groups: cachedGroups, cached: true });
        return;
      }
      const rawGroups = await sock.groupFetchAllParticipating();
      const groups = Object.values(rawGroups || {}).map((g) => ({
        id: g.id,
        subject: g.subject || 'Unnamed Group',
        size: g.participants?.length || 0,
        participants: (g.participants || [])
          .map((p) => {
            const phone = jidToPhone(p.id);
            const cached = contactStore.get(phone);
            return {
              phone,
              name: cached?.name || phone,
              isAdmin: Boolean(p.admin),
            };
          })
          .filter((p) => p.phone.length >= 7),
      }));
      cachedGroups = groups;
      cachedGroupsAt = Date.now();
      sendJson(res, 200, { ok: true, groups });
      return;
    }

    if (url === '/logout' && req.method === 'POST') {
      manualLogout = true;
      try {
        await sock?.logout();
      } catch {
        // ignore
      }
      sock = null;
      status = 'disconnected';
      latestQrDataUrl = null;
      lastError = null;
      cachedGroups = null;
      cachedGroupsAt = 0;
      contactStore.clear();
      clearAuthDir();
      sendJson(res, 200, { ok: true, status });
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
  console.log(`[flyongo-wa-bridge] Read-only Safe-Sync Bridge listening on http://localhost:${PORT}`);
});
