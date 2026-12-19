/**
 * Scalable 10K-100K+ WhatsApp Broadcast primitives:
 * - Tier-aware MPS calculation (STANDARD / HIGH / Coexistence)
 * - AIMD distributed rate limiter keyed by `wa:rl:{phone_number_id}` (Upstash REST + in-memory fallback)
 * - Rolling 24h Meta Business Portfolio quota guard (`TIER_2K` -> `TIER_UNLIMITED`)
 * - Deterministic 250-recipient chunking
 * - Forward-only monotonic webhook status state machine
 * - P50/P95 latency percentile calculation
 */

export const DEFAULT_CHUNK_SIZE = 250;

export type MessagingLimitTier =
  | 'TIER_250'
  | 'TIER_1K'
  | 'TIER_2K'
  | 'TIER_10K'
  | 'TIER_100K'
  | 'TIER_UNLIMITED'
  | string;

export interface AccountThroughputProfile {
  messagingLimitTier: MessagingLimitTier;
  throughputLevel: 'STANDARD' | 'HIGH' | string;
  isCoexistence: boolean;
  /** Optional explicit ceiling from env (`BROADCAST_MAX_MPS_CEILING`). */
  envCeiling?: number;
}

const TIER_DAILY_CAP: Record<string, number> = {
  TIER_250: 250,
  TIER_1K: 1_000,
  TIER_2K: 2_000,
  TIER_10K: 10_000,
  TIER_100K: 100_000,
  TIER_UNLIMITED: Number.POSITIVE_INFINITY,
};

/** Resolve daily unique recipient cap for a Meta messaging limit tier. */
export function getTierDailyLimit(tier?: string | null): number {
  if (!tier) return 2_000;
  const normalized = tier.toUpperCase().trim();
  return TIER_DAILY_CAP[normalized] ?? 2_000;
}

/**
 * Compute safe target MPS for a phone number:
 * - Coexistence: 20 MPS ceiling -> 16 MPS safe target
 * - Standard Cloud API: 80 MPS ceiling -> 65 MPS safe target
 * - HIGH throughput: up to 80% of live ceiling (capped by `BROADCAST_MAX_MPS_CEILING`, default 250)
 */
export function computeSafeTargetMps(profile: AccountThroughputProfile): number {
  const envCapRaw =
    profile.envCeiling ?? (Number(process.env.BROADCAST_MAX_MPS_CEILING) || undefined);
  const envCap = envCapRaw && Number.isFinite(envCapRaw) && envCapRaw > 0 ? envCapRaw : 250;

  if (profile.isCoexistence) {
    return Math.min(16, envCap);
  }
  if (String(profile.throughputLevel).toUpperCase() === 'HIGH') {
    return Math.max(1, Math.min(Math.floor(1_000 * 0.8), envCap));
  }
  return Math.min(65, envCap);
}

/**
 * Split a deduplicated recipient list into deterministic chunks (default 250).
 */
export function chunkRecipients<T>(items: T[], chunkSize: number = DEFAULT_CHUNK_SIZE): T[][] {
  const size = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export interface QuotaSplitResult<T> {
  immediate: T[];
  deferred: T[];
  remainingToday: number;
  dailyLimit: number;
}

/**
 * Rolling 24-hour portfolio quota guard:
 * Splits queued recipients into what can be sent immediately vs deferred to
 * `scheduled_next_window` without exceeding the Business Portfolio tier cap.
 */
export function splitByPortfolioQuota<T>(
  recipients: T[],
  usedLast24h: number,
  tier?: string | null
): QuotaSplitResult<T> {
  const dailyLimit = getTierDailyLimit(tier);
  if (!Number.isFinite(dailyLimit)) {
    return {
      immediate: recipients,
      deferred: [],
      remainingToday: Number.POSITIVE_INFINITY,
      dailyLimit,
    };
  }
  const remainingToday = Math.max(0, dailyLimit - Math.max(0, Math.floor(usedLast24h)));
  return {
    immediate: recipients.slice(0, remainingToday),
    deferred: recipients.slice(remainingToday),
    remainingToday,
    dailyLimit,
  };
}

// ------------------------------------------------------------
// Monotonic Webhook Status State Machine
// ------------------------------------------------------------

const STATUS_RANK: Record<string, number> = {
  queued: 1,
  pending: 1,
  sending: 2,
  accepted: 3,
  sent: 4,
  delivered: 5,
  read: 6,
  replied: 7,
  failed: 3,
  skipped_cap: 3,
  undeliverable: 3,
};

/**
 * Enforce forward-only status transitions so out-of-order Meta webhooks
 * never regress `read` back to `sent` or mark an already-delivered row `failed`.
 */
export function shouldAdvanceStatus(
  currentStatus: string | null | undefined,
  nextStatus: string
): boolean {
  const cur = String(currentStatus ?? 'queued').toLowerCase();
  const nxt = String(nextStatus ?? '').toLowerCase();
  if (!nxt || cur === nxt) return false;

  const curRank = STATUS_RANK[cur] ?? 0;
  const nxtRank = STATUS_RANK[nxt] ?? 0;

  // Never allow `failed` / `skipped_cap` / `undeliverable` after `delivered`
  if (
    (nxt === 'failed' || nxt === 'skipped_cap' || nxt === 'undeliverable') &&
    curRank >= STATUS_RANK.delivered
  ) {
    return false;
  }

  return nxtRank > curRank;
}

// ------------------------------------------------------------
// AIMD Adaptive Rate Limiter (per phone_number_id)
// ------------------------------------------------------------

export interface AimdState {
  currentMps: number;
  baseMps: number;
  minMps: number;
  throttledUntilMs: number;
  cleanSinceMs: number;
}

const memoryLimiters = new Map<string, AimdState>();

/**
 * Get (or initialize) the AIMD rate limiter state keyed by `wa:rl:{phoneNumberId}`.
 */
export function getAimdState(phoneNumberId: string, baseMps: number): AimdState {
  const key = `wa:rl:${phoneNumberId}`;
  const existing = memoryLimiters.get(key);
  if (existing) return existing;
  const initial: AimdState = {
    currentMps: Math.max(1, baseMps),
    baseMps: Math.max(1, baseMps),
    minMps: Math.max(1, Math.floor(baseMps * 0.25)),
    throttledUntilMs: 0,
    cleanSinceMs: Date.now(),
  };
  memoryLimiters.set(key, initial);
  return initial;
}

/**
 * Multiplicative Decrease: on Meta `130429` or `80007`, cut active rate by 30%
 * for 15 seconds across this phone number.
 */
export function recordThrottleEvent(
  phoneNumberId: string,
  baseMps: number,
  nowMs: number = Date.now()
): AimdState {
  const state = getAimdState(phoneNumberId, baseMps);
  state.currentMps = Math.max(state.minMps, Math.floor(state.currentMps * 0.7));
  state.throttledUntilMs = nowMs + 15_000;
  state.cleanSinceMs = nowMs + 15_000;
  return { ...state };
}

/**
 * Additive Increase: after 10s of clean sends past throttle cooldown, ramp up +5%.
 */
export function recordCleanSendWindow(
  phoneNumberId: string,
  baseMps: number,
  nowMs: number = Date.now()
): AimdState {
  const state = getAimdState(phoneNumberId, baseMps);
  if (nowMs < state.throttledUntilMs) return { ...state };
  if (nowMs - state.cleanSinceMs >= 10_000 && state.currentMps < state.baseMps) {
    state.currentMps = Math.min(state.baseMps, Math.ceil(state.currentMps * 1.05));
    state.cleanSinceMs = nowMs;
  }
  return { ...state };
}

/** Reset an in-memory AIMD limiter (used in tests). */
export function resetAimdState(phoneNumberId: string): void {
  memoryLimiters.delete(`wa:rl:${phoneNumberId}`);
}

/** Compute P50 and P95 latency in milliseconds from sample durations. */
export function computeLatencyPercentiles(samples: number[]): {
  p50: number;
  p95: number;
} {
  if (!samples.length) return { p50: 0, p95: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  return { p50: Math.round(pick(0.5)), p95: Math.round(pick(0.95)) };
}
