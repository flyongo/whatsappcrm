import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import makeWASocket, {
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
const contactStore = new Map(); // jid -> { phone, name }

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

async function startSocket() {
  if (sock && (status === 'connecting' || status === 'qr_ready' || status === 'connected')) {
    return;
  }
  status = 'connecting';
  latestQrDataUrl = null;
  lastError = null;

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: true,
    syncFullHistory: true,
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
      latestQrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
    }
    if (connection === 'open') {
      status = 'connected';
      latestQrDataUrl = null;
      lastError = null;
      console.log('[wa-bridge] Connected as', sock?.user?.id);
    } else if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      lastError = lastDisconnect?.error?.message || 'Connection closed';
      sock = null;
      status = 'disconnected';
      latestQrDataUrl = null;
      if (loggedOut && fs.existsSync(AUTH_DIR)) {
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      }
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
      });
      return;
    }

    if (url === '/connect' && req.method === 'POST') {
      await startSocket();
      // Wait briefly for the first QR code or open event so the UI shows it immediately
      const deadline = Date.now() + 3000;
      while (!latestQrDataUrl && status === 'connecting' && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 200));
      }
      sendJson(res, 200, {
        ok: true,
        status,
        qrDataUrl: latestQrDataUrl,
        me: sock?.user ? { id: sock.user.id, name: sock.user.name } : null,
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
      sendJson(res, 200, { ok: true, groups });
      return;
    }

    if (url === '/logout' && req.method === 'POST') {
      try {
        await sock?.logout();
      } catch {
        // ignore
      }
      sock = null;
      status = 'disconnected';
      latestQrDataUrl = null;
      contactStore.clear();
      if (fs.existsSync(AUTH_DIR)) {
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      }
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
  console.log(`[flyongo-wa-bridge] Listening on http://localhost:${PORT}`);
});
