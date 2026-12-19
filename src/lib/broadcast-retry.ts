/**
 * Retry policy for one batch of a broadcast fan-out.
 *
 * Deliberately narrow: a batch is retried ONLY on 429. That is the one
 * status where the route is known to have rejected the request before
 * calling Meta — `checkRateLimit` runs before any send — so replaying
 * the batch cannot double-message a customer. A 500, a timeout, or a
 * dropped connection may all have sent some or all of the batch
 * already; those recipients are recorded as failed for the operator to
 * review rather than silently messaged twice.
 */

/** Attempts per batch, including the first. */
export const BATCH_SEND_ATTEMPTS = 4;

/** Fallback wait when a 429 arrives without a usable Retry-After. */
const DEFAULT_RETRY_MS = 5_000;

/** Never sleep longer than this on one retry, whatever the header says. */
const MAX_RETRY_MS = 120_000;

/**
 * How long to wait before replaying a batch, or null if it must not be
 * replayed.
 *
 * @param status HTTP status of the failed attempt.
 * @param retryAfter Raw `Retry-After` header, if the response had one.
 */
export function batchRetryDelayMs(
  status: number,
  retryAfter: string | null,
): number | null {
  if (status !== 429) return null;

  const seconds = Number(retryAfter);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_RETRY_MS;
  return Math.min(seconds * 1_000, MAX_RETRY_MS);
}

/** 24-hour cooldown before retrying Meta per-user marketing cap (131049). */
export const FREQUENCY_CAP_RETRY_COOLDOWN_MS = 24 * 60 * 60 * 1_000;

/** Codes that must never be retried automatically or via Retry Failed. */
export const NON_RETRYABLE_META_CODES = new Set(['131026', '130472']);

export interface FailedRecipientRecord {
  metaErrorCode?: string | number | null;
  errorMessage?: string | null;
  failedAt?: string | number | Date | null;
}

/** Extract a Meta numeric error code from an explicit column or error string. */
export function extractMetaErrorCode(record: FailedRecipientRecord): string {
  if (record.metaErrorCode !== null && record.metaErrorCode !== undefined) {
    const raw = String(record.metaErrorCode).trim();
    if (raw) return raw;
  }
  const msg = record.errorMessage ?? '';
  const match = msg.match(/\b(13[0-9]{4}|80007|190|429)\b/);
  return match ? match[1] : 'missing_code';
}

/**
 * Determine whether a failed recipient is eligible for Retry Failed:
 * - `131026` (undeliverable) and `130472` (experiment holdout): NEVER retry.
 * - `131049` (per-user marketing cap): retry only after 24h cooldown.
 * - Everything else: eligible.
 */
export function isEligibleForRetry(
  record: FailedRecipientRecord,
  nowMs: number = Date.now(),
): boolean {
  const code = extractMetaErrorCode(record);
  if (NON_RETRYABLE_META_CODES.has(code)) return false;

  if (code === '131049') {
    if (!record.failedAt) return false;
    const failedMs = new Date(record.failedAt).getTime();
    if (!Number.isFinite(failedMs)) return false;
    return nowMs - failedMs >= FREQUENCY_CAP_RETRY_COOLDOWN_MS;
  }

  return true;
}

export interface FailureBreakdownSummary {
  total: number;
  byCode: Record<string, number>;
  otherUnmapped: number;
}

const KNOWN_BREAKDOWN_CODES = new Set(['131049', '131026', '130472']);

/**
 * Categorize all failed recipients so the breakdown ALWAYS sums exactly
 * to the top-level Failed count (e.g., 298 = 222 + 51 + 2 + 23).
 */
export function buildFailureBreakdown(
  records: FailedRecipientRecord[],
): FailureBreakdownSummary {
  const byCode: Record<string, number> = {};
  let otherUnmapped = 0;

  for (const r of records) {
    const code = extractMetaErrorCode(r);
    if (KNOWN_BREAKDOWN_CODES.has(code)) {
      byCode[code] = (byCode[code] ?? 0) + 1;
    } else {
      otherUnmapped++;
      byCode[code] = (byCode[code] ?? 0) + 1;
    }
  }

  return { total: records.length, byCode, otherUnmapped };
}
