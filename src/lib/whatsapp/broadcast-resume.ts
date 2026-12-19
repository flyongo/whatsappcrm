// ============================================================
// Broadcast resume / retry (issue #472).
//
// The dashboard wizard drives its own send loop from the browser tab
// that started the campaign, so closing the tab abandons the campaign
// mid-flight: the remaining recipients stay 'pending' and the
// broadcast sits in 'sending' forever. This module is the recovery —
// and the same machinery answers the reporter's other two asks,
// "reprocess pending" and "reprocess failed".
//
// It deliberately reuses `deliverBroadcast` rather than growing a
// second fan-out loop: same phone-variant retry, same per-recipient
// stamping, same trigger-owned counts.
//
// What it does NOT do is move the *initial* send server-side. The
// wizard still owns that; this makes an abandoned one recoverable.
// ============================================================

import { isEligibleForRetry } from '@/lib/broadcast-retry';
import type { SupabaseClient } from '@supabase/supabase-js';

import { BroadcastError, type BroadcastPlan } from '@/lib/whatsapp/broadcast-core';
import { DELIVERY_LOCK_STALE_MS } from '@/lib/whatsapp/broadcast-delivery-lease';
import { chunk } from '@/lib/supabase/paged-query';
import { decrypt } from '@/lib/whatsapp/encryption';
import { resolveTemplateRow } from '@/lib/whatsapp/template-body';
import { sanitizePhoneForMeta, isValidE164 } from '@/lib/whatsapp/phone-utils';

/** Which recipients a resume pass picks up. */
export type ResumeScope = 'pending' | 'failed' | 'all';

export const RESUME_SCOPES: readonly ResumeScope[] = [
  'pending',
  'failed',
  'all',
];

/**
 * Recipients delivered per resume request. One pass runs inside
 * `after()`, so it is bounded by the host's function timeout — the cap
 * keeps a 5 000-recipient backlog from being one un-completable unit
 * of work. Whatever is left stays 'pending' and the caller is told how
 * many, so the UI can offer Resume again. Matches the public API's
 * per-request recipient cap.
 */
export const RESUME_MAX_PER_REQUEST = 1000;

export const RESUME_MAX_SCAN_PAGES = 25;

function scopeStatuses(scope: ResumeScope): string[] {
  if (scope === 'pending') return ['pending'];
  if (scope === 'failed') return ['failed'];
  return ['pending', 'failed'];
}

/**
 * Take the delivery lock for a broadcast.
 *
 * One conditional UPDATE, so the claim is atomic: a concurrent caller's
 * WHERE no longer matches and it gets `false`. Returns false when the
 * broadcast doesn't exist on this account, too — the caller treats both
 * as "not yours to run".
 */
export async function claimBroadcastDelivery(
  db: SupabaseClient,
  accountId: string,
  broadcastId: string,
  now: Date = new Date()
): Promise<boolean> {
  const staleCutoff = new Date(
    now.getTime() - DELIVERY_LOCK_STALE_MS
  ).toISOString();

  const { data, error } = await db
    .from('broadcasts')
    .update({ delivery_locked_at: now.toISOString(), delivery_lease_until: null })
    .eq('id', broadcastId)
    .eq('account_id', accountId)
    .or(
      `and(or(delivery_locked_at.is.null,delivery_locked_at.lt.${staleCutoff}),or(delivery_lease_until.is.null,delivery_lease_until.lt.${now.toISOString()}))`
    )
    .select('id');

  if (error) {
    console.error('[broadcast-resume] claim failed:', error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** Release the delivery lock. Best-effort; a stale lock self-expires. */
export async function releaseBroadcastDelivery(
  db: SupabaseClient,
  broadcastId: string
): Promise<void> {
  const { error } = await db
    .from('broadcasts')
    .update({ delivery_locked_at: null })
    .eq('id', broadcastId);
  if (error) {
    console.error('[broadcast-resume] release failed:', error.message);
  }
}

export interface ResumePlan {
  plan: BroadcastPlan;
  /** In-scope recipients left over after the per-request cap. */
  remaining: number;
  /**
   * In-scope rows that can never send because their contact has no
   * usable phone. Stamped 'failed' by {@link planBroadcastResume} so
   * they stop blocking the broadcast's terminal status.
   */
  unsendable: number;
}

interface RecipientRow {
  status: string;
  error_message: string | null;
  meta_error_code?: string | null;
  failed_at?: string | null;
  id: string;
  contact_id: string | null;
  template_params: unknown;
  recipient_vars?: {
    headerText?: string;
    headerMediaUrl?: string;
    buttonParams?: Record<number, string>;
    waUserId?: string;
  } | null;
  contact:
    | { phone?: string | null; wa_user_id?: string | null; opted_out?: boolean | null }
    | { phone?: string | null; wa_user_id?: string | null; opted_out?: boolean | null }[]
    | null;
}

/** Supabase renders an embedded to-one join as an object or a 1-array. */
function joinedContact(row: RecipientRow) {
  return Array.isArray(row.contact) ? row.contact[0] : row.contact;
}

function contactPhone(row: RecipientRow): string | null {
  return joinedContact(row)?.phone ?? null;
}

/**
 * Build a {@link BroadcastPlan} for the recipients of an existing
 * broadcast that still need sending.
 *
 * Params come off the recipient rows (frozen at plan time by migration
 * 038) rather than being re-resolved from contact data, so a resume
 * sends what the original pass would have sent even if the contact has
 * been edited since.
 *
 * Throws {@link BroadcastError}; the route maps it.
 */
export async function planBroadcastResume(
  db: SupabaseClient,
  accountId: string,
  broadcastId: string,
  scope: ResumeScope
): Promise<ResumePlan> {
  const { data: broadcast, error: bcError } = await db
    .from('broadcasts')
    .select('id, template_name, template_language, media_header_url, send_settings, use_mm_lite_api, ttl_seconds')
    .eq('id', broadcastId)
    .eq('account_id', accountId)
    .maybeSingle();

  if (bcError || !broadcast) {
    throw new BroadcastError('not_found', 'Broadcast not found', 404);
  }

  const sendSettings = (broadcast.send_settings ?? {}) as {
    target_mps?: number | string;
    throttle_ms?: number;
    skip_opted_out?: boolean;
  };
  const skipOptedOut = sendSettings.skip_opted_out !== false;

  const statuses = scopeStatuses(scope);
  const sendable: RecipientRow[] = [];
  const unsendable: string[] = [];
  const optedOutIds: string[] = [];
  let inScopeCount: number | null = null;
  let scanned = 0;
  const now = Date.now();
  let includeCode = scope !== 'pending';
  let includeTime = includeCode;

  for (
    let page = 0;
    page < RESUME_MAX_SCAN_PAGES && sendable.length < RESUME_MAX_PER_REQUEST;
    page++
  ) {
    const from = page * RESUME_MAX_PER_REQUEST;
    const load = () => db
      .from('broadcast_recipients')
      .select(`status, error_message, ${includeCode ? 'meta_error_code,' : ''} ${includeTime ? 'failed_at,' : ''} id, contact_id, template_params, recipient_vars, contact:contacts(phone, wa_user_id, opted_out)`, { count: 'exact' })
      .eq('broadcast_id', broadcastId)
      .in('status', statuses)
      // Oldest first, so repeated capped passes chew through the backlog
      // in a stable order instead of re-picking the same slice.
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + RESUME_MAX_PER_REQUEST - 1);

    // During rolling upgrades keep every available safety field. Missing
    // timestamps must never be inferred from recipient creation time.
    let result = await load();
    while (result.error && ['42703', 'PGRST204'].includes(result.error.code)) {
      if (includeTime && result.error.message.includes('failed_at')) includeTime = false;
      else if (includeCode && result.error.message.includes('meta_error_code')) includeCode = false;
      else break;
      result = await load();
    }
    const { data: rawRows, count, error: recError } = result;
    if (recError) {
      console.error('[broadcast-resume] recipient load failed:', recError.message);
      throw new BroadcastError('internal', 'Failed to load recipients', 500);
    }

    const rows = (rawRows ?? []) as unknown as RecipientRow[];
    if (page === 0) inScopeCount = count ?? null;
    scanned += rows.length;

    for (const row of rows) {
      if ((scope === 'failed' || row.status === 'failed') && !isEligibleForRetry({
        metaErrorCode: row.meta_error_code,
        errorMessage: row.error_message,
        failedAt: row.failed_at,
      }, now)) continue;
      const c = joinedContact(row);
      if (skipOptedOut && c?.opted_out) {
        optedOutIds.push(row.id);
        continue;
      }
      const sanitized = sanitizePhoneForMeta(contactPhone(row) ?? '');
      const waUid = c?.wa_user_id || row.recipient_vars?.waUserId || null;
      if (isValidE164(sanitized) || waUid) sendable.push(row);
      else unsendable.push(row.id);
    }

    if (rows.length < RESUME_MAX_PER_REQUEST) break;
  }

  for (const ids of chunk(optedOutIds)) {
    await db
      .from('broadcast_recipients')
      .update({
        status: 'failed',
        error_message: 'Skipped: contact opted out of marketing',
      })
      .in('id', ids);
  }

  for (const ids of chunk(unsendable)) {
    await db
      .from('broadcast_recipients')
      .update({
        status: 'failed',
        error_message: 'No valid phone number on contact',
      })
      .in('id', ids);
  }

  const slice = sendable.slice(0, RESUME_MAX_PER_REQUEST);
  const unloaded = Math.max(0, (inScopeCount ?? scanned) - scanned);
  const remaining = sendable.length - slice.length + unloaded;

  if (slice.length === 0 && remaining === 0) {
    throw new BroadcastError(
      'nothing_to_resume',
      scope === 'failed'
        ? 'This broadcast has no failed recipients to retry'
        : 'This broadcast has no recipients left to send',
      400
    );
  }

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

  const resolvedTemplate = await resolveTemplateRow(
    db,
    accountId,
    broadcast.template_name,
    broadcast.template_language
  );
  if (resolvedTemplate.malformed) {
    throw new BroadcastError(
      'template_malformed',
      'Template row is malformed locally — run "Sync from Meta" in Settings to repair it before resuming.',
      500
    );
  }

  const fallbackMediaUrl =
    typeof broadcast.media_header_url === 'string' && broadcast.media_header_url.trim()
      ? broadcast.media_header_url.trim()
      : undefined;

  const isMarketing = (resolvedTemplate.row?.category ?? 'Marketing') === 'Marketing';
  const useMmLite = Boolean(
    (broadcast.use_mm_lite_api || (config as { use_mm_lite_api?: boolean }).use_mm_lite_api) &&
      isMarketing,
  );

  const plan: BroadcastPlan = {
    broadcastId,
    templateName: broadcast.template_name,
    templateLanguage: resolvedTemplate.language,
    phoneNumberId: config.phone_number_id,
    accessToken: decrypt(config.access_token),
    templateRow: resolvedTemplate.row,
    throttleMs: typeof sendSettings.throttle_ms === 'number' ? sendSettings.throttle_ms : 0,
    targetMps: Number(sendSettings.target_mps) || undefined,
    isCoexistence: Boolean(config.is_coexistence),
    concurrency: 15,
    useMmLite,
    ttlSeconds: typeof broadcast.ttl_seconds === 'number' ? broadcast.ttl_seconds : undefined,
    planned: slice.map((row) => {
      const c = joinedContact(row);
      const rvars = row.recipient_vars ?? {};
      const headerMediaUrl = rvars.headerMediaUrl || fallbackMediaUrl;
      const hasMsgParams = Boolean(headerMediaUrl || rvars.headerText || rvars.buttonParams);
      return {
        recipientRowId: row.id,
        contactId: row.contact_id,
        phone: sanitizePhoneForMeta(contactPhone(row) ?? ''),
        waUserId: c?.wa_user_id || rvars.waUserId || null,
        params: Array.isArray(row.template_params)
          ? row.template_params.filter((p): p is string => typeof p === 'string')
          : [],
        ...(hasMsgParams
          ? {
              messageParams: {
                ...(headerMediaUrl ? { headerMediaUrl } : {}),
                ...(rvars.headerText ? { headerText: rvars.headerText } : {}),
                ...(rvars.buttonParams ? { buttonParams: rvars.buttonParams } : {}),
              },
            }
          : {}),
      };
    }),
    rejected: 0,
  };

  return { plan, remaining, unsendable: unsendable.length + optedOutIds.length };
}

/**
 * Put the broadcast back into `sending` for the duration of the pass,
 * so the detail page reads as in-flight rather than as a finished
 * campaign that is quietly still working.
 */
export async function markBroadcastSending(
  db: SupabaseClient,
  broadcastId: string
): Promise<void> {
  await db
    .from('broadcasts')
    .update({ status: 'sending', updated_at: new Date().toISOString() })
    .eq('id', broadcastId);
}
