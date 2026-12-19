'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { Broadcast, BroadcastRecipient, RecipientStatus } from '@/types';
import { buildFailureBreakdown, isEligibleForRetry } from '@/lib/broadcast-retry';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ArrowLeft,
  Loader2,
  Users,
  Send,
  CheckCheck,
  Eye,
  AlertCircle,
  MessageCircle,
  Filter,
  Download,
  ChevronDown,
  Trash2,
  PlayCircle,
  RotateCcw,
  Repeat,
  CalendarClock,
  MousePointerClick,
  Link2,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import {
  getBroadcastStatus,
  getRecipientStatus,
} from '@/lib/broadcast-status';
import { isBroadcastDeliveryInFlight } from '@/lib/whatsapp/broadcast-delivery-lease';
import { useTranslations } from 'next-intl';
import { BroadcastApprovalPanel } from '@/components/broadcasts/broadcast-approval-panel';

interface StatCardProps {
  label: string;
  value: number;
  total: number;
  icon: React.ReactNode;
  color: string;
}

function explainBroadcastFailure(raw: string | null | undefined): {
  title: string;
  hint: string;
} {
  const msg = (raw || '').trim();
  if (!msg) {
    return {
      title: 'Unknown delivery failure',
      hint: 'Check Meta Business Manager message logs or retry failed recipients.',
    };
  }
  if (/131026|not a whatsapp|undeliverable/i.test(msg)) {
    return {
      title: 'Undeliverable / Not on WhatsApp (131026)',
      hint: 'Recipient number is not registered on WhatsApp or blocked business messages.',
    };
  }
  if (/131047|re-engagement/i.test(msg)) {
    return {
      title: '24h Customer Service Window Closed (131047)',
      hint: 'Use an approved Meta template instead of a free-form session message.',
    };
  }
  if (/131050|marketing.*opt|stopped|opt-?out/i.test(msg)) {
    return {
      title: 'Recipient Opted Out / Marketing Stopped (131050)',
      hint: 'User opted out of marketing messages; keep on DND list.',
    };
  }
  if (/131049|ecosystem|frequency|healthy ecosystem/i.test(msg)) {
    return {
      title: 'Meta Frequency Cap Reached (131049)',
      hint: 'Meta paused marketing delivery to protect user engagement; retry later.',
    };
  }
  if (/130472|experiment/i.test(msg)) {
    return {
      title: 'Meta Experiment Holdout (130472)',
      hint: 'Recipient is in a Meta control/experiment group and cannot receive this send.',
    };
  }
  if (/132000|132001|132012|template|parameter/i.test(msg)) {
    return {
      title: 'Template / Variable Mismatch (132000)',
      hint: 'Verify template approval status, language code, and {{1}} variable values.',
    };
  }
  if (/190|oauth|access token|expired/i.test(msg)) {
    return {
      title: 'Meta Access Token Expired (190)',
      hint: 'Update your permanent System User Token in Settings → WhatsApp.',
    };
  }
  return {
    title: msg.slice(0, 90),
    hint: 'Review the recipient row error details or retry failed sends.',
  };
}

function StatCard({
  label,
  value,
  total,
  icon,
  color,
  active,
  onClick,
}: StatCardProps & { active?: boolean; onClick?: () => void }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left rounded-xl border p-4 transition-all duration-150 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
        active
          ? 'border-primary bg-primary/5 ring-2 ring-primary/25 shadow-sm'
          : 'border-border bg-card hover:border-primary/40 hover:shadow-md'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${color}`}>
          {icon}
        </div>
        <span className="text-xs font-medium text-muted-foreground">{pct}%</span>
      </div>
      <p className="mt-3 text-2xl font-bold text-foreground">{value.toLocaleString()}</p>
      <div className="flex items-center justify-between gap-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        {active && (
          <span className="text-[10px] font-semibold text-primary">Filtered</span>
        )}
      </div>
    </button>
  );
}

interface FunnelStep {
  label: string;
  value: number;
  color: string;
}

/**
 * Pure-CSS funnel chart: decreasing-width rounded bars.
 * Width is relative to the largest step (typically Sent) so we
 * always render a full bar at the top and proportional tails.
 */
function FunnelChart({ steps }: { steps: FunnelStep[] }) {
  const t = useTranslations('Broadcasts.detail');
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-4 text-sm font-medium text-foreground">{t('funnel')}</h3>
      <div className="space-y-2">
        {steps.map((step) => {
          const pctOfMax = Math.max(4, Math.round((step.value / max) * 100));
          const pctOfSent =
            steps[0].value > 0
              ? Math.round((step.value / steps[0].value) * 100)
              : 0;
          return (
            <div key={step.label} className="flex items-center gap-3">
              <span className="w-20 shrink-0 text-xs font-medium text-muted-foreground">
                {step.label}
              </span>
              <div className="h-6 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-6 rounded-full ${step.color} transition-[width] duration-500`}
                  style={{ width: `${pctOfMax}%` }}
                />
              </div>
              <span className="w-24 shrink-0 text-right text-xs font-semibold tabular-nums text-foreground">
                {step.value.toLocaleString()}
                <span className="ml-1 font-normal text-muted-foreground">
                  ({pctOfSent}%)
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const RECIPIENT_STATUSES: readonly RecipientStatus[] = [
  'pending',
  'sent',
  'delivered',
  'read',
  'replied',
  'failed',
];

/**
 * CSV export helper — RFC 4180 quoting. Quote every field so
 * commas/newlines/quotes round-trip cleanly.
 */
function toCsv(rows: string[][]): string {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(escape).join(',')).join('\n');
}

function downloadBlob(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function BroadcastDetailPage() {
  const params = useParams();
  const router = useRouter();
  const t = useTranslations('Broadcasts.detail');
  const tStatus = useTranslations('Broadcasts.status');
  const broadcastId = params.id as string;

  const [broadcast, setBroadcast] = useState<(Broadcast & {
    effective_mps?: number | null;
    p50_latency_ms?: number | null;
    p95_latency_ms?: number | null;
    throttled_130429?: number | null;
    quota_deferred_count?: number | null;
    estimated_eta_sec?: number | null;
  }) | null>(null);
  const [recipients, setRecipients] = useState<(BroadcastRecipient & { failed_at?: string | null; meta_error_code?: string | null })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<RecipientStatus | 'all'>(
    'all',
  );
  const [metaCategory, setMetaCategory] = useState<'Marketing' | 'Utility' | 'Authentication'>('Marketing');
  const [billingSource, setBillingSource] = useState<'meta_api' | 'rate_card'>('rate_card');
  const [metaApiCost, setMetaApiCost] = useState<number | null>(null);
  const [metaApiConversations, setMetaApiConversations] = useState<number | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);

  const loadMetaBilling = useCallback(async () => {
    setBillingLoading(true);
    try {
      const res = await fetch(`/api/broadcasts/${encodeURIComponent(broadcastId)}/billing`);
      if (!res.ok) return;
      const d = await res.json();
      if (d.category === 'Marketing' || d.category === 'Utility' || d.category === 'Authentication') {
        setMetaCategory(d.category);
      }
      if (d.source === 'meta_api' || d.source === 'rate_card') {
        setBillingSource(d.source);
      }
      setMetaApiCost(typeof d.metaApiCost === 'number' ? d.metaApiCost : null);
      setMetaApiConversations(
        typeof d.metaApiConversations === 'number' ? d.metaApiConversations : null,
      );
    } finally {
      setBillingLoading(false);
    }
  }, [broadcastId]);

  useEffect(() => {
    void loadMetaBilling();
  }, [loadMetaBilling]);

  function selectStatFilter(next: RecipientStatus | 'all') {
    setStatusFilter(next);
    document.getElementById('recipients-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deliveryInFlight, setDeliveryInFlight] = useState(false);
  const [resumingScope, setResumingScope] = useState<
    'pending' | 'failed' | null
  >(null);

  const fetchData = useCallback(async () => {
    try {
      const supabase = createClient();

      const { data: bc, error: bcError } = await supabase
        .from('broadcasts')
        .select('*')
        .eq('id', broadcastId)
        .single();

      if (bcError) throw bcError;
      setBroadcast(bc);
      setDeliveryInFlight(await isBroadcastDeliveryInFlight(supabase, broadcastId));

      const recs = await fetchAllPages<BroadcastRecipient>((from, to) =>
        supabase
          .from('broadcast_recipients')
          .select('*, contact:contacts(*)')
          .eq('broadcast_id', broadcastId)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to),
      );
      setRecipients(recs);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('notFound'));
    } finally {
      setLoading(false);
    }
  }, [broadcastId, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const statusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { status } of recipients) counts.set(status, (counts.get(status) ?? 0) + 1);
    return counts;
  }, [recipients]);

  const filteredRecipients = useMemo(
    () =>
      statusFilter === 'all'
        ? recipients
        : recipients.filter((r) => r.status === statusFilter),
    [recipients, statusFilter],
  );

  // ── Realtime auto-refresh ──────────────────────────────────────────────────
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isActiveStatus = (s: string | undefined) =>
    s === 'sending' || s === 'scheduled' || s === 'pending';

  // Lightweight stat-only refresh (no full recipient reload)
  const refreshBroadcastRow = useCallback(async () => {
    const supabase = createClient();
    const { data: bc } = await supabase
      .from('broadcasts')
      .select('*')
      .eq('id', broadcastId)
      .single();
    if (bc) {
      setBroadcast(bc);
      setLastRefreshed(new Date());
      if (isActiveStatus(bc.status))
        setDeliveryInFlight(await isBroadcastDeliveryInFlight(supabase, broadcastId));
    }
  }, [broadcastId]);

  // Full refresh — polling & manual button both call this
  const refreshAll = useCallback(async () => {
    await fetchData();
    setLastRefreshed(new Date());
  }, [fetchData]);

  // Start/stop polling based on status
  const syncPolling = useCallback((s: string | undefined) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    if (!isActiveStatus(s)) return;
    pollTimerRef.current = setInterval(() => { void refreshAll(); }, 10_000);
  }, [refreshAll]);

  // Supabase Realtime subscription
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`broadcast-detail-${broadcastId}`)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'broadcasts',
        filter: `id=eq.${broadcastId}`,
      }, (payload) => {
        const updated = payload.new as Broadcast;
        setBroadcast(updated);
        setLastRefreshed(new Date());
        if (!isActiveStatus(updated.status)) {
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        }
        void refreshAll();
      })
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'broadcast_recipients',
        filter: `broadcast_id=eq.${broadcastId}`,
      }, () => { void refreshBroadcastRow(); })
      .subscribe((status) => setRealtimeConnected(status === 'SUBSCRIBED'));

    return () => { void supabase.removeChannel(channel); };
  }, [broadcastId, refreshAll, refreshBroadcastRow]);

  // Keep polling in sync with status
  useEffect(() => {
    syncPolling(broadcast?.status);
    return () => { if (pollTimerRef.current) clearInterval(pollTimerRef.current); };
  }, [broadcast?.status, syncPolling]);
  // ──────────────────────────────────────────────────────────────────────────

  function handleExport() {
    if (!broadcast) return;
    const header = [
      t('table.contact'),
      t('table.phone'),
      t('table.status'),
      t('table.sent'),
      t('table.delivered'),
      t('table.read'),
      t('table.error'),
    ];
    const rows = recipients.map((r) => [
      r.contact?.name ?? '',
      r.contact?.phone ?? '',
      r.status,
      r.sent_at ?? '',
      r.delivered_at ?? '',
      r.read_at ?? '',
      r.error_message ?? '',
    ]);
    const csv = toCsv([header, ...rows]);
    const safeName = broadcast.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    downloadBlob(`broadcast-${safeName}-${broadcastId.slice(0, 8)}.csv`, csv);
  }

  /**
   * Hand the leftovers to the server (issue #472).
   *
   * The wizard's send loop lives in the tab that started the campaign,
   * so navigating away strands the rest as 'pending' with the broadcast
   * stuck 'sending'. This is the recovery, and the same call retries
   * failed recipients.
   */
  async function handleResume(scope: 'pending' | 'failed') {
    setResumingScope(scope);
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcastId}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(
          t('toastResumeFailed', {
            error: payload?.error || `HTTP ${res.status}`,
          }),
        );
        return;
      }

      toast.success(
        payload.remaining > 0
          ? t('toastResumeStartedCapped', {
              count: payload.resuming,
              remaining: payload.remaining,
            })
          : t('toastResumeStarted', { count: payload.resuming }),
      );
      // Delivery runs server-side after the 202, so the counts here are
      // a snapshot — reload to pick up the first of it.
      await fetchData();
    } catch (err) {
      toast.error(
        t('toastResumeFailed', {
          error: err instanceof Error ? err.message : t('unknownError'),
        }),
      );
    } finally {
      setResumingScope(null);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    const supabase = createClient();
    // broadcast_recipients cascades on broadcasts.id (migration 001), so a
    // single delete is sufficient — the aggregate trigger in migration 003
    // is defined on broadcast_recipients but fires only on its own row
    // changes, not on a cascaded drop of the parent row.
    const { error: delErr } = await supabase
      .from('broadcasts')
      .delete()
      .eq('id', broadcastId);
    setDeleting(false);
    if (delErr) {
      toast.error(t('toastFailedDelete', { error: delErr.message }));
      return;
    }
    toast.success(t('toastDeleted'));
    router.push('/broadcasts');
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !broadcast) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-red-400">{error ?? t('notFound')}</p>
        <Button variant="outline" aria-label="Back to broadcasts"
            onClick={() => router.push('/broadcasts')}>
          {t('backToBroadcasts')}
        </Button>
      </div>
    );
  }

  const status = getBroadcastStatus(broadcast.status);

  const pendingCount = recipients.filter((r) => r.status === 'pending').length;
  const failedRecipients = recipients.filter((r) => r.status === 'failed');
  const failures = failedRecipients.map((r) => ({
    errorMessage: r.error_message,
    metaErrorCode: r.meta_error_code,
    failedAt: r.failed_at,
  }));
  const eligibleRetryCount = failures.filter((r) => isEligibleForRetry(r)).length;
  const failureBreakdownSummary = buildFailureBreakdown(failures);
  const telemetry = [
    ['Throughput', broadcast.effective_mps, ' msg/s'],
    ['Latency p50', broadcast.p50_latency_ms, ' ms'],
    ['Latency p95', broadcast.p95_latency_ms, ' ms'],
    ['Rate limit hits', broadcast.throttled_130429, ''],
    ['Quota deferred', broadcast.quota_deferred_count, ''],
    ['ETA', broadcast.estimated_eta_sec, ' s'],
  ] as const;
  const failureBreakdown = (() => {
    const failed = failedRecipients;
    if (failed.length === 0) return [];
    const groups = new Map<
      string,
      { raw: string; count: number; title: string; hint: string }
    >();
    for (const r of failed) {
      const raw = (r.error_message || 'Unknown error').trim();
      const explained = explainBroadcastFailure(raw);
      const groupKey = explained.title;
      const existing = groups.get(groupKey);
      if (existing) {
        existing.count += 1;
      } else {
        groups.set(groupKey, { raw, count: 1, ...explained });
      }
    }
    return Array.from(groups.values()).sort((a, b) => b.count - a.count);
  })();
  // A campaign whose tab went away sits in 'sending' with recipients
  // still pending and nothing left to move them. Name that state rather
  // than leaving a permanently pulsing "sending" badge.
  const isStalled = broadcast.status === 'sending' && pendingCount > 0;

  const funnelSteps: FunnelStep[] = [
    { label: t('stats.sent'), value: broadcast.sent_count, color: 'bg-primary' },
    { label: t('stats.delivered'), value: broadcast.delivered_count, color: 'bg-teal-500' },
    { label: t('stats.read'), value: broadcast.read_count, color: 'bg-blue-500' },
    { label: t('stats.replied'), value: broadcast.replied_count, color: 'bg-indigo-500' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <Button
            variant="outline"
            size="icon"
            onClick={() => router.push('/broadcasts')}
            className="border-border"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-foreground">{broadcast.name}</h1>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${status.classes}`}
              >
                {tStatus(status.label)}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span>{t('template', { name: broadcast.template_name })}</span>
              <span>-</span>
              <span>
                {t('createdAt', { date: new Date(broadcast.created_at).toLocaleDateString() })}
              </span>
              {broadcast.scheduled_at && (
                <span className="inline-flex items-center gap-1 text-xs text-primary">
                  <CalendarClock className="h-3.5 w-3.5" />
                  {new Date(broadcast.scheduled_at).toLocaleString()}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Live / Offline indicator + manual refresh */}
          <div className="flex items-center gap-1.5">
            {isActiveStatus(broadcast.status) ? (
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${realtimeConnected ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${realtimeConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`} />
                {realtimeConnected ? 'Live' : 'Connecting…'}
              </span>
            ) : realtimeConnected ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <Wifi className="h-3 w-3" />
                Connected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <WifiOff className="h-3 w-3" />
                Offline
              </span>
            )}
            {lastRefreshed && (
              <span className="text-[10px] text-muted-foreground hidden sm:inline">
                Updated {lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshAll()}
            className="border-border text-foreground h-7 px-2"
            title="Refresh now"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          {broadcast.status !== 'draft' && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-border text-foreground"
                  />
                }
              >
                <Repeat className="mr-1.5 h-3.5 w-3.5 text-primary" />
                {t('retargetButton')}
                <ChevronDown className="ml-1.5 h-3.5 w-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() =>
                    router.push(
                      `/broadcasts/new?retarget_broadcast=${broadcastId}&segment=delivered_not_replied`,
                    )
                  }
                >
                  {t('retargetDeliveredNotReplied')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    router.push(
                      `/broadcasts/new?retarget_broadcast=${broadcastId}&segment=not_read`,
                    )
                  }
                >
                  {t('retargetNotRead')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    router.push(
                      `/broadcasts/new?retarget_broadcast=${broadcastId}&segment=read`,
                    )
                  }
                >
                  {t('retargetRead')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    router.push(
                      `/broadcasts/new?retarget_broadcast=${broadcastId}&segment=failed`,
                    )
                  }
                >
                  {t('retargetFailed')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

        {/* Delete — inline-confirm pattern matches the pipeline-settings
            "Delete Pipeline" flow. Mid-send broadcasts can't be deleted
            because orphaning in-flight Meta messages would leave the
            funnel inconsistent. */}
        {confirmDelete ? (
          <div className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-sm">
            <span className="text-red-300">{t('deletePrompt')}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmDelete(false)}
              disabled={deleting}
              className="h-7 border-border bg-transparent text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              size="sm"
              onClick={handleDelete}
              disabled={deleting}
              className="h-7 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? t('deleting') : t('confirm')}
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={broadcast.status === 'sending'}
            onClick={() => setConfirmDelete(true)}
            title={
              broadcast.status === 'sending'
                ? t('cannotDeleteSending')
                : t('deleteHover')
            }
            className="border-red-500/30 bg-transparent text-red-400 hover:bg-red-500/10 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('delete')}
          </Button>
        )}
        </div>
      </div>

      {/* Resume / retry (issue #472). Only rendered when there is
          actually something outstanding. */}
      {!deliveryInFlight && (pendingCount > 0 || eligibleRetryCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
          <div className="text-sm">
            <p className="font-medium text-foreground">
              {isStalled ? t('resumeStalledTitle') : t('resumeTitle')}
            </p>
            <p className="mt-0.5 text-muted-foreground">
              {isStalled
                ? t('resumeStalledHint', { count: pendingCount })
                : t('resumeHint', { count: eligibleRetryCount })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pendingCount > 0 && (
              <Button
                size="sm"
                onClick={() => handleResume('pending')}
                disabled={resumingScope !== null}
              >
                {resumingScope === 'pending' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlayCircle className="h-3.5 w-3.5" />
                )}
                {t('resumePending', { count: pendingCount })}
              </Button>
            )}
            {eligibleRetryCount > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleResume('failed')}
                disabled={resumingScope !== null}
                className="border-border text-muted-foreground hover:bg-muted"
              >
                {resumingScope === 'failed' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {t('retryFailed', { count: eligibleRetryCount })}
              </Button>
            )}
          </div>
        </div>
      )}

      {broadcast.status === 'draft' && <BroadcastApprovalPanel broadcastId={broadcast.id} />}

      <section className="rounded-xl border bg-card p-4 text-sm">
        <p><strong>{recipients.filter((r) => r.status === 'sent').length.toLocaleString()} awaiting delivery</strong></p>
        <p className="text-muted-foreground">Sent means the API accepted the message. Delivery remains unconfirmed until Meta sends a delivery or read webhook.</p>
        {telemetry.some(([, value]) => value != null) && (
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t pt-3">
            {telemetry.map(([label, value, unit]) => value != null && (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-semibold tabular-nums">{value.toLocaleString()}{unit}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {/* Stats — 6 clickable cards: Total / Sent / Delivered / Read / Replied / Failed */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard
          label={t('stats.totalRecipients')}
          value={broadcast.total_recipients}
          total={broadcast.total_recipients}
          icon={<Users className="h-4 w-4" />}
          color="bg-muted text-muted-foreground"
          active={statusFilter === 'all'}
          onClick={() => selectStatFilter('all')}
        />
        <StatCard
          label={t('stats.sent')}
          value={broadcast.sent_count}
          total={broadcast.total_recipients}
          icon={<Send className="h-4 w-4" />}
          color="bg-primary/10 text-primary"
          active={statusFilter === 'sent'}
          onClick={() => selectStatFilter('sent')}
        />
        <StatCard
          label={t('stats.delivered')}
          value={broadcast.delivered_count}
          total={broadcast.total_recipients}
          icon={<CheckCheck className="h-4 w-4" />}
          color="bg-teal-500/10 text-teal-400"
          active={statusFilter === 'delivered'}
          onClick={() => selectStatFilter('delivered')}
        />
        <StatCard
          label={t('stats.read')}
          value={broadcast.read_count}
          total={broadcast.total_recipients}
          icon={<Eye className="h-4 w-4" />}
          color="bg-blue-500/10 text-blue-400"
          active={statusFilter === 'read'}
          onClick={() => selectStatFilter('read')}
        />
        <StatCard
          label={t('stats.replied')}
          value={broadcast.replied_count}
          total={broadcast.total_recipients}
          icon={<MessageCircle className="h-4 w-4" />}
          color="bg-indigo-500/10 text-indigo-400"
          active={statusFilter === 'replied'}
          onClick={() => selectStatFilter('replied')}
        />
        <StatCard
          label={t('stats.failed')}
          value={broadcast.failed_count}
          total={broadcast.total_recipients}
          icon={<AlertCircle className="h-4 w-4" />}
          color="bg-red-500/10 text-red-400"
          active={statusFilter === 'failed'}
          onClick={() => selectStatFilter('failed')}
        />
        {(() => {
          const rate = metaCategory === 'Marketing' ? 0.8631 : 0.115;
          const totalCost = broadcast.delivered_count * rate;
          const totalInclGst = totalCost * 1.18;
          return (
            <button
              type="button"
              onClick={() => void loadMetaBilling()}
              title={`Approx. ₹${totalInclGst.toFixed(2)} incl. 18% GST (Oct 2026 India rate: ₹${rate}/deliv.). Click to re-verify.`}
              className="w-full text-left rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 transition-all duration-150 hover:border-emerald-500/50 hover:shadow-md active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-xs font-bold text-emerald-500">
                  ₹
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  <RefreshCw className={`size-2.5 ${billingLoading ? 'animate-spin' : ''}`} />
                  {billingSource === 'meta_api' ? 'Meta API' : 'Approx.'}
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-foreground">
                ₹{totalInclGst.toFixed(2)}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {metaCategory} · incl. 18% GST
              </p>
            </button>
          );
        })()}
      </div>

      {/* Funnel & Click Tracking (PRO) */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <FunnelChart steps={funnelSteps} />
        </div>
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <MousePointerClick className="h-4 w-4 text-primary" />
              Click Tracking (PRO)
            </h3>
            <span className="text-lg font-bold text-primary">
              {(broadcast.clicks_count ?? 0).toLocaleString()} clicks
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Generate a tracked short URL for CTA buttons or carousel cards so clicks attribute back to this campaign.
          </p>
          <TrackedLinkCreator broadcastId={broadcastId} />
        </div>
      </div>

      {/* One-Click Funnel Retargeting (AiSensy / Interakt / WATI parity) */}
      {recipients.length > 0 && (() => {
        const deliveredNotRead = recipients.filter((r) => r.status === 'delivered').length;
        const readNotReplied = recipients.filter((r) => r.status === 'read' && !r.replied_at).length;
        const repliedCount = recipients.filter((r) => Boolean(r.replied_at)).length;
        const clickedCount = broadcast.clicks_count ?? 0;
        const buckets = [
          { key: 'delivered_unread', label: 'Delivered · Not Read', count: deliveredNotRead },
          { key: 'read_unreplied', label: 'Read · Not Replied', count: readNotReplied },
          { key: 'replied', label: 'Replied', count: repliedCount },
          { key: 'clicked', label: 'Clicked CTA', count: clickedCount },
        ];
        return (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/60 p-3">
            <span className="mr-1 text-xs font-semibold text-muted-foreground">
              Retarget Segment:
            </span>
            {buckets.map((b) => (
              <Button
                key={b.key}
                type="button"
                size="sm"
                variant="outline"
                disabled={b.count === 0}
                className="h-7 rounded-full text-xs"
                onClick={() =>
                  router.push(`/broadcasts/new?retarget=${broadcastId}&segment=${b.key}`)
                }
              >
                {b.label} ({b.count})
              </Button>
            ))}
          </div>
        );
      })()}

      {/* Failure Diagnostics Breakdown — only when at least 1 recipient failed */}
      {failureBreakdown.length > 0 && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-500" />
              <h3 className="text-sm font-semibold text-foreground">
                Failure Breakdown ({failureBreakdownSummary.total} failed
                {failureBreakdownSummary.otherUnmapped > 0
                  ? ` · ${failureBreakdownSummary.otherUnmapped} unmapped`
                  : ''}
                )
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="default"
                className="h-7 text-xs"
                disabled={deliveryInFlight || resumingScope !== null || eligibleRetryCount === 0}
                onClick={() => void handleResume('failed')}
              >
                {resumingScope === 'failed' ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <Repeat className="mr-1 h-3 w-3" />
                )}
                {t('retryFailed', { count: eligibleRetryCount })}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setStatusFilter('failed')}
              >
                Show Failed Only
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => {
                  const rows = recipients
                    .filter((r) => r.status === 'failed')
                    .map((r) => [
                      `"${(r.contact?.phone || '').replace(/"/g, '""')}"`,
                      `"${(r.contact?.name || '').replace(/"/g, '""')}"`,
                      `"${(r.error_message || 'Unknown error').replace(/"/g, '""')}"`,
                    ].join(','));
                  const csv = ['Phone,Name,Failure Reason', ...rows].join('\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `broadcast-${broadcastId}-failed.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download className="mr-1 h-3 w-3" />
                Export Failed CSV
              </Button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {failureBreakdown.map((item) => (
              <div
                key={item.raw}
                className="rounded-lg border border-red-500/20 bg-background/80 p-3 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground truncate" title={item.title}>
                    {item.title}
                  </span>
                  <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 font-semibold text-red-600 dark:text-red-400">
                    {item.count}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">{item.hint}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recipients Table */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium text-foreground">
            {statusFilter !== 'all'
              ? t('recipientsHeader', { filtered: filteredRecipients.length, total: recipients.length })
              : t('recipientsHeaderAll', { total: recipients.length })}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-border text-muted-foreground hover:bg-muted"
                  />
                }
              >
                <Filter className="h-3.5 w-3.5" />
                {statusFilter === 'all'
                  ? t('allStatuses')
                  : tStatus(getRecipientStatus(statusFilter).label)}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="border-border bg-popover">
                <DropdownMenuItem
                  onClick={() => setStatusFilter('all')}
                  className={
                    statusFilter === 'all' ? 'text-primary' : 'text-popover-foreground'
                  }
                >
                  {t('allStatuses')}
                </DropdownMenuItem>
                {RECIPIENT_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={
                      statusFilter === s
                        ? 'text-primary'
                        : 'text-popover-foreground'
                    }
                  >
                    {tStatus(getRecipientStatus(s).label)}
                    <span className="ml-auto pl-4 tabular-nums">{statusCounts.get(s) ?? 0}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              disabled={recipients.length === 0}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              <Download className="h-3.5 w-3.5" />
              {t('exportCsv')}
            </Button>
          </div>
        </div>

        {filteredRecipients.length === 0 ? (
          <div className="flex h-32 items-center justify-center">
            <p className="text-sm text-muted-foreground">
              {recipients.length === 0
                ? t('noRecipients')
                : t('noRecipientsFilter')}
            </p>
          </div>
        ) : (
          <div className="@container">
            <Table className="table-fixed @max-4xl:block">
              <TableHeader className="bg-muted/40 @max-4xl:sr-only">
                <TableRow className="border-border hover:bg-transparent">
                  <TableHead className="text-muted-foreground">{t('table.contact')}</TableHead>
                    <TableHead className="text-muted-foreground">{t('table.status')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.sent')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.delivered')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.read')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.error')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="@max-4xl:block">
                {filteredRecipients.map((recipient) => {
                  const rStatus = getRecipientStatus(recipient.status);
                  return (
                    <TableRow key={recipient.id} className="border-border @max-4xl:grid @max-4xl:grid-cols-3 @max-4xl:p-2 [&>td]:whitespace-normal [&>td]:[overflow-wrap:anywhere]">
                      <TableCell className="col-span-2 font-medium text-foreground">
                        {recipient.contact?.name ?? t('unknownContact')}
                        <p className="text-xs font-normal text-muted-foreground">
                          <span className="sr-only">{t('table.phone')}: </span>
                          {recipient.contact?.phone ?? '-'}
                        </p>
                      </TableCell>
                      <TableCell className="@max-4xl:text-right">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${rStatus.classes}`}
                        >
                          {tStatus(rStatus.label)}
                        </span>
                      </TableCell>
                      {([
                        [t('table.sent'), recipient.sent_at],
                        [t('table.delivered'), recipient.delivered_at],
                        [t('table.read'), recipient.read_at],
                      ] as const).map(([label, date]) => (
                        <TableCell key={label} className="text-xs tabular-nums text-muted-foreground">
                          <span aria-hidden="true" className="mb-1 block font-medium text-foreground @4xl:hidden">{label}</span>
                          {date ? <time dateTime={date}>{new Date(date).toLocaleString()}</time> : '-'}
                        </TableCell>
                      ))}
                      <TableCell className={`col-span-full text-xs leading-relaxed ${!recipient.error_message && recipient.status !== 'failed' ? '@max-4xl:hidden' : ''}`}>
                        {recipient.error_message ? (
                          <div className="space-y-1 rounded-lg border border-destructive/20 bg-destructive/5 p-2">
                            <p className="font-medium text-destructive">{t('table.error')}</p>
                            <p className="whitespace-pre-wrap">{recipient.error_message}</p>
                            {/\b131049\b/.test(recipient.error_message) && (
                              <p className="text-[11px] text-muted-foreground">
                                Meta Frequency Cap: retry only after 24 hours from a recorded failure.
                              </p>
                            )}
                          </div>
                        ) : (
                          recipient.status === 'failed' ? (
                            <span className="text-muted-foreground">No error details provided.</span>
                          ) : <span className="hidden text-muted-foreground @4xl:inline">-</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}

function TrackedLinkCreator({ broadcastId }: { broadcastId: string }) {
  const [urlInput, setUrlInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [shortUrl, setShortUrl] = useState<string | null>(null);

  async function handleCreate() {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      toast.error('Enter your destination URL first');
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/tracked-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_url: trimmed, broadcast_id: broadcastId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to create tracked link');
        return;
      }
      const built = `${window.location.origin}/r/${data.link.short_code}`;
      setShortUrl(built);
      await navigator.clipboard?.writeText(built).catch(() => undefined);
      toast.success('Tracked URL created & copied!');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-1.5">
        <Input
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          aria-label="Destination URL"
          placeholder="https://yourwebsite.com/offer"
          className="h-8 text-xs"
        />
        <Button type="button" size="sm" className="h-8 text-xs shrink-0" onClick={() => void handleCreate()} disabled={creating}>
          {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Link2 className="mr-1 size-3.5" />}
          Create
        </Button>
      </div>
      {shortUrl && (
        <p className="truncate rounded bg-muted px-2 py-1 text-[11px] font-mono text-primary">
          {shortUrl}
        </p>
      )}
    </div>
  );
}
