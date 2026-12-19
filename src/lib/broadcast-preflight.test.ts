import { describe, expect, it } from 'vitest';
import {
  buildPreflightSummary,
  computePreflightCounts,
  estimateBroadcastCostInr,
  formatEta,
} from './broadcast-preflight';

describe('broadcast-preflight', () => {
  it('computes accurate validation, dedupe, opt-out, and 131026 counts', () => {
    const raw = [
      '+91 98765 43210',
      '9876543210', // duplicate after +91 normalization
      '919999988888', // opted out
      '918888877777', // known 131026 undeliverable
      '917777766666', // eligible
      'invalid', // invalid
    ];
    const counts = computePreflightCounts(
      raw,
      new Set(['919999988888']),
      new Set(['918888877777']),
    );
    expect(counts.totalRows).toBe(6);
    expect(counts.validUnique).toBe(4);
    expect(counts.duplicatesRemoved).toBe(1);
    expect(counts.optedOut).toBe(1);
    expect(counts.knownUndeliverable).toBe(1);
    expect(counts.eligibleToSend).toBe(2);
    expect(counts.normalizedPhones).toEqual(['919876543210', '917777766666']);
  });

  it('estimates INR marketing cost + 18% GST accurately', () => {
    const cost = estimateBroadcastCostInr(1000);
    expect(cost.subtotalInr).toBe(863.1);
    expect(cost.gstInr).toBe(155.36);
    expect(cost.totalInr).toBe(1018.46);
  });

  it('computes quota split and ETA labels for 300, 2000, and 10000 at 65 MPS', () => {
    const profile = {
      messagingLimitTier: 'TIER_2K',
      throughputLevel: 'STANDARD',
      isCoexistence: false,
    };
    const phones300 = Array.from({ length: 300 }, (_, i) => `9190000${String(i).padStart(5, '0')}`);
    const s300 = buildPreflightSummary(phones300, 0, profile);
    expect(s300.etaLabel).toBe('~5s');

    const phones10k = Array.from({ length: 10_000 }, (_, i) => `9190000${String(i).padStart(5, '0')}`);
    const s10k = buildPreflightSummary(phones10k, 0, profile);
    expect(s10k.sendingNow).toBe(2000);
    expect(s10k.deferredNext24h).toBe(8000);
    expect(formatEta(154)).toBe('~2.6m');
  });
});
