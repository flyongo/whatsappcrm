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
      <span className="text-right text-xs tabular-nums text-muted-foreground">
        {value.toLocaleString()} ({pct}%)
      </span>
      <div className="hidden h-1.5 w-14 xl:block overflow-hidden rounded-full bg-muted">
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
            <Button variant="outline" className="border-primary/40 transition-all hover:border-primary/70">
              <Sparkles className="mr-1.5 size-4 text-primary" />
              Try Campaign Agent
            </Button>
          </Link>
          <GatedButton
            canAct={canCreate}
            gateReason={tGate('reasons.createBroadcasts')}
            onClick={() => router.push('/broadcasts/new')}
            className="bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-sm transition-all hover:opacity-90 hover:shadow-md"
          >
            <Plus className="h-4 w-4" />
            {t('newBroadcast')}
          </GatedButton>
        </div>
      </div>

      {/* Compact AI Campaign Agent Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-gradient-to-r from-primary/10 via-card to-card px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Bot className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-foreground">
                AI Campaign Agent
              </span>
              <Badge variant="secondary" className="text-[10px]">PRO</Badge>
            </div>
            <p className="truncate text-xs text-muted-foreground">
              Auto-picks templates, paces sends for Meta 131049 compliance, and retries undelivered leads.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/templates">
            <Button variant="outline" size="sm" className="h-8 text-xs">
              Manage Templates
            </Button>
          </Link>
          <Link href="/broadcasts/campaign-agent">
            <Button size="sm" className="h-8 text-xs">
              Launch AI Agent <ArrowRight className="ml-1.5 size-3.5" />
            </Button>
          </Link>
        </div>
      </div>

      {/* Live Broadcasts KPI Summary Strip */}
      {broadcasts.length > 0 && (() => {
        const totals = broadcasts.reduce(
          (acc, b) => ({
            failed: acc.failed + (b.failed_count || 0),
            sent: acc.sent + (b.sent_count || 0),
            delivered: acc.delivered + (b.delivered_count || 0),
            read: acc.read + (b.read_count || 0),
            clicks: acc.clicks + (b.clicks_count || 0),
          }),
          { failed: 0, sent: 0, delivered: 0, read: 0, clicks: 0 },
        );
        return (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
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
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Tracked Clicks</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-primary">{totals.clicks.toLocaleString()}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-xs text-muted-foreground">Failed messages</p>
              <p className={totals.failed ? 'text-xl font-bold tabular-nums text-destructive' : 'text-xl font-bold tabular-nums'}>{totals.failed.toLocaleString()}</p>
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
              aria-pressed={kindTab === tab.id}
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
              aria-label="Search by campaign name or template"
              placeholder="Campaign or template"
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

      <p role="status" className="text-sm tabular-nums text-muted-foreground">
        Showing {filteredBroadcasts.length} of {broadcasts.length} campaigns
      </p>
      {filteredBroadcasts.length === 0 && broadcasts.length > 0 ? (
        <div className="rounded-xl border bg-card p-8 text-center text-sm">
          No campaigns match your filters. Try a different name, type or status.
        </div>
      ) : filteredBroadcasts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-primary/10">
            <Radio className="h-8 w-8 text-primary" />
          </div>
          <h3 className="text-base font-semibold text-foreground">{t('noBroadcastsYet')}</h3>
          <p className="mt-1.5 max-w-xs text-sm text-muted-foreground">
            {t('createFirst')}
          </p>
          <GatedButton
            canAct={canCreate}
            gateReason={tGate('reasons.createBroadcasts')}
            onClick={() => router.push('/broadcasts/new')}
            className="mt-6 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-sm transition-all hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            {t('newBroadcast')}
          </GatedButton>
        </div>
      ) : (
        <>
          {/* Mobile cards layout */}
          <div className="flex flex-col gap-3 sm:hidden">
            {filteredBroadcasts.map((broadcast) => {
              const status = getBroadcastStatus(broadcast.status);
              const deliveryPct = percent(broadcast.delivered_count, broadcast.total_recipients);
              return (
                <div
                  key={broadcast.id}
                  className="cursor-pointer rounded-2xl border border-border bg-card p-4 shadow-sm transition-all hover:shadow-md active:scale-[0.99]"
                  onClick={() => router.push(`/broadcasts/${broadcast.id}`)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/broadcasts/${broadcast.id}`} onClick={(event) => event.stopPropagation()} className="block truncate rounded font-semibold text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-primary">{broadcast.name}</Link>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{broadcast.template_name}</p>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${status.classes}`}>
                      {status.pulse && (
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yellow-400 opacity-75" />
                          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-yellow-400" />
                        </span>
                      )}
                      {tStatus(status.label)}
                    </span>
                  </div>
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                      <span>Delivery</span>
                      <span className="tabular-nums">{broadcast.delivered_count.toLocaleString()} / {broadcast.total_recipients.toLocaleString()} ({deliveryPct}%)</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-1.5 rounded-full bg-primary transition-all" style={{ width: `${deliveryPct}%` }} />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {broadcast.sent_count.toLocaleString()} API accepted
                      {broadcast.failed_count > 0 && (
                        <span className="ml-2 font-medium text-destructive">{broadcast.failed_count.toLocaleString()} failed</span>
                      )}
                    </span>
                    <span>{new Date(broadcast.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              );
            })}
          </div>
          {/* Desktop table layout */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card sm:block">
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
                    <TableCell className="min-w-0 whitespace-normal [overflow-wrap:anywhere] xl:w-1/4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/broadcasts/${broadcast.id}`} onClick={(event) => event.stopPropagation()} className="rounded font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-primary">
                          {broadcast.name}
                        </Link>
                        {broadcast.campaign_kind === 'campaign_agent' && (
                          <Badge variant="secondary" className="text-[10px]">AI Agent</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground md:hidden">{broadcast.template_name}</p>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground lg:hidden">
                        <span className="sm:hidden">{t('table.recipients')}: {broadcast.total_recipients}</span>
                        <span>{t('table.delivery')}: {broadcast.delivered_count}</span>
                        <span>{broadcast.sent_count.toLocaleString()} API accepted</span>
                        <span>{t('table.read')}: {broadcast.read_count}</span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-44 whitespace-normal text-muted-foreground [overflow-wrap:anywhere] md:table-cell">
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
                      {broadcast.failed_count > 0 && (
                        <p className="mt-1 text-xs font-medium tabular-nums text-destructive">{broadcast.failed_count.toLocaleString()} failed</p>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground sm:hidden">{new Date(broadcast.created_at).toLocaleDateString()}</p>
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
        </>
      )}
    </div>
  );
}
