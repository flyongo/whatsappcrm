'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Broadcast } from '@/types';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import Link from 'next/link';
import {
  Radio,
  Plus,
  Loader2,
  Bot,
  Sparkles,
  Megaphone,
  Download,
  Search,
  ArrowRight,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { getBroadcastStatus } from '@/lib/broadcast-status';
import { useTranslations } from 'next-intl';
import { downloadCsv } from '@/lib/export/csv';

/**
 * Poll cadence while any broadcast is sending. Kept modest so we don't
 * beat on Supabase — the aggregate trigger in migration 003 keeps
 * counts consistent; we just need to surface the freshest snapshot.
 */
const POLL_INTERVAL_MS = 5_000;

function percent(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 100);
}

function RateCell({
  value,
  total,
  color,
}: {
  value: number;
  total: number;
  /** Tailwind bg class for the fill, e.g. "bg-primary" */
  color: string;
}) {
  const pct = percent(value, total);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
        {pct}%
      </span>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-1.5 rounded-full ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function BroadcastsPage() {
  const router = useRouter();
  const t = useTranslations('Broadcasts.page');
  const tStatus = useTranslations('Broadcasts.status');
  const tGate = useTranslations('GatedButton');
  const canCreate = useCan('send-messages');
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kindTab, setKindTab] = useState<'all' | 'campaign_agent' | 'broadcast' | 'api' | 'scheduled'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredBroadcasts = useMemo(() => {
    return broadcasts.filter((b) => {
      if (kindTab === 'campaign_agent' && b.campaign_kind !== 'campaign_agent') return false;
      if (kindTab === 'broadcast' && b.campaign_kind && b.campaign_kind !== 'broadcast') return false;
      if (kindTab === 'api' && b.campaign_kind !== 'api') return false;
      if (kindTab === 'scheduled' && b.status !== 'scheduled' && b.campaign_kind !== 'scheduled') return false;
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          b.name.toLowerCase().includes(q) ||
          b.template_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [broadcasts, kindTab, statusFilter, searchQuery]);

  function downloadOverviewCsv() {
    const header = ['Name', 'Kind', 'Template', 'Status', 'Total', 'Sent', 'Delivered', 'Read', 'Replied', 'Failed', 'Clicks', 'Created At'];
    const rows = filteredBroadcasts.map((b) => [
      b.name,
      b.campaign_kind ?? 'broadcast',
      b.template_name,
      b.status,
      b.total_recipients,
      b.sent_count,
      b.delivered_count,
      b.read_count,
      b.replied_count,
      b.failed_count,
      b.clicks_count ?? 0,
      b.created_at,
    ]);
    downloadCsv(`campaigns-overview-${new Date().toISOString().slice(0, 10)}.csv`, header, rows, {
      emptyMessage: 'No campaigns match your current filter',
    });
  }

  // Used to kick off polling only while something is actively sending.
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  async function fetchBroadcasts() {
    try {
      const supabase = createClient();
      const { data, error: fetchError } = await supabase
        .from('broadcasts')
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchError) throw fetchError;
      setBroadcasts(data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorLoad'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchBroadcasts();
  }, []);

  const anySending = useMemo(
    () => broadcasts.some((b) => b.status === 'sending'),
    [broadcasts],
  );

  useEffect(() => {
    function startPolling() {
      if (pollTimer.current) return;
      pollTimer.current = setInterval(fetchBroadcasts, POLL_INTERVAL_MS);
    }
    function stopPolling() {
      if (!pollTimer.current) return;
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }

    // Pause polling while the tab is hidden — keeps Supabase cold when
    // the user is away, and ensures a fresh fetch the moment they
    // refocus so they don't see stale data on return.
    function handleVisibilityChange() {
      if (!anySending) return;
      if (document.visibilityState === 'hidden') {
        stopPolling();
      } else {
        fetchBroadcasts();
        startPolling();
      }
    }

    if (anySending && document.visibilityState === 'visible') {
      startPolling();
    } else {
      stopPolling();
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [anySending]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-red-400">{error}</p>
        <Button variant="outline" onClick={() => window.location.reload()}>
          {t('retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top indeterminate progress bar: only visible while a broadcast
          is mid-send. Pure CSS animation so no extra deps. */}
      {anySending && (
        <div
          role="progressbar"
          aria-label={t('broadcastInProgress')}
          className="broadcast-indeterminate fixed inset-x-0 top-0 z-40 h-0.5 overflow-hidden bg-muted"
        >
          <div className="broadcast-indeterminate-bar h-0.5 bg-primary" />
          <style jsx>{`
            .broadcast-indeterminate-bar {
              width: 33%;
              transform: translateX(-100%);
              animation: broadcast-slide 1.6s cubic-bezier(0.4, 0, 0.2, 1)
                infinite;
            }
            @keyframes broadcast-slide {
              0% {
                transform: translateX(-100%);
              }
              100% {
                transform: translateX(400%);
              }
            }
          `}</style>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/broadcasts/campaign-agent">
            <Button variant="outline" className="border-primary/40">
              <Sparkles className="mr-1.5 size-4 text-primary" />
              Try Campaign Agent
            </Button>
          </Link>
          <GatedButton
            canAct={canCreate}
            gateReason={tGate('reasons.createBroadcasts')}
            onClick={() => router.push('/broadcasts/new')}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('newBroadcast')}
          </GatedButton>
        </div>
      </div>

      {/* AiSensy Campaign Agent Banner + Quick Launch Cards */}
      <div className="rounded-xl border border-primary/30 bg-gradient-to-r from-primary/15 via-violet-500/10 to-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Bot className="size-5 text-primary" />
              <span className="font-semibold text-foreground">
                Meet Campaign Agent, your AI campaign manager
              </span>
              <Badge className="text-[10px]">NEW</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Tell it your goal once — AI picks templates, sends, A/B tests, follows up, and auto-retries undelivered messages.
            </p>
          </div>
          <Link href="/broadcasts/campaign-agent">
            <Button size="sm">
              Try Campaign Agent <ArrowRight className="ml-1.5 size-4" />
            </Button>
          </Link>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/agents"
            className="rounded-lg border border-border bg-card/80 p-3 transition hover:border-primary/50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Create AI Agent</span>
              <Badge variant="secondary" className="text-[10px]">AI</Badge>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Qualify leads, quote fares &amp; close sales 24/7 automatically.
            </p>
          </Link>
          <Link
            href="/settings?tab=templates"
            className="rounded-lg border border-border bg-card/80 p-3 transition hover:border-primary/50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Generate AI Template</span>
              <Badge variant="secondary" className="text-[10px]">AI</Badge>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Create Poetic, Exciting or Funny Meta v27 templates with TTL.
            </p>
          </Link>
          <Link
            href="/ads?type=whatsapp_status"
            className="rounded-lg border border-border bg-card/80 p-3 transition hover:border-primary/50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Launch WhatsApp Status Ad</span>
              <Badge className="text-[10px]">NEW</Badge>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Publish offers to WhatsApp Status &amp; connect instant flows.
            </p>
          </Link>
          <Link
            href="/ads?type=lead_form"
            className="rounded-lg border border-border bg-card/80 p-3 transition hover:border-primary/50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Launch Lead Form Ads</span>
              <Megaphone className="size-3.5 text-primary" />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Capture high-intent leads &amp; follow up instantly on WhatsApp.
            </p>
          </Link>
        </div>
      </div>

      {/* Live Broadcasts KPI Summary Strip */}
      {broadcasts.length > 0 && (() => {
        const totals = broadcasts.reduce(
          (acc, b) => ({
            sent: acc.sent + (b.sent_count || 0),
            delivered: acc.delivered + (b.delivered_count || 0),
            read: acc.read + (b.read_count || 0),
            clicks: acc.clicks + (b.clicks_count || 0),
          }),
          { sent: 0, delivered: 0, read: 0, clicks: 0 },
        );
        return (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Total Campaigns</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-foreground">{broadcasts.length}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Messages Sent</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-foreground">{totals.sent.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Delivery Rate</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-emerald-500">{percent(totals.delivered, totals.sent)}%</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Read Rate</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-blue-500">{percent(totals.read, totals.delivered)}%</p>
            </div>
            <div className="col-span-2 rounded-xl border border-border bg-card p-3 sm:col-span-1">
              <p className="text-[11px] text-muted-foreground">Tracked Clicks</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-primary">{totals.clicks.toLocaleString()}</p>
            </div>
          </div>
        );
      })()}

      {/* Filter Tabs + Search + Overview CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'campaign_agent', label: 'AI Campaign Agent' },
              { id: 'broadcast', label: 'Broadcast' },
              { id: 'api', label: 'API' },
              { id: 'scheduled', label: 'Scheduled' },
            ] as const
          ).map((tab) => (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={kindTab === tab.id ? 'default' : 'outline'}
              onClick={() => setKindTab(tab.id)}
              className="h-8 text-xs"
            >
              {tab.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by broadcast status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-card px-2 text-base text-foreground sm:h-8 sm:text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="sending">Sending</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
          </select>
          <div className="relative w-full sm:w-52">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground sm:top-2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by campaign name..."
              className="h-9 w-full pl-8 text-base sm:h-8 sm:w-52 sm:text-xs"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={downloadOverviewCsv}
            disabled={filteredBroadcasts.length === 0}
          >
            <Download className="mr-1.5 size-3.5" />
            Overview Report CSV
          </Button>
        </div>
      </div>

      {filteredBroadcasts.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-border bg-card">
          <Radio className="mb-3 h-10 w-10 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">{t('noBroadcastsYet')}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t('createFirst')}
          </p>
          <GatedButton
            canAct={canCreate}
            gateReason={tGate('reasons.createBroadcasts')}
            onClick={() => router.push('/broadcasts/new')}
            className="mt-4 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('newBroadcast')}
          </GatedButton>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="text-muted-foreground">{t('table.name')}</TableHead>
                <TableHead className="hidden text-muted-foreground md:table-cell">{t('table.template')}</TableHead>
                <TableHead className="hidden text-right text-muted-foreground sm:table-cell">
                  {t('table.recipients')}
                </TableHead>
                <TableHead className="hidden text-muted-foreground lg:table-cell">{t('table.delivery')}</TableHead>
                <TableHead className="hidden text-muted-foreground lg:table-cell">{t('table.read')}</TableHead>
                <TableHead className="text-muted-foreground">{t('table.status')}</TableHead>
                <TableHead className="hidden text-muted-foreground sm:table-cell">{t('table.date')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredBroadcasts.map((broadcast) => {
                const status = getBroadcastStatus(broadcast.status);
                return (
                  <TableRow
                    key={broadcast.id}
                    className="cursor-pointer border-border hover:bg-muted/50"
                    onClick={() => router.push(`/broadcasts/${broadcast.id}`)}
                  >
                    <TableCell className="font-medium text-foreground">
                      <div className="flex items-center gap-2">
                        <span>{broadcast.name}</span>
                        {broadcast.campaign_kind === 'campaign_agent' && (
                          <Badge variant="secondary" className="text-[10px]">AI Agent</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {broadcast.template_name}
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground tabular-nums sm:table-cell">
                      {broadcast.total_recipients}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <RateCell
                        value={broadcast.delivered_count}
                        total={broadcast.total_recipients}
                        color="bg-primary"
                      />
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <RateCell
                        value={broadcast.read_count}
                        total={broadcast.total_recipients}
                        color="bg-blue-500"
                      />
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${status.classes}`}
                      >
                        {status.pulse && (
                          <span className="relative flex h-1.5 w-1.5">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yellow-400 opacity-75" />
                            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-yellow-400" />
                          </span>
                        )}
                        {tStatus(status.label)}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {new Date(broadcast.created_at).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
