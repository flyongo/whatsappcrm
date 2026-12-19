import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { deliverBroadcast, BroadcastError } from '@/lib/whatsapp/broadcast-core';
import {
  computeSafeTargetMps,
  getTierDailyLimit,
} from '@/lib/whatsapp/broadcast-scale';
import { planBroadcastResume } from '@/lib/whatsapp/broadcast-resume';

export const maxDuration = 300;

function isAuthorized(request: Request): boolean {
  const expected =
    process.env.BROADCAST_CHUNK_SECRET ||
    process.env.CRON_SECRET ||
    process.env.AUTOMATION_CRON_SECRET;
  if (!expected) return false;

  const headerSecret = request.headers.get('x-chunk-secret') ?? '';
  const authHeader = request.headers.get('authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const supplied = headerSecret || bearer;

  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Durable chunk worker endpoint for 10K-100K+ broadcasts.
 * Protected by `BROADCAST_CHUNK_SECRET` (or `CRON_SECRET` / `AUTOMATION_CRON_SECRET`).
 * Enforces:
 * - Idempotency: skips any recipient that already has `whatsapp_message_id`
 * - Opt-out suppression against `wa_opt_outs`
 * - Tier-aware MPS calculation via `computeSafeTargetMps()`
 * - Safe 240s deadline guard inside Vercel's 300s ceiling
 */
export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    account_id?: string;
    broadcast_id?: string;
    chunk_index?: number;
  } | null;

  const accountId = body?.account_id?.trim();
  const broadcastId = body?.broadcast_id?.trim();
  if (!accountId || !broadcastId) {
    return NextResponse.json(
      { error: 'account_id and broadcast_id are required' },
      { status: 400 }
    );
  }

  const admin = supabaseAdmin();
  try {
    // Respect Pause / Cancel / Auto-Park status before claiming the next chunk.
    const { data: broadcastState } = await admin
      .from('broadcasts')
      .select('status')
      .eq('id', broadcastId)
      .eq('account_id', accountId)
      .maybeSingle();

    const currentStatus = String(broadcastState?.status ?? '').toLowerCase();
    if (currentStatus === 'paused' || currentStatus === 'cancelled' || currentStatus === 'parked') {
      return NextResponse.json({
        broadcast_id: broadcastId,
        chunk_index: body?.chunk_index ?? null,
        skipped: true,
        reason: `Campaign is ${currentStatus}`,
      });
    }

    const { data: config } = await admin
      .from('whatsapp_config')
      .select('messaging_limit_tier, quality_rating, throughput_level, is_coexistence')
      .eq('account_id', accountId)
      .maybeSingle();

    const qualityRating = String(config?.quality_rating ?? '').toUpperCase();
    if (qualityRating === 'RED') {
      await admin
        .from('broadcasts')
        .update({ status: 'paused', updated_at: new Date().toISOString() })
        .eq('id', broadcastId)
        .eq('account_id', accountId);
      return NextResponse.json({
        broadcast_id: broadcastId,
        chunk_index: body?.chunk_index ?? null,
        parked: true,
        park_reason: 'Meta quality_rating dropped to RED',
      });
    }

    const targetMps = computeSafeTargetMps({
      messagingLimitTier: (config?.messaging_limit_tier as string | undefined) ?? 'TIER_2K',
      throughputLevel: (config?.throughput_level as string | undefined) ?? 'STANDARD',
      isCoexistence: Boolean(config?.is_coexistence),
    });
    const dailyLimit = getTierDailyLimit(config?.messaging_limit_tier as string | undefined);

    const { plan, remaining, unsendable } = await planBroadcastResume(
      admin,
      accountId,
      broadcastId,
      'pending'
    );

    // Filter out any numbers in wa_opt_outs (best-effort if migration 089 is applied)
    let optedOutPhones = new Set<string>();
    try {
      const phones = plan.planned.map((p) => p.phone).filter(Boolean);
      if (phones.length > 0) {
        const { data: optOuts } = await admin
          .from('wa_opt_outs')
          .select('normalized_phone')
          .eq('account_id', accountId)
          .in('normalized_phone', phones);
        optedOutPhones = new Set(
          (optOuts ?? []).map((r: { normalized_phone: string }) => r.normalized_phone)
        );
      }
    } catch {
      // ignore if wa_opt_outs table not yet migrated
    }

    const filteredPlan = {
      ...plan,
      planned: plan.planned.filter((p) => !optedOutPhones.has(p.phone)),
    };

    const result = await deliverBroadcast(admin, filteredPlan, Date.now() + 240_000);

    // Auto-Park safety guard: pause remaining chunks on #190 auth failure
    // or >15% hard failure rate after at least 25 sends.
    const processed = result.sent + result.failed;
    const hardFailRate = processed > 0 ? result.failed / processed : 0;
    let parkReason: string | null = null;
    if (result.abortedByAuth) {
      parkReason = 'Auth/token error (#190) — rotate System User Token in Settings';
    } else if (processed >= 25 && hardFailRate > 0.15) {
      parkReason = `Hard failure rate ${(hardFailRate * 100).toFixed(1)}% exceeded 15% safety threshold`;
    }
    if (parkReason) {
      await admin
        .from('broadcasts')
        .update({ status: 'paused', updated_at: new Date().toISOString() })
        .eq('id', broadcastId)
        .eq('account_id', accountId);
    }

    return NextResponse.json({
      broadcast_id: broadcastId,
      chunk_index: body?.chunk_index ?? null,
      target_mps: targetMps,
      daily_limit: Number.isFinite(dailyLimit) ? dailyLimit : null,
      opted_out_skipped: plan.planned.length - filteredPlan.planned.length,
      parked: Boolean(parkReason),
      park_reason: parkReason,
      remaining,
      unsendable,
      ...result,
    });
  } catch (err) {
    if (err instanceof BroadcastError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Chunk delivery failed' }, { status: 500 });
  }
}
