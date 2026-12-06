---
name: whatsapp-cloud-api-pro
description: >-
  Meta WhatsApp Cloud API (v27+) engineering runbook covering template design
  and test-send, media proxy reliability, WhatsApp rich-text formatting,
  interactive lists/flows, and unlimited multi-agent CRM logins.
---

# WhatsApp Cloud API Pro Runbook

## Key Architecture Rules
1. **Unlimited Team Logins**: Meta WhatsApp Cloud API authenticates server-to-server (`phone_number_id` + WABA `access_token`). There is no per-seat or 4-device limit — support unlimited concurrent CRM agents with role-based permissions.
2. **Rich-Text Formatting**:
   - Support WhatsApp native formatting in both outbound composers and inbound message renderers: `*bold*`, `_italic_`, `~strikethrough~`, `` `monospace` ``, ```` ```code block``` ````, and `> quote`.
3. **Media Reliability**:
   - Always proxy/cache inbound Meta media IDs (`GET /api/whatsapp/media/[mediaId]`) using the account's decrypted access token so expired Meta CDN URLs never show "Photo unavailable" or "Video unavailable".
4. **Templates & Testing**:
   - Validate Meta v27 template payloads (header, body variables `{{1}}`, footer, buttons) before submission, and provide 1-click live test-send (`APPROVED` template or formatted draft preview) to any test WhatsApp number.
5. **Webhook Resilience**:
   - Verify signatures, handle idempotency on `message.id`, and never block webhook `200 OK` responses on slow AI/external calls.
