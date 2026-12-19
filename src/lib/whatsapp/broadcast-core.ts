// ============================================================
// Public-API broadcast core.
//
// Splits a broadcast into two phases so the HTTP route can persist +
// acknowledge fast and fan out afterwards (in `after()`):
//
//   createBroadcast()  — validate, resolve contacts, insert the
//                        `broadcasts` row + `broadcast_recipients`
//                        rows (status 'pending'), return a plan.
//   deliverBroadcast() — send each recipient's template via Meta
//                        (phone-variant retry), stamp each recipient
//                        row + the aggregate counts, finalize status.
//
// Recipient rows carry `whatsapp_message_id`, so the inbound webhook's
// status handler (which matches on that column) updates delivered/read
// for API broadcasts exactly as it does for dashboard ones.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { sendTemplateMessage, isFrequencyCapError } from '@/lib/whatsapp/meta-api';
import { decrypt } from '@/lib/whatsapp/encryption';
import {
  parseContactPhoneInput,
  phoneVariants,
  isRecipientNotAllowedError,
} from '@/lib/whatsapp/phone-utils';
import { resolveTemplateRow } from '@/lib/whatsapp/template-body';
import {
  computeLatencyPercentiles,
  recordCleanSendWindow,
  recordThrottleEvent,
} from '@/lib/whatsapp/broadcast-scale';
import type { MessageTemplate } from '@/types';
import { findOrCreateContact } from '@/lib/api/v1/contacts';

/** Thrown by createBroadcast on a caller-visible failure; route maps it. */
export class BroadcastError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'BroadcastError';
    this.code = code;
    this.status = status;
  }
}

export interface BroadcastRecipientInput {
  /** E.164 phone. */
  to: string;
  /** Positional body params for the template ({{1}}, {{2}}…). */
  params?: string[];
}

export interface CreateBroadcastParams {
  name?: string | null;
  templateName: string;
  templateLanguage?: string | null;
  recipients: BroadcastRecipientInput[];
}

interface PlannedRecipient {
  recipientRowId: string;
  contactId?: string | null;
  phone: string;
  waUserId?: string | null;
  params: string[];
  messageParams?: {
    headerText?: string;
    headerMediaUrl?: string;
    buttonParams?: Record<number, string>;
  };
}

export interface BroadcastPlan {
  broadcastId: string;
  templateName: string;
  templateLanguage: string;
  phoneNumberId: string;
  accessToken: string;
  templateRow: MessageTemplate | null;
  planned: PlannedRecipient[];
  /** Phones rejected up front (invalid E.164) — counted as failed. */
  rejected: number;
  /** Optional pacing delay between sends (ms) to respect Meta throughput tiers. */
  throttleMs?: number;
  targetMps?: number;
  isCoexistence?: boolean;
  /** Concurrent Meta API sends per worker pool (default 15, max 40). */
  concurrency?: number;
  /** Route Marketing sends via Meta v26 Marketing Messages (MM Lite) API. */
  useMmLite?: boolean;
  /** Optional Marketing Message TTL in seconds. */
  ttlSeconds?: number;
}

export interface CreatedBroadcastPlan extends BroadcastPlan {
  duplicates: number;
}

const MAX_RECIPIENTS = 1000;

/**
 * Validate + persist a broadcast, resolving each recipient to a
 * contact. Returns a plan for {@link deliverBroadcast}. Throws
 * {@link BroadcastError} on bad input / missing config / a malformed
 * template / a DB failure — nothing is sent in this phase.
 */
export async function createBroadcast(
  db: SupabaseClient,
  accountId: string,
  auditUserId: string,
  params: CreateBroadcastParams
): Promise<CreatedBroadcastPlan> {
  const { name, templateName, recipients } = params;

  if (!templateName) {
    throw new BroadcastError('bad_request', "'template_name' is required", 400);
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    throw new BroadcastError(
      'bad_request',
      "'recipients' must be a non-empty array of { to, params? }",
      400
    );
  }
  if (recipients.length > MAX_RECIPIENTS) {
    throw new BroadcastError(
      'bad_request',
      `A broadcast is capped at ${MAX_RECIPIENTS} recipients per request; split larger sends`,
      400
    );
  }

  // Config (fail fast + provides the audit trail owner already resolved
  // by the caller). Meta send needs phone_number_id + decrypted token.
  const { data: config, error: configError } = await db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .single();
  if (configError || !config) {
    throw new BroadcastError(
      'whatsapp_not_configured',
      'WhatsApp not configured. Please set up your WhatsApp integration first.',
      400
    );
  }
  const accessToken = decrypt(config.access_token);

  // Template row (once) for header/button components; guard a
  // malformed local row rather than N identical opaque failures.
  const resolvedTemplate = await resolveTemplateRow(
    db,
    accountId,
    templateName,
    params.templateLanguage
  );
  if (resolvedTemplate.malformed) {
    throw new BroadcastError(
      'template_malformed',
      'Template row is malformed locally — run "Sync from Meta" in Settings to repair it before broadcasting.',
      500
    );
  }
  const templateRow = resolvedTemplate.row;

  // Resolve each recipient to a contact. Invalid phones are dropped
  // (counted as rejected) rather than aborting the whole broadcast.
  // `to` is raw integrator input, so the leading `+` is required — a
  // national-format number would otherwise be delivered to whichever
  // country its leading digits spell (issue #586).
  const resolved: { contactId: string; phone: string; params: string[] }[] = [];
  let rejected = 0;
  for (const r of recipients) {
    const to = typeof r.to === 'string' ? r.to : '';
    const sanitized = parseContactPhoneInput(to);
    if (!sanitized) {
      rejected++;
      continue;
    }
    const { id } = await findOrCreateContact(db, accountId, auditUserId, {
      phone: to,
    });
    resolved.push({
      contactId: id,
      phone: sanitized,
      params: Array.isArray(r.params)
        ? r.params.filter((p): p is string => typeof p === 'string')
        : [],
    });
  }

  // Collapse recipients that resolved to the SAME contact (the caller
  // listed a phone twice, or two numbers fuzzy-matched to one contact).
  // Keep the first occurrence so the contact is messaged once and its
  // params aren't silently overwritten by a later duplicate — and so
  // the row↔params pairing below (keyed by contact_id) is unambiguous.
  const seenContact = new Set<string>();
  const deduped = resolved.filter((r) => {
    if (seenContact.has(r.contactId)) return false;
    seenContact.add(r.contactId);
    return true;
  });

  if (deduped.length === 0) {
    throw new BroadcastError(
      'bad_request',
      'No recipients had a valid international phone number (leading + and country code, e.g. +14155550123)',
      400
    );
  }

  // Persist the broadcast + its recipients. The count columns
  // (sent/delivered/read/replied/failed) are owned by the DB aggregate
  // trigger (migrations 003/005) and derived purely from
  // broadcast_recipients rows — we deliberately do NOT seed them here
  // (a manual value would be clobbered by the trigger on the first
  // recipient change). `rejected` phones have no recipient row, so they
  // are reported to the caller in the POST response, not in these
  // persisted counts.
  // Insert the parent broadcast and its recipient rows in ONE transaction
  // (migration 037's create_broadcast_with_recipients). Previously these
  // were two separate inserts: if the recipient insert failed, the parent
  // was already persisted with status 'sending' and no recipients, leaving
  // an orphaned campaign that looked like it was sending but had no
  // delivery plan (issue #370). The function body is atomic, so a recipient
  // failure now rolls the parent back and nothing orphaned survives.
  const { data: createdRows, error: createErr } = await db.rpc(
    'create_broadcast_with_recipients',
    {
      p_account_id: accountId,
      p_user_id: auditUserId,
      p_name: name || `API broadcast (${templateName})`,
      p_template_name: templateName,
      p_template_language: resolvedTemplate.language,
      p_total_recipients: deduped.length,
      p_contact_ids: deduped.map((r) => r.contactId),
      // Frozen per-recipient params (migration 038) — without them a
      // resume of this broadcast has no way to reconstruct {{1}}.
      p_template_params: deduped.map((r) => r.params),
    }
  );
  if (createErr || !createdRows || createdRows.length === 0) {
    console.error('[broadcast-core] create broadcast error:', createErr);
    throw new BroadcastError('internal', 'Failed to create broadcast', 500);
  }

  const broadcastId = createdRows[0].broadcast_id as string;

  // Pair each inserted recipient row back to its phone/params by
  // contact_id — unambiguous now that duplicates are collapsed.
  const byContact = new Map(deduped.map((r) => [r.contactId, r]));
  const planned: PlannedRecipient[] = createdRows.map(
    (row: { recipient_id: string; contact_id: string }) => {
      const r = byContact.get(row.contact_id)!;
      return { recipientRowId: row.recipient_id, phone: r.phone, params: r.params };
    }
  );

  return {
    broadcastId,
    templateName,
    templateLanguage: resolvedTemplate.language,
    phoneNumberId: config.phone_number_id,
    isCoexistence: Boolean(config.is_coexistence),
    accessToken,
    templateRow,
    planned,
    rejected,
    duplicates: resolved.length - deduped.length,
  };
}

const DEFAULT_CONCURRENCY = 15;
const MAX_CONCURRENCY = 40;
const MAX_TRANSIENT_RETRIES = 2;
const DEFAULT_MAX_MPS = 60; // Safe pacing under Meta's 80 MPS ceiling (set BROADCAST_MAX_MPS=20 for Coexistence)

function getConfiguredMaxMps(): number {
  const raw = Number(process.env.BROADCAST_MAX_MPS);
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 80) : DEFAULT_MAX_MPS;
}

function isAuthError(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes('#190') || m.includes('code 190') || m.includes('expired or invalid') || m.includes('oauth');
}

function isTransientSendError(message: string): boolean {
  const m = message.toLowerCase();
  // Never retry Meta per-user frequency cap (131049), undeliverable (131026), or auth (#190).
  if (m.includes('131049') || m.includes('131026') || m.includes('frequency cap') || isAuthError(m)) {
    return false;
  }
  return (
    m.includes('130429') ||
    m.includes('80007') ||
    m.includes('429') ||
    m.includes('rate limit') ||
    m.includes('throughput') ||
    m.includes('too many requests') ||
    m.includes('timeout') ||
    m.includes('timed out') ||
    m.includes('abort') ||
    m.includes('econnreset') ||
    m.includes('etimedout') ||
    m.includes('fetch failed') ||
    /\b50[0-4]\b/.test(m)
  );
}

export function resolveDeliveryMps(target?: number, coexistence = false): number {
  const ceiling = getConfiguredMaxMps();
  const requested = target && Number.isInteger(target) && target > 0 ? Math.min(target, 65) : ceiling;
  return Math.min(requested, ceiling, coexistence ? 16 : 80);
}

/** Simple async token bucket paced at `maxMps` messages per second. */
function createTokenBucket(maxMps: number) {
  const minIntervalMs = 1000 / Math.max(1, maxMps);
  let nextSlotAt = Date.now();
  return async function acquire(): Promise<void> {
    const now = Date.now();
    const waitMs = Math.max(0, nextSlotAt - now);
    nextSlotAt = Math.max(now, nextSlotAt) + minIntervalMs;
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
  };
}

/**
 * Fan out a {@link BroadcastPlan}: send each recipient's template using a
 * bounded-concurrency worker pool (default 15 concurrent sends) paced by a
 * 60 MPS token bucket (`BROADCAST_MAX_MPS`, set 20 for Coexistence), with:
 * - Phone-number deduplication (prevents Meta `131056` pair rate limit)
 * - Fail-fast abort on `#190` auth/token errors
 * - Automatic phone-variant fallback + transient `130429`/`429`/`5xx` retries
 * - Zero retries on `131049` (frequency cap) and `131026` (undeliverable)
 * - Per-message timing instrumentation (`duration_ms`, `effectiveMps`)
 */
export async function deliverBroadcast(
  db: SupabaseClient,
  plan: BroadcastPlan,
  /** Absolute epoch ms. If set, recipients past this point stay pending for cron/next pass. */
  deadlineMs?: number
): Promise<{
  sent: number;
  failed: number;
  stoppedEarly: boolean;
  abortedByAuth: boolean;
  totalMs: number;
  effectiveMps: number;
  deduped: number;
}> {
  const startedAt = Date.now();
  const sentContactIds: string[] = [];
  const latencySamples: number[] = [];
  let freqCapSkips = 0;
  let undeliverableSkips = 0;
  let throttleHits = 0;
  let sentCount = 0;
  let failedCount = 0;
  let stoppedEarly = false;
  let abortedByAuth = false;

  // Deduplicate by normalized phone (or waUserId) to prevent Meta 131056 pair rate limit.
  const seenKeys = new Set<string>();
  const uniquePlanned: PlannedRecipient[] = [];
  for (const r of plan.planned) {
    const key = (r.phone || r.waUserId || r.recipientRowId).trim();
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    uniquePlanned.push(r);
  }
  const deduped = plan.planned.length - uniquePlanned.length;

  const total = uniquePlanned.length;
  const throttleMs = plan.throttleMs && plan.throttleMs > 0 ? Math.min(plan.throttleMs, 2000) : 0;
  const requestedConcurrency =
    typeof plan.concurrency === 'number' && plan.concurrency > 0
      ? plan.concurrency
      : throttleMs >= 200
        ? 3
        : DEFAULT_CONCURRENCY;
  const workerCount = Math.max(1, Math.min(MAX_CONCURRENCY, requestedConcurrency, total || 1));
  const targetMps = resolveDeliveryMps(plan.targetMps, plan.isCoexistence);
  const acquireToken = createTokenBucket(targetMps);

  let nextIndex = 0;

  async function sendOne(recipient: PlannedRecipient): Promise<void> {
    const variants = recipient.phone
      ? phoneVariants(recipient.phone)
      : recipient.waUserId
        ? [recipient.waUserId]
        : [];
    let sentMessageId: string | null = null;
    let lastError: string | null = variants.length === 0 ? 'No valid phone or WhatsApp ID' : null;
    const reqStart = Date.now();

    outer: for (const variant of variants) {
      for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
        if (abortedByAuth || (deadlineMs && Date.now() >= deadlineMs)) {
          stoppedEarly = true;
          return;
        }
        await acquireToken();
        if (abortedByAuth || (deadlineMs && Date.now() >= deadlineMs)) {
          stoppedEarly = true;
          return;
        }
        try {
          const result = await sendTemplateMessage({
            phoneNumberId: plan.phoneNumberId,
            accessToken: plan.accessToken,
            to: variant,
            templateName: plan.templateName,
            language: plan.templateLanguage,
            template: plan.templateRow ?? undefined,
            params: recipient.params,
            messageParams: recipient.messageParams,
            useMmLite: plan.useMmLite,
            ttlSeconds: plan.ttlSeconds,
          });
          sentMessageId = result.messageId;
          lastError = null;
          break outer;
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown error';
          lastError = message;
          if (isAuthError(message)) {
            abortedByAuth = true;
            stoppedEarly = true;
            break outer;
          }
          if (isTransientSendError(message) && attempt < MAX_TRANSIENT_RETRIES) {
            if (message.includes('130429') || message.includes('80007')) {
              throttleHits++;
              recordThrottleEvent(plan.phoneNumberId, targetMps);
            }
            const backoff = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
            await new Promise((r) => setTimeout(r, backoff));
            continue;
          }
          if (!isRecipientNotAllowedError(message)) break outer;
          break;
        }
      }
    }

    const durationMs = Date.now() - reqStart;
    latencySamples.push(durationMs);
    if (sentMessageId) {
      sentCount++;
      recordCleanSendWindow(plan.phoneNumberId, targetMps);
      await db
        .from('broadcast_recipients')
        .update({
          status: 'sent',
          sent_at: new Date().toISOString(),
          whatsapp_message_id: sentMessageId,
          error_message: null,
        })
        .eq('id', recipient.recipientRowId);
      if (recipient.contactId) sentContactIds.push(recipient.contactId);
    } else {
      failedCount++;
      if (isFrequencyCapError(lastError)) freqCapSkips++;
      if ((lastError ?? '').includes('131026')) undeliverableSkips++;
      await db
        .from('broadcast_recipients')
        .update({
          status: 'failed',
          error_message: lastError || 'Unknown error',
        })
        .eq('id', recipient.recipientRowId);
    }

    if (throttleMs > 0) {
      await new Promise((r) => setTimeout(r, throttleMs));
    }
  }

  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      if (abortedByAuth || (deadlineMs && Date.now() >= deadlineMs)) {
        stoppedEarly = true;
        break;
      }
      const idx = nextIndex++;
      if (idx >= total) break;
      await sendOne(uniquePlanned[idx]);
    }
  });

  await Promise.all(workers);

  if (freqCapSkips > 0) {
    await db
      .from('broadcasts')
      .update({ frequency_cap_skipped_count: freqCapSkips })
      .eq('id', plan.broadcastId);
  }

  if (sentContactIds.length > 0) {
    const nowIso = new Date().toISOString();
    for (let i = 0; i < sentContactIds.length; i += 200) {
      await db
        .from('contacts')
        .update({ last_broadcast_at: nowIso })
        .in('id', sentContactIds.slice(i, i + 200));
    }
  }

  await finalizeBroadcastStatus(db, plan.broadcastId);
  const totalMs = Math.max(1, Date.now() - startedAt);
  const effectiveMps = Number((((sentCount + failedCount) * 1000) / totalMs).toFixed(1));
  const { p50, p95 } = computeLatencyPercentiles(latencySamples);
  // Best-effort telemetry persist (no-op if migration 089 has not yet been applied).
  try {
    await db
      .from('broadcasts')
      .update({
        target_mps: targetMps,
        effective_mps: effectiveMps,
        p50_latency_ms: p50,
        p95_latency_ms: p95,
        skipped_131049: freqCapSkips,
        undeliverable_131026: undeliverableSkips,
        throttled_130429: throttleHits,
      })
      .eq('id', plan.broadcastId);
  } catch {
    // ignore telemetry write failure on older schemas
  }
  return { sent: sentCount, failed: failedCount, stoppedEarly, abortedByAuth, totalMs, effectiveMps, deduped };
}

/**
 * Flip a broadcast out of `sending` once no recipient is left pending.
 *
 * Derived from the recipient rows rather than from a counter local to
 * one delivery pass: a resume (issue #472) delivers only the leftovers,
 * so "nothing sent *this* pass" must not mark a campaign failed when
 * 800 of its 1 000 recipients went out earlier. `failed` means every
 * single recipient failed; anything else that reached Meta is `sent`,
 * with the per-recipient failures visible in `failed_count`.
 *
 * Per-status counts stay trigger-owned (migrations 003/005) — only the
 * terminal `status` is written here.
 */
export async function finalizeBroadcastStatus(
  db: SupabaseClient,
  broadcastId: string
): Promise<void> {
  const countWhere = async (status: string): Promise<number> => {
    const { count } = await db
      .from('broadcast_recipients')
      .select('id', { count: 'exact', head: true })
      .eq('broadcast_id', broadcastId)
      .eq('status', status);
    return count ?? 0;
  };

  // Still work outstanding (a capped resume pass) — leave it 'sending'
  // so the UI keeps offering Resume.
  if ((await countWhere('pending')) > 0) return;

  const failed = await countWhere('failed');
  const { count: total } = await db
    .from('broadcast_recipients')
    .select('id', { count: 'exact', head: true })
    .eq('broadcast_id', broadcastId);

  await db
    .from('broadcasts')
    .update({
      status: failed > 0 && failed === (total ?? 0) ? 'failed' : 'sent',
      updated_at: new Date().toISOString(),
    })
    .eq('id', broadcastId);
}
