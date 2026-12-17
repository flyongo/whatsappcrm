'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Coins,
  CreditCard,
  Loader2,
  Megaphone,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { MetaBilling } from './meta-billing';
import { useAuth } from '@/hooks/use-auth';
import {
  DEFAULT_CAMPAIGN_SETTINGS,
  DEFAULT_WA_PAY_CONFIG,
  normalizeCampaignSettings,
  normalizeWaPayConfig,
} from '@/lib/settings/workspace-settings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import type { WorkspaceCampaignSettings, WorkspaceWaPayConfig } from '@/types';

interface CreditSummaryBucket {
  count: number;
  costInr: number;
}

interface CreditsResponse {
  days: number;
  freeServiceUsed: number;
  freeServiceQuota: number;
  summary: Record<
    'BIC' | 'UIC' | 'MC' | 'MLC' | 'UC' | 'AC' | 'SC' | 'SC_FREE' | 'WA_PAY' | 'TOTAL',
    CreditSummaryBucket
  >;
}

const CREDIT_ROWS: Array<{
  key: keyof CreditsResponse['summary'];
  label: string;
  desc: string;
}> = [
  { key: 'MC', label: 'MC — Marketing', desc: 'Promotional broadcast / offers (~₹0.78)' },
  { key: 'MLC', label: 'MLC — Marketing Lite (MM Lite)', desc: 'Optimized Meta MM Lite marketing sends' },
  { key: 'UC', label: 'UC — Utility', desc: 'PNR, booking & ticket alerts (~₹0.115)' },
  { key: 'AC', label: 'AC — Authentication', desc: 'OTP & login verification (~₹0.115)' },
  { key: 'SC_FREE', label: 'SC Free — Free Service (1,000/mo)', desc: 'Customer-initiated service window (₹0)' },
  { key: 'SC', label: 'SC — Paid Service', desc: 'Service replies beyond monthly 1,000 quota' },
  { key: 'WA_PAY', label: 'WA Pay — WhatsApp Payments', desc: 'Native UPI / India payments (₹0 Meta fee)' },
  { key: 'BIC', label: 'BIC — Business-Initiated Total', desc: 'All business-initiated template sends' },
  { key: 'UIC', label: 'UIC — User-Initiated Total', desc: 'Replies inside active 24h sessions' },
  { key: 'TOTAL', label: 'Total Credit Usage (INR)', desc: 'Estimated Meta messaging spend' },
];

export function CampaignBillingWaPaySettings() {
  const { canEditSettings, accountId } = useAuth();
  const [campaignSettings, setCampaignSettings] = useState<WorkspaceCampaignSettings>(
    DEFAULT_CAMPAIGN_SETTINGS,
  );
  const [waPay, setWaPay] = useState<WorkspaceWaPayConfig>(DEFAULT_WA_PAY_CONFIG);
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async (selectedDays = days) => {
    setLoading(true);
    try {
      const [wsRes, crRes] = await Promise.all([
        fetch('/api/account/workspace-settings', { cache: 'no-store' }),
        fetch(`/api/billing/credits?days=${selectedDays}`, { cache: 'no-store' }),
      ]);
      const wsJson = await wsRes.json().catch(() => ({}));
      const crJson = await crRes.json().catch(() => null);
      if (wsRes.ok) {
        if (wsJson.campaign_settings) {
          setCampaignSettings(normalizeCampaignSettings(wsJson.campaign_settings));
        }
        if (wsJson.wa_pay_config) {
          setWaPay(normalizeWaPayConfig(wsJson.wa_pay_config));
        }
      }
      if (crRes.ok && crJson?.summary) {
        setCredits(crJson as CreditsResponse);
      }
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void loadData(days);
  }, [loadData, days]);

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch('/api/account/workspace-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_settings: campaignSettings,
          wa_pay_config: waPay,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save billing & campaign rules');
        return;
      }
      setCampaignSettings(normalizeCampaignSettings(data.campaign_settings));
      setWaPay(normalizeWaPayConfig(data.wa_pay_config));
      toast.success('Campaign rules & WA Payments settings saved');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="max-w-3xl space-y-6 animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title="Meta billing, campaigns & WA Pay"
        description="Auto-pause campaigns when Meta reclassifies templates, configure WhatsApp Pay India, and audit Meta INR conversation credits."
      />

      {canEditSettings && accountId && <MetaBilling key={accountId} />}
      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading billing & campaign rules...
        </div>
      ) : (
        <>
          {/* Contacts & Campaigns Rules */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="size-4 text-primary" />
                Contacts & Campaigns Protection
              </CardTitle>
              <CardDescription>
                Protect your marketing budget automatically when Meta reclassifies Utility templates or when deliveries bounce.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3.5">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Auto-Pause Campaigns on Utility → Marketing Reclassification
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Automatically pause scheduled broadcasts using a template if Meta changes its category from Utility to higher-cost Marketing.
                  </p>
                </div>
                <Switch
                  checked={campaignSettings.auto_pause_on_utility_to_marketing}
                  disabled={!canEditSettings}
                  onCheckedChange={(v) =>
                    setCampaignSettings((p) => ({
                      ...p,
                      auto_pause_on_utility_to_marketing: v,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3.5">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Auto-Resume Campaigns on Marketing → Utility Reclassification
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Resume auto-paused scheduled campaigns automatically if an appeal restores Utility category.
                  </p>
                </div>
                <Switch
                  checked={campaignSettings.auto_resume_on_marketing_to_utility}
                  disabled={!canEditSettings}
                  onCheckedChange={(v) =>
                    setCampaignSettings((p) => ({
                      ...p,
                      auto_resume_on_marketing_to_utility: v,
                    }))
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <RotateCcw className="size-3.5 text-primary" />
                    <span className="text-sm font-medium text-foreground">
                      Automatic Failed Message Retry
                    </span>
                    <Badge variant="secondary" className="gap-1 text-[10px]">
                      <Sparkles className="size-3" /> PRO
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Automatically retry undelivered broadcast messages (frequency caps / rate limits) up to max attempts.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    max={5}
                    className="w-16"
                    disabled={!canEditSettings || !campaignSettings.auto_retry_failed_messages}
                    value={campaignSettings.auto_retry_max_attempts}
                    onChange={(e) =>
                      setCampaignSettings((p) => ({
                        ...p,
                        auto_retry_max_attempts: Math.min(5, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                  />
                  <Switch
                    checked={campaignSettings.auto_retry_failed_messages}
                    disabled={!canEditSettings}
                    onCheckedChange={(v) =>
                      setCampaignSettings((p) => ({ ...p, auto_retry_failed_messages: v }))
                    }
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* WA Payments (Zero Transaction Fee India) */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard className="size-4 text-primary" />
                WA Payments (Zero Transaction Fee India)
                <Badge variant="outline" className="border-emerald-500/40 text-emerald-500 text-[10px]">
                  ₹0 FEE
                </Badge>
              </CardTitle>
              <CardDescription>
                Accept UPI & Indian gateway payments directly inside WhatsApp threads via Meta Payment Configuration.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
                <div>
                  <p className="text-sm font-medium text-foreground">Enable WhatsApp Native Payments</p>
                  <p className="text-xs text-muted-foreground">
                    Use Meta Payment Configuration ID linked in WhatsApp Manager for instant UPI checkout.
                  </p>
                </div>
                <Switch
                  checked={waPay.enabled}
                  disabled={!canEditSettings}
                  onCheckedChange={(v) => setWaPay((p) => ({ ...p, enabled: v }))}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Payment Configuration ID (Meta)</Label>
                  <Input
                    disabled={!canEditSettings}
                    placeholder="e.g. flyongo-upi-prod"
                    value={waPay.payment_configuration_id}
                    onChange={(e) =>
                      setWaPay((p) => ({ ...p, payment_configuration_id: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Indian Gateway</Label>
                  <select
                    disabled={!canEditSettings}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={waPay.gateway}
                    onChange={(e) =>
                      setWaPay((p) => ({
                        ...p,
                        gateway: e.target.value as WorkspaceWaPayConfig['gateway'],
                      }))
                    }
                  >
                    <option value="upi">WhatsApp UPI Direct (₹0 Fee)</option>
                    <option value="razorpay">Razorpay India</option>
                    <option value="payu">PayU India</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Order Confirmation Message</Label>
                <Textarea
                  rows={2}
                  disabled={!canEditSettings}
                  value={waPay.order_confirmation_text}
                  onChange={(e) =>
                    setWaPay((p) => ({ ...p, order_confirmation_text: e.target.value }))
                  }
                />
              </div>

              {canEditSettings && (
                <Button onClick={handleSave} disabled={saving}>
                  {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Save Campaign & WA Pay Settings
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Conversation Credit & Category Cost Ledger */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Coins className="size-4 text-primary" />
                    Conversation Credit & INR Usage
                  </CardTitle>
                  <CardDescription>
                    Meta category-wise breakdown (`MC`, `MLC`, `UC`, `AC`, `SC`, `SC Free`, `WA Pay`) in ₹ INR.
                  </CardDescription>
                </div>
                <select
                  className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                >
                  <option value={7}>Last 7 days</option>
                  <option value={30}>Last 30 days</option>
                  <option value={90}>Last 90 days</option>
                </select>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {credits && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3.5">
                    <div>
                      <p className="text-xs text-muted-foreground">Free Service Messages (Monthly)</p>
                      <p className="text-lg font-semibold text-foreground">
                        {credits.freeServiceUsed.toLocaleString('en-IN')} /{' '}
                        {credits.freeServiceQuota.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Estimated Period Spend</p>
                      <p className="text-lg font-semibold text-primary">
                        ₹{credits.summary.TOTAL.costInr.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="p-2.5">Category</th>
                          <th className="p-2.5 text-right">Messages / Conv.</th>
                          <th className="p-2.5 text-right">Est. Cost (INR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {CREDIT_ROWS.map((row) => {
                          const stat = credits.summary[row.key];
                          return (
                            <tr key={row.key} className={row.key === 'TOTAL' ? 'font-semibold bg-muted/20' : ''}>
                              <td className="p-2.5">
                                <p className="text-foreground">{row.label}</p>
                                <p className="text-[11px] text-muted-foreground">{row.desc}</p>
                              </td>
                              <td className="p-2.5 text-right">{stat.count.toLocaleString('en-IN')}</td>
                              <td className="p-2.5 text-right">₹{stat.costInr.toFixed(2)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <Megaphone className="size-3.5 text-primary" />
                Note: Actual Meta invoices depend on your WhatsApp Business Account currency and active promotions.
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
