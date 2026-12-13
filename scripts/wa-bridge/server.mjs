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
const BRIDGE_VERSION = '2.2.0';
const AUTH_DIR = path.resolve(process.cwd(), 'wa-bridge-auth');

let sock = null;
let status = 'disconnected'; // 'disconnected' | 'connecting' | 'qr_ready' | 'connected'
let latestQrDataUrl = null;
let lastError = null;
let reconnectAttempts = 0;
let manualLogout = false;
let pendingCredsSave = Promise.resolve();
let cachedGroups = null;
let cachedGroupsAt = 0;
const contactStore = new Map(); // phone -> { phone, name }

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

  await pendingCredsSave.catch(() => {});
  // eslint-disable-next-line react-hooks/rules-of-hooks -- Baileys auth helper, not a React hook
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

  sock.ev.on('creds.update', () => {
    pendingCredsSave = pendingCredsSave.then(() => saveCreds()).catch(() => {});
  });

  sock.ev.on('contacts.upsert', (contacts) => {
    for (const c of contacts) {
      const phone = extractPhone(c);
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
      const phone = extractPhone(c);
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
      const phone = extractPhone(c);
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
      const reasonMsg =
        lastDisconnect?.error?.message || `Connection closed (${code || 'unknown'})`;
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

      // WhatsApp Multi-Device closes with 515 (restartRequired) right after QR scan.
      // Wait for creds.json flush, then reconnect immediately with saved creds.
      const isRestart =
        code === DisconnectReason.restartRequired || code === 515;
      if ((isRestart || reconnectAttempts < 5) && reconnectAttempts < 6) {
        reconnectAttempts += 1;
        status = 'connecting';
        console.log(
          `[wa-bridge] Reconnecting after code=${code} (attempt ${reconnectAttempts})...`,
        );
        await pendingCredsSave.catch(() => {});
        setTimeout(() => {
          void startSocket({ isReconnect: true }).catch((err) => {
            status = 'disconnected';
            lastError = err instanceof Error ? err.message : 'Reconnect failed';
          });
        }, isRestart ? 500 : 1500);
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
        bridgeVersion: BRIDGE_VERSION,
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
      const deadline = Date.now() + 3500;
      while (!latestQrDataUrl && status === 'connecting' && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 200));
      }
      sendJson(res, 200, {
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        status,
        qrDataUrl: latestQrDataUrl,
        me: sock?.user ? { id: sock.user.id, name: sock.user.name } : null,
        error: lastError,
      });
      return;
    }

    if (url === '/pair-code' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const digits = String(body.phone || '').replace(/\D/g, '');
      if (digits.length < 10) {
        sendJson(res, 400, { error: 'Enter full phone number with country code (e.g. 919876543210)' });
        return;
      }
      await startSocket();
      const deadline = Date.now() + 4000;
      while (!sock && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!sock) {
        sendJson(res, 500, { error: 'Socket not ready yet. Try again.' });
        return;
      }
      const code = await sock.requestPairingCode(digits);
      sendJson(res, 200, {
        ok: true,
        bridgeVersion: BRIDGE_VERSION,
        pairingCode: code,
        status,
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
            const phone = extractPhone(p);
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

    if (url === '/check-whatsapp' && req.method === 'POST') {
      if (!sock || status !== 'connected') {
        sendJson(res, 400, {
          error: 'WhatsApp QR bridge is not connected. Scan QR first to verify WhatsApp numbers.',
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
        if (contactStore.has(d)) {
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
          const waRes = await sock.onWhatsApp(...jids);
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
  console.log(
    `[flyongo-wa-bridge v${BRIDGE_VERSION}] Read-only Safe-Sync Bridge (Baileys 7) listening on http://localhost:${PORT}`,
  );
});
