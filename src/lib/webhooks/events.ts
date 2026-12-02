// ============================================================
// Outbound webhook event vocabulary — pure, no I/O.
//
// An endpoint subscribes to one or more of these. Adding an event is
// one entry here plus a `dispatchWebhookEvent` call at the source of
// the event (the DB stores subscriptions as a free `text[]`, so no
// migration is needed — same model as API scopes).
// ============================================================

export const WEBHOOK_EVENTS = [
  'message.received', // an inbound WhatsApp message landed
  'message.status_updated', // a sent message advanced (sent/delivered/read)
  'conversation.created', // a new conversation was opened for a contact
  'booking.created', // a flight or tour booking was created
  'booking.payment_proof_submitted', // customer sent a UPI/bank payment screenshot
  'booking.paid', // a booking payment was confirmed (ready for manual ticketing)
  'booking.ticketed', // an agent issued PNR / ticket / tour voucher
  'ctwa.referral', // customer messaged from a Click-to-WhatsApp Ad
  'contact.opted_out', // customer replied STOP / opted out of marketing
  'call.received', // customer initiated or ended a WhatsApp Calling API call
] as const;

export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** Human-readable descriptions (surfaced in docs / a future UI). */
export const WEBHOOK_EVENT_DESCRIPTIONS: Record<WebhookEvent, string> = {
  'message.received': 'An inbound message was received from a contact',
  'message.status_updated':
    'A message you sent changed delivery status (sent/delivered/read/failed)',
  'conversation.created': 'A new conversation was opened',
  'booking.created': 'A flight or tour booking was created',
  'booking.payment_proof_submitted':
    'A customer uploaded a UPI/bank transfer screenshot for manual verification',
  'booking.paid': 'A booking payment was confirmed and awaits manual ticketing',
  'booking.ticketed': 'A booking was manually ticketed/fulfilled with PNR or voucher',
  'ctwa.referral': 'A customer arrived via a Click-to-WhatsApp (Meta) ad referral',
  'contact.opted_out': 'A contact opted out of marketing broadcasts',
  'call.received': 'An inbound or outbound WhatsApp Calling API event occurred',
};

/** Type-narrow an unknown value into a valid `WebhookEvent`. */
export function isWebhookEvent(value: unknown): value is WebhookEvent {
  return (
    typeof value === 'string' &&
    (WEBHOOK_EVENTS as readonly string[]).includes(value)
  );
}

/**
 * Validate + de-duplicate a caller-supplied event list. Returns the
 * cleaned list, or `null` if any entry is unknown (callers turn that
 * into a 400). An empty list is rejected as `null` too — an endpoint
 * subscribed to nothing is almost certainly a mistake.
 */
export function normalizeEvents(input: unknown): WebhookEvent[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  const out: WebhookEvent[] = [];
  for (const entry of input) {
    if (!isWebhookEvent(entry)) return null;
    if (!out.includes(entry)) out.push(entry);
  }
  return out;
}
