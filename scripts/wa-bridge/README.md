# Flyongo WhatsApp Linked-Devices QR Bridge

Companion Node.js service for pairing a personal WhatsApp account via **WhatsApp -> Linked Devices -> Link a Device** QR code to sync contacts and group member numbers into Flyongo CRM.

> **Important:** Meta's official WhatsApp Cloud API does not provide a QR-scan endpoint to read personal phone contacts or group member lists. Run this bridge only on your own PC or VPS and use it responsibly.

## Quick Start (Local PC or Hostinger VPS)

```bash
cd scripts/wa-bridge
npm install
npm start
```

By default, it listens on `http://localhost:3101`.
Optional environment variables:
- `PORT=3101`
- `WA_BRIDGE_SECRET=your-secret-token`
