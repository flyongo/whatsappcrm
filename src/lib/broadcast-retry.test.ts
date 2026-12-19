import { describe, expect, it } from "vitest";

import {
  BATCH_SEND_ATTEMPTS,
  FREQUENCY_CAP_RETRY_COOLDOWN_MS,
  batchRetryDelayMs,
  buildFailureBreakdown,
  isEligibleForRetry,
} from "./broadcast-retry";

describe("batchRetryDelayMs", () => {
  it("waits out a 429 for the advertised Retry-After", () => {
    expect(batchRetryDelayMs(429, "12")).toBe(12_000);
  });

  it("falls back to a fixed wait when Retry-After is missing or junk", () => {
    expect(batchRetryDelayMs(429, null)).toBe(5_000);
    expect(batchRetryDelayMs(429, "soon")).toBe(5_000);
    expect(batchRetryDelayMs(429, "0")).toBe(5_000);
    expect(batchRetryDelayMs(429, "-3")).toBe(5_000);
  });

  it("clamps an absurd Retry-After", () => {
    expect(batchRetryDelayMs(429, "86400")).toBe(120_000);
  });

  it.each([400, 401, 403, 404, 422, 500, 502, 503, 504])(
    "does not replay a %i — the batch may already have reached Meta",
    (status) => {
      expect(batchRetryDelayMs(status, "1")).toBeNull();
    },
  );

  it("allows a few attempts, not an unbounded loop", () => {
    expect(BATCH_SEND_ATTEMPTS).toBeGreaterThan(1);
    expect(BATCH_SEND_ATTEMPTS).toBeLessThan(10);
  });
});

describe("isEligibleForRetry", () => {
  it("excludes 131026 (undeliverable) and 130472 (experiment holdout)", () => {
    expect(isEligibleForRetry({ metaErrorCode: "131026" })).toBe(false);
    expect(isEligibleForRetry({ errorMessage: "Meta error 130472 holdout" })).toBe(false);
  });

  it("gates 131049 behind a 24-hour cooldown", () => {
    const now = Date.now();
    expect(
      isEligibleForRetry({ metaErrorCode: "131049", failedAt: now - 3_600_000 }, now),
    ).toBe(false);
    expect(
      isEligibleForRetry(
        { metaErrorCode: "131049", failedAt: now - FREQUENCY_CAP_RETRY_COOLDOWN_MS - 1_000 },
        now,
      ),
    ).toBe(true);
  });

  it("allows retrying unknown/transient failures", () => {
    expect(isEligibleForRetry({ errorMessage: "fetch failed" })).toBe(true);
  });
});

describe("buildFailureBreakdown", () => {
  it("always sums exactly to the total failed count (298 = 222 + 51 + 2 + 23)", () => {
    const records = [
      ...Array.from({ length: 222 }, () => ({ metaErrorCode: "131049" })),
      ...Array.from({ length: 51 }, () => ({ metaErrorCode: "131026" })),
      ...Array.from({ length: 2 }, () => ({ metaErrorCode: "130472" })),
      ...Array.from({ length: 23 }, () => ({ errorMessage: "Network timeout" })),
    ];
    const summary = buildFailureBreakdown(records);
    expect(summary.total).toBe(298);
    expect(summary.byCode["131049"]).toBe(222);
    expect(summary.byCode["131026"]).toBe(51);
    expect(summary.byCode["130472"]).toBe(2);
    expect(summary.otherUnmapped).toBe(23);
    const sum = Object.values(summary.byCode).reduce((a, b) => a + b, 0);
    expect(sum).toBe(summary.total);
  });
});
