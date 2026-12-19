/**
 * Pre-flight composer validation, INR + GST cost estimator, and live ETA calculator.
 * Pure functions — zero network or DB calls, safe for client and server components.
 */
import { computeSafeTargetMps, splitByPortfolioQuota, type AccountThroughputProfile } from './whatsapp/broadcast-scale';

export const DEFAULT_MARKETING_RATE_INR = 0.8631;
export const DEFAULT_GST_RATE = 0.18;

export interface PreflightCounts {
  totalRows: number;
  validUnique: number;
  duplicatesRemoved: number;
  optedOut: number;
  knownUndeliverable: number;
  eligibleToSend: number;
  normalizedPhones: string[];
}

/** Normalize a raw phone string to digits-only E.164 (without leading +). */
export function normalizeToE164Digits(raw: string): string | null {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  if (digits.length === 10) return `91${digits}`; // Default India +91 for 10-digit local numbers
  return digits;
}

/**
 * Compute instant pre-flight audience counts before launch:
 * - Total Rows
 * - Valid Unique
 * - Duplicates Removed
 * - Opted Out (`wa_opt_outs`)
 * - Known Undeliverable (`131026`)
 * - Eligible to Send
 */
export function computePreflightCounts(
  rawPhones: string[],
  optedOutSet: Set<string> = new Set(),
  undeliverableSet: Set<string> = new Set(),
): PreflightCounts {
  const seen = new Set<string>();
  const normalizedPhones: string[] = [];
  let duplicatesRemoved = 0;
  let optedOut = 0;
  let knownUndeliverable = 0;

  for (const raw of rawPhones) {
    const norm = normalizeToE164Digits(raw);
    if (!norm) continue;
    if (seen.has(norm)) {
      duplicatesRemoved++;
      continue;
    }
    seen.add(norm);
    if (optedOutSet.has(norm)) {
      optedOut++;
      continue;
    }
    if (undeliverableSet.has(norm)) {
      knownUndeliverable++;
      continue;
    }
    normalizedPhones.push(norm);
  }

  return {
    totalRows: rawPhones.length,
    validUnique: seen.size,
    duplicatesRemoved,
    optedOut,
    knownUndeliverable,
    eligibleToSend: normalizedPhones.length,
    normalizedPhones,
  };
}

export interface BroadcastCostEstimate {
  recipients: number;
  rateInr: number;
  subtotalInr: number;
  gstInr: number;
  totalInr: number;
}

/** Estimate INR marketing broadcast cost + 18% GST. */
export function estimateBroadcastCostInr(
  recipients: number,
  rateInr: number = DEFAULT_MARKETING_RATE_INR,
  gstRate: number = DEFAULT_GST_RATE,
): BroadcastCostEstimate {
  const count = Math.max(0, Math.floor(recipients));
  const subtotalInr = Number((count * rateInr).toFixed(2));
  const gstInr = Number((subtotalInr * gstRate).toFixed(2));
  const totalInr = Number((subtotalInr + gstInr).toFixed(2));
  return { recipients: count, rateInr, subtotalInr, gstInr, totalInr };
}

/** Estimate finish time in seconds at the account's safe target MPS. */
export function estimateFinishSeconds(recipients: number, profile: AccountThroughputProfile): number {
  if (recipients <= 0) return 0;
  const mps = Math.max(1, computeSafeTargetMps(profile));
  return Math.max(1, Math.ceil(recipients / mps));
}

/** Format ETA seconds into human-readable string (`~5s`, `~31s`, `~2.6m`). */
export function formatEta(seconds: number): string {
  if (seconds <= 0) return '0s';
  if (seconds < 60) return `~${Math.round(seconds)}s`;
  return `~${(seconds / 60).toFixed(1)}m`;
}

/** Combined pre-flight quota & ETA preview for the composer card. */
export function buildPreflightSummary(
  eligiblePhones: string[],
  usedLast24h: number,
  profile: AccountThroughputProfile,
) {
  const targetMps = computeSafeTargetMps(profile);
  const quota = splitByPortfolioQuota(eligiblePhones, usedLast24h, profile.messagingLimitTier);
  const etaSeconds = estimateFinishSeconds(quota.immediate.length, profile);
  const cost = estimateBroadcastCostInr(quota.immediate.length);
  return {
    targetMps,
    sendingNow: quota.immediate.length,
    deferredNext24h: quota.deferred.length,
    remainingToday: quota.remainingToday,
    dailyLimit: quota.dailyLimit,
    etaSeconds,
    etaLabel: formatEta(etaSeconds),
    cost,
  };
}
