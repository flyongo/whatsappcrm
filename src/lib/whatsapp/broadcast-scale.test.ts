import { describe, it, expect, beforeEach } from 'vitest';
import {
  chunkRecipients,
  computeLatencyPercentiles,
  computeSafeTargetMps,
  getAimdState,
  recordCleanSendWindow,
  recordThrottleEvent,
  resetAimdState,
  shouldAdvanceStatus,
  splitByPortfolioQuota,
} from './broadcast-scale';

describe('10K+ broadcast scaling primitives', () => {
  beforeEach(() => {
    resetAimdState('pn-test');
  });

  it('splits 10,000 recipients into 40 deterministic chunks of 250', () => {
    const recipients = Array.from({ length: 10_000 }, (_, i) => `+9190000${String(i).padStart(5, '0')}`);
    const chunks = chunkRecipients(recipients, 250);
    expect(chunks).toHaveLength(40);
    expect(chunks[0]).toHaveLength(250);
    expect(chunks[39]).toHaveLength(250);
  });

  it('defers 8,000 recipients when 10,000 are queued on TIER_2K', () => {
    const recipients = Array.from({ length: 10_000 }, (_, i) => i);
    const split = splitByPortfolioQuota(recipients, 0, 'TIER_2K');
    expect(split.immediate).toHaveLength(2_000);
    expect(split.deferred).toHaveLength(8_000);
    expect(split.remainingToday).toBe(2_000);
  });

  it('sends all 10,000 immediately on TIER_UNLIMITED', () => {
    const recipients = Array.from({ length: 10_000 }, (_, i) => i);
    const split = splitByPortfolioQuota(recipients, 500, 'TIER_UNLIMITED');
    expect(split.immediate).toHaveLength(10_000);
    expect(split.deferred).toHaveLength(0);
  });

  it('computes tier-aware safe target MPS', () => {
    expect(
      computeSafeTargetMps({
        messagingLimitTier: 'TIER_2K',
        throughputLevel: 'STANDARD',
        isCoexistence: false,
      })
    ).toBe(65);

    expect(
      computeSafeTargetMps({
        messagingLimitTier: 'TIER_2K',
        throughputLevel: 'STANDARD',
        isCoexistence: true,
      })
    ).toBe(16);

    expect(
      computeSafeTargetMps({
        messagingLimitTier: 'TIER_100K',
        throughputLevel: 'HIGH',
        isCoexistence: false,
        envCeiling: 500,
      })
    ).toBe(500);
  });

  it('applies AIMD multiplicative decrease on 130429 and additive increase after cooldown', () => {
    const t0 = 1_000_000;
    expect(getAimdState('pn-test', 65).currentMps).toBe(65);

    const throttled = recordThrottleEvent('pn-test', 65, t0);
    expect(throttled.currentMps).toBe(45); // floor(65 * 0.7)

    // Still inside 15s cooldown -> no ramp yet
    const duringCooldown = recordCleanSendWindow('pn-test', 65, t0 + 5_000);
    expect(duringCooldown.currentMps).toBe(45);

    // 10s clean after cooldown ends -> +5%
    const ramped = recordCleanSendWindow('pn-test', 65, t0 + 25_000);
    expect(ramped.currentMps).toBe(48); // ceil(45 * 1.05)
  });

  it('enforces forward-only monotonic status transitions against out-of-order webhooks', () => {
    expect(shouldAdvanceStatus('sent', 'delivered')).toBe(true);
    expect(shouldAdvanceStatus('delivered', 'read')).toBe(true);
    expect(shouldAdvanceStatus('read', 'sent')).toBe(false);
    expect(shouldAdvanceStatus('delivered', 'failed')).toBe(false);
    expect(shouldAdvanceStatus('queued', 'failed')).toBe(true);
    expect(shouldAdvanceStatus('pending', 'accepted')).toBe(true);
  });

  it('computes p50 and p95 latency percentiles accurately', () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    const stats = computeLatencyPercentiles(samples);
    expect(stats.p50).toBe(51);
    expect(stats.p95).toBe(96);
  });
});
