'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  ShieldBan,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import {
  DEFAULT_OPTIN_SETTINGS,
  normalizeOptinSettings,
} from '@/lib/settings/workspace-settings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';
import type { OptConsentEvent, WorkspaceOptinSettings } from '@/types';

export function OptinManagementSettings() {
  const { canEditSettings } = useAuth();
  const [settings, setSettings] = useState<WorkspaceOptinSettings>(DEFAULT_OPTIN_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [newOptOutKw, setNewOptOutKw] = useState('');
  const [newOptInKw, setNewOptInKw] = useState('');

  // Consent audit report
  const [events, setEvents] = useState<OptConsentEvent[]>([]);
  const [actionFilter, setActionFilter] = useState<'all' | 'opt_in' | 'opt_out'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wsRes, evRes] = await Promise.all([
        fetch('/api/account/workspace-settings', { cache: 'no-store' }),
        fetch('/api/opt-consent', { cache: 'no-store' }),
      ]);
      const wsJson = await wsRes.json().catch(() => ({}));
      const evJson = await evRes.json().catch(() => ({}));
      if (wsRes.ok && wsJson.optin_settings) {
        setSettings(normalizeOptinSettings(wsJson.optin_settings));
      }
      if (evRes.ok && Array.isArray(evJson.events)) {
        setEvents(evJson.events);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function saveOptin(next = settings) {
    setSaving(true);
    try {
      const res = await fetch('/api/account/workspace-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optin_settings: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save Opt-in settings');
        return;
      }
      setSettings(normalizeOptinSettings(data.optin_settings));
      toast.success('Opt-in Management settings saved');
    } finally {
      setSaving(false);
    }
  }

  function addKeyword(kind: 'out' | 'in') {
    const raw = (kind === 'out' ? newOptOutKw : newOptInKw).trim().toUpperCase();
    if (!raw) return;
    if (kind === 'out') {
      if (!settings.opt_out_keywords.includes(raw)) {
        setSettings((p) => ({ ...p, opt_out_keywords: [...p.opt_out_keywords, raw] }));
      }
      setNewOptOutKw('');
    } else {
      if (!settings.opt_in_keywords.includes(raw)) {
        setSettings((p) => ({ ...p, opt_in_keywords: [...p.opt_in_keywords, raw] }));
      }
      setNewOptInKw('');
    }
  }

  function downloadCsvReport() {
    const params = new URLSearchParams({ format: 'csv' });
    if (actionFilter !== 'all') params.set('action', actionFilter);
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    window.open(`/api/opt-consent?${params.toString()}`, '_blank');
  }

  const filteredEvents = events.filter((e) =>
    actionFilter === 'all' ? true : e.action === actionFilter,
  );

  return (
    <section className="max-w-3xl space-y-6 animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title="Opt-in Management & DND"
        description="Configure automated opt-in/opt-out keywords, confirmation messages, API suppression, and compliance audit reports."
      />

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading Opt-in settings...
        </div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldBan className="size-4 text-primary" />
                API Campaign Opt-out & Opt-out Keywords
              </CardTitle>
              <CardDescription>
                Skip opted-out contacts in API sends automatically and define words that opt users out.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
                <div>
                  <p className="text-sm font-medium text-foreground">API Campaign Opt-out</p>
                  <p className="text-xs text-muted-foreground">
                    Automatically block public API / campaign dispatches for contacts who opted out.
                  </p>
                </div>
                <Switch
                  checked={settings.api_campaign_opt_out}
                  disabled={!canEditSettings}
                  onCheckedChange={(v) =>
                    setSettings((p) => ({ ...p, api_campaign_opt_out: v }))
                  }
                />
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Opt-out Keywords</p>
                <div className="flex flex-wrap gap-1.5">
                  {settings.opt_out_keywords.map((kw) => (
                    <Badge key={kw} variant="secondary" className="gap-1">
                      {kw}
                      {canEditSettings && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettings((p) => ({
                              ...p,
                              opt_out_keywords: p.opt_out_keywords.filter((x) => x !== kw),
                            }))
                          }
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </Badge>
                  ))}
                </div>
                {canEditSettings && (
                  <div className="flex gap-2 max-w-sm">
                    <Input
                      value={newOptOutKw}
                      onChange={(e) => setNewOptOutKw(e.target.value)}
                      placeholder="Add keyword (e.g. STOP PROMO)"
                      onKeyDown={(e) => e.key === 'Enter' && addKeyword('out')}
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => addKeyword('out')}>
                      <Plus className="mr-1 size-3.5" /> Add
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-2 rounded-lg border border-border p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground">
                    Opt-out Auto Confirmation Response
                  </span>
                  <Switch
                    checked={settings.opt_out_reply_enabled}
                    disabled={!canEditSettings}
                    onCheckedChange={(v) =>
                      setSettings((p) => ({ ...p, opt_out_reply_enabled: v }))
                    }
                  />
                </div>
                <Textarea
                  rows={2}
                  disabled={!canEditSettings || !settings.opt_out_reply_enabled}
                  value={settings.opt_out_reply_text}
                  onChange={(e) =>
                    setSettings((p) => ({ ...p, opt_out_reply_text: e.target.value }))
                  }
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CheckCircle2 className="size-4 text-emerald-500" />
                Opt-in Keywords & Confirmation Response
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {settings.opt_in_keywords.map((kw) => (
                    <Badge key={kw} variant="secondary" className="gap-1">
                      {kw}
                      {canEditSettings && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettings((p) => ({
                              ...p,
                              opt_in_keywords: p.opt_in_keywords.filter((x) => x !== kw),
                            }))
                          }
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </Badge>
                  ))}
                </div>
                {canEditSettings && (
                  <div className="flex gap-2 max-w-sm">
                    <Input
                      value={newOptInKw}
                      onChange={(e) => setNewOptInKw(e.target.value)}
                      placeholder="Add keyword (e.g. ALLOW)"
                      onKeyDown={(e) => e.key === 'Enter' && addKeyword('in')}
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => addKeyword('in')}>
                      <Plus className="mr-1 size-3.5" /> Add
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-2 rounded-lg border border-border p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground">
                    Opt-in Auto Confirmation Response
                  </span>
                  <Switch
                    checked={settings.opt_in_reply_enabled}
                    disabled={!canEditSettings}
                    onCheckedChange={(v) =>
                      setSettings((p) => ({ ...p, opt_in_reply_enabled: v }))
                    }
                  />
                </div>
                <Textarea
                  rows={2}
                  disabled={!canEditSettings || !settings.opt_in_reply_enabled}
                  value={settings.opt_in_reply_text}
                  onChange={(e) =>
                    setSettings((p) => ({ ...p, opt_in_reply_text: e.target.value }))
                  }
                />
              </div>

              {canEditSettings && (
                <Button onClick={() => void saveOptin()} disabled={saving}>
                  {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Save Opt-in Settings
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Opt-in / Opt-out Download Report PREMIUM */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Download className="size-4 text-primary" />
                Consent Audit Log & Download Report
                <Badge className="bg-violet-600/15 text-violet-400 border-violet-500/30 text-[10px] gap-1">
                  <Sparkles className="size-3" /> PREMIUM
                </Badge>
              </CardTitle>
              <CardDescription>
                Filter and export WhatsApp opt-in and opt-out consent events with date range and keyword proof.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">Type</label>
                  <select
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                    value={actionFilter}
                    onChange={(e) =>
                      setActionFilter(e.target.value as 'all' | 'opt_in' | 'opt_out')
                    }
                  >
                    <option value="all">All (Opt-in & Opt-out)</option>
                    <option value="opt_out">Opt-out only</option>
                    <option value="opt_in">Opt-in only</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">From</label>
                  <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">To</label>
                  <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
                </div>
                <Button type="button" variant="outline" onClick={downloadCsvReport}>
                  <Download className="mr-1.5 size-4" />
                  Download CSV
                </Button>
              </div>

              {filteredEvents.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No opt-in or opt-out events recorded yet.
                </p>
              ) : (
                <div className="max-h-56 overflow-y-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Date</th>
                        <th className="p-2">Contact</th>
                        <th className="p-2">Phone</th>
                        <th className="p-2">Action</th>
                        <th className="p-2">Keyword</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredEvents.slice(0, 25).map((ev) => (
                        <tr key={ev.id}>
                          <td className="p-2 text-muted-foreground">
                            {new Date(ev.created_at).toLocaleString('en-IN')}
                          </td>
                          <td className="p-2 font-medium">{ev.contact_name || '—'}</td>
                          <td className="p-2">{ev.phone}</td>
                          <td className="p-2">
                            <Badge variant={ev.action === 'opt_out' ? 'destructive' : 'default'}>
                              {ev.action}
                            </Badge>
                          </td>
                          <td className="p-2">{ev.keyword || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
