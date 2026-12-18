'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { downloadCsv } from '@/lib/export/csv';
import {
  BarChart3,
  Download,
  Loader2,
  Megaphone,
  MessageSquare,
  MousePointerClick,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

interface TimelineDay {
  date: string;
  customerMessages: number;
  botMessages: number;
  agentMessages: number;
  closedConversations: number;
  assignedConversations: number;
}

interface AnalyticsPayload {
  days: number;
  timeline: TimelineDay[];
  broadcastSummary: {
    campaigns: number;
    recipients: number;
    delivered: number;
    read: number;
    replied: number;
    clicks: number;
    revenueInr: number;
  };
  contactSummary: {
    total: number;
    optedOut: number;
    ctwaLeads: number;
    hotOrConverted: number;
  };
  creditSummary?: {
    totalPaidMessages: number;
    totalFreeMessages: number;
    totalSpendInr: number;
    breakdown: Record<string, { count: number; costInr: number }>;
  };
  commerceSummary?: {
    ordersCount: number;
    confirmedOrders: number;
    gmvInr: number;
    codOrders: number;
    prepaidOrders: number;
  };
  automationSummary?: {
    delayedAutoReplies: number;
  };
  agentPerformance?: Array<{
    agentId: string;
    name: string;
    assigned: number;
    closed: number;
    avgFirstResponseSec: number | null;
  }>;
  funnelSummary?: {
    newLeads: number;
    qualifying: number;
    hot: number;
    converted: number;
    openTasks: number;
    completedTasks: number;
  };
  hourlyHeatmap?: number[][];
}

export default function AnalyticsPage() {
  const [days, setDays] = useState(14);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [askingAi, setAskingAi] = useState(false);

  async function askAnalyticsAi(qOverride?: string) {
    const cleanQ = (qOverride ?? aiQuestion).trim();
    if (!cleanQ || !data || askingAi) return;
    if (qOverride) setAiQuestion(qOverride);
    setAskingAi(true);
    try {
      const res = await fetch('/api/analytics/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: cleanQ,
          metrics: {
            broadcastSummary: data.broadcastSummary,
            contactSummary: data.contactSummary,
            commerceSummary: data.commerceSummary,
            funnelSummary: data.funnelSummary,
          },
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(d.error || 'Could not analyze metrics');
        return;
      }
      setAiAnswer(d.answer || 'No answer returned.');
    } finally {
      setAskingAi(false);
    }
  }

  const load = useCallback(async (d = days) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/analytics/overview?days=${d}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(json?.error || 'Could not load analytics');
        return;
      }
      if (json?.timeline) setData(json as AnalyticsPayload);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load(days);
  }, [load, days]);

  function exportCsv() {
    if (!data) return;
    const header = ['Section', 'Metric / Date', 'Value 1', 'Value 2', 'Value 3', 'Value 4', 'Value 5'];
    const rows: Array<Array<string | number>> = [
      ['KPI', 'Total Contacts', data.contactSummary.total, 'Opted-Out', data.contactSummary.optedOut, 'CTWA Leads', data.contactSummary.ctwaLeads],
      ['KPI', 'Broadcast Recipients', data.broadcastSummary.recipients, 'Delivered', data.broadcastSummary.delivered, 'Read', data.broadcastSummary.read],
      ['KPI', 'Broadcast Clicks', data.broadcastSummary.clicks, 'Revenue INR', data.broadcastSummary.revenueInr, 'Campaigns', data.broadcastSummary.campaigns],
      ['KPI', 'Commerce Orders', data.commerceSummary?.ordersCount ?? 0, 'Confirmed', data.commerceSummary?.confirmedOrders ?? 0, 'GMV INR', data.commerceSummary?.gmvInr ?? 0],
      ...(data.agentPerformance ?? []).map((a) => [
        'AgentSLA',
        a.name,
        a.assigned,
        a.closed,
        a.avgFirstResponseSec !== null ? `${Math.round(a.avgFirstResponseSec)}s` : 'N/A',
        '',
        '',
      ]),
      ...data.timeline.map((t) => [
        'Timeline',
        t.date,
        t.customerMessages,
        t.botMessages,
        t.agentMessages,
        t.closedConversations,
        t.assignedConversations,
      ]),
    ];
    downloadCsv(`flyongo-analytics-${days}d.csv`, header, rows, {
      emptyMessage: 'No analytics rows to export',
    });
  }

  const maxMsgs = Math.max(
    1,
    ...(data?.timeline ?? []).map(
      (d) => d.customerMessages + d.botMessages + d.agentMessages,
    ),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Analytics &amp; Performance</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Daily chats, AI &amp; agent responsiveness, campaign clicks, CTWA attribution &amp; INR ROI.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-base sm:text-sm"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!data}>
            <Download className="mr-1.5 size-4" />
            Download Report
          </Button>
        </div>
      </div>

      {loading || !data ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[...Array(4)].map((_, i) => (
              <Card key={i}>
                <CardHeader className="pb-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="mt-2 h-8 w-20" />
                </CardHeader>
                <CardContent><Skeleton className="h-3 w-full" /></CardContent>
              </Card>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            {[...Array(2)].map((_, i) => (
              <Card key={i}>
                <CardHeader><Skeleton className="h-5 w-40" /></CardHeader>
                <CardContent className="space-y-2.5">
                  {[...Array(6)].map((_, j) => <Skeleton key={j} className="h-6 w-full" />)}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" id="kpi-cards">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <Users className="size-3.5 text-primary" /> Total / Opted-in Contacts
                </CardDescription>
                <CardTitle className="text-2xl">
                  {(data.contactSummary.total - data.contactSummary.optedOut).toLocaleString('en-IN')}{' '}
                  <span className="text-xs font-normal text-muted-foreground">
                    / {data.contactSummary.total.toLocaleString('en-IN')}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {data.contactSummary.hotOrConverted} Hot / Converted · {data.contactSummary.optedOut} DND
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <MessageSquare className="size-3.5 text-primary" /> Broadcast Delivery &amp; Read
                </CardDescription>
                <CardTitle className="text-2xl">
                  {data.broadcastSummary.delivered.toLocaleString('en-IN')}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {data.broadcastSummary.read} read · {data.broadcastSummary.replied} replied ({data.broadcastSummary.campaigns} campaigns)
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <MousePointerClick className="size-3.5 text-primary" /> Tracked Link Clicks (PRO)
                </CardDescription>
                <CardTitle className="text-2xl">
                  {data.broadcastSummary.clicks.toLocaleString('en-IN')}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Revenue attributed: ₹{data.broadcastSummary.revenueInr.toLocaleString('en-IN')}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <Megaphone className="size-3.5 text-primary" /> Click-to-WhatsApp Ad Leads
                </CardDescription>
                <CardTitle className="text-2xl">
                  {data.contactSummary.ctwaLeads.toLocaleString('en-IN')}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Attributed via Meta CTWA &amp; Status Ads
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Chats per day */}
            <Card className="rounded-2xl border border-border bg-card p-5">
              <CardHeader className="px-0 pt-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Chats per day</p>
                <CardDescription>User messages vs Chatbot/AI vs Agent replies</CardDescription>
              </CardHeader>
              <CardContent className="px-0 pb-0 space-y-2.5" style={{ minHeight: '250px' }}>
                {data.timeline.map((row) => {
                  const sum = row.customerMessages + row.botMessages + row.agentMessages;
                  return (
                    <div key={row.date} className="space-y-1">
                      <div className="flex flex-wrap justify-between gap-1 text-xs">
                        <span className="text-muted-foreground">{row.date}</span>
                        <span className="font-medium text-foreground">
                          {sum} total ({row.customerMessages} user · {row.botMessages} AI · {row.agentMessages} agent)
                        </span>
                      </div>
                      <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="bg-emerald-500"
                          style={{ width: `${(row.customerMessages / maxMsgs) * 100}%` }}
                        />
                        <div
                          className="bg-violet-500"
                          style={{ width: `${(row.botMessages / maxMsgs) * 100}%` }}
                        />
                        <div
                          className="bg-primary"
                          style={{ width: `${(row.agentMessages / maxMsgs) * 100}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Agent Activity per day */}
            <Card className="rounded-2xl border border-border bg-card p-5">
              <CardHeader className="px-0 pt-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Agent Activity per day</p>
                <CardDescription>Closed conversations vs Assigned / Intervened threads</CardDescription>
              </CardHeader>
              <CardContent className="px-0 pb-0 space-y-2.5" style={{ minHeight: '250px' }}>
                {data.timeline.map((row) => (
                  <div
                    key={row.date}
                    className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs"
                  >
                    <span className="text-muted-foreground">{row.date}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-emerald-400 font-medium">
                        {row.closedConversations} closed
                      </span>
                      <span className="text-primary font-medium">
                        {row.assignedConversations} assigned
                      </span>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* Interakt Ultra Analytics: Paid vs Free Messages, Commerce GMV, Agent SLA & Funnel */}
          <div className="grid gap-6 lg:grid-cols-3">
            {data.creditSummary && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Paid vs Free Meta Messages</CardTitle>
                  <CardDescription>
                    Total Spend: ₹{data.creditSummary.totalSpendInr.toLocaleString('en-IN')} ({data.creditSummary.totalPaidMessages} paid · {data.creditSummary.totalFreeMessages} free)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-1.5 text-xs">
                  {Object.entries(data.creditSummary.breakdown).map(([cat, stats]) => (
                    <div key={cat} className="flex items-center justify-between rounded bg-muted/50 px-2.5 py-1.5">
                      <span className="font-mono font-semibold">{cat}</span>
                      <span>
                        {stats.count} msgs · ₹{stats.costInr.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {data.commerceSummary && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">WhatsApp Commerce &amp; Automation</CardTitle>
                  <CardDescription>Cart-to-Order conversion &amp; delayed auto-replies</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-2">
                    <span>Commerce GMV</span>
                    <span className="font-bold text-emerald-400">₹{data.commerceSummary.gmvInr.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-2">
                    <span>Confirmed / Total Orders</span>
                    <span className="font-semibold">{data.commerceSummary.confirmedOrders} / {data.commerceSummary.ordersCount}</span>
                  </div>
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-2">
                    <span>Prepaid vs CoD</span>
                    <span>{data.commerceSummary.prepaidOrders} Prepaid · {data.commerceSummary.codOrders} CoD</span>
                  </div>
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-2">
                    <span>Delayed Auto-Replies Sent</span>
                    <span>{data.automationSummary?.delayedAutoReplies ?? 0}</span>
                  </div>
                </CardContent>
              </Card>
            )}

            {data.funnelSummary && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Sales CRM Funnel &amp; Tasks</CardTitle>
                  <CardDescription>Pipeline velocity and CRM follow-up completion</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-1.5">
                    <span>New / Unqualified</span>
                    <span className="font-semibold">{data.funnelSummary.newLeads}</span>
                  </div>
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-1.5">
                    <span>Qualifying / Engaged</span>
                    <span className="font-semibold">{data.funnelSummary.qualifying}</span>
                  </div>
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-1.5">
                    <span>Hot Leads</span>
                    <span className="font-semibold text-amber-400">{data.funnelSummary.hot}</span>
                  </div>
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-1.5">
                    <span>Converted Customers</span>
                    <span className="font-semibold text-emerald-400">{data.funnelSummary.converted}</span>
                  </div>
                  <div className="flex justify-between rounded bg-muted/50 px-2.5 py-1.5">
                    <span>CRM Tasks (Open / Done)</span>
                    <span>{data.funnelSummary.openTasks} open · {data.funnelSummary.completedTasks} done</span>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          {data.agentPerformance && data.agentPerformance.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Team Agent Performance &amp; Response SLA</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Agent</th>
                      <th className="py-2 pr-3">Assigned Chats</th>
                      <th className="py-2 pr-3">Closed Chats</th>
                      <th className="py-2">Avg 1st Response Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.agentPerformance.map((a) => (
                      <tr key={a.agentId}>
                        <td className="py-2 pr-3 font-medium text-foreground">{a.name}</td>
                        <td className="py-2 pr-3">{a.assigned}</td>
                        <td className="py-2 pr-3 text-emerald-400">{a.closed}</td>
                        <td className="py-2">
                          {a.avgFirstResponseSec !== null ? `${a.avgFirstResponseSec}s` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          {/* Wati CX Intelligence: AI Analytics Q&A + 7x24 Hourly Activity Heatmap */}
          <Card className="border-primary/20 bg-primary/5">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Ask FlyOnGo Meta AI About Your Analytics</CardTitle>
              <CardDescription>
                Natural-language insights across WhatsApp, Instagram, Messenger, Commerce GMV, and Agent SLAs.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  'How are my broadcast reply rates trending?',
                  'Summarize commerce GMV & COD vs Prepaid',
                  'Where are leads dropping off in my funnel?',
                ].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void askAnalyticsAi(chip)}
                    className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  className="bg-background"
                  placeholder="e.g. How are my broadcast reply rates and commerce GMV trending?"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void askAnalyticsAi()}
                />
                <Button size="sm" onClick={() => void askAnalyticsAi()} disabled={askingAi || !aiQuestion.trim()}>
                  {askingAi ? 'Analyzing…' : 'Ask AI'}
                </Button>
              </div>
              {aiAnswer && (
                <div className="rounded-md border border-border bg-card p-3 text-xs leading-relaxed text-foreground">
                  {aiAnswer}
                </div>
              )}
            </CardContent>
          </Card>

          {data.hourlyHeatmap && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Ticket Volume Heatmap (Day × Hour)</CardTitle>
                <CardDescription>Peak customer messaging hours across all Meta channels</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <div className="min-w-[640px] space-y-1 text-[10px]">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, dIdx) => (
                    <div key={day} className="flex items-center gap-1">
                      <span className="w-8 text-muted-foreground">{day}</span>
                      <div className="grid flex-1 gap-1" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                        {(data.hourlyHeatmap?.[dIdx] ?? []).map((cnt, hr) => (
                          <div
                            key={hr}
                            title={`${day} ${hr}:00 — ${cnt} messages`}
                            className={`h-4 rounded-sm ${
                              cnt === 0
                                ? 'bg-muted/50'
                                : cnt <= 2
                                  ? 'bg-emerald-500/30'
                                  : cnt <= 6
                                    ? 'bg-emerald-500/60'
                                    : 'bg-emerald-500'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
