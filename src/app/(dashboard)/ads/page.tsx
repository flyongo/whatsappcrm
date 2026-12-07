'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Camera,
  Link2,
  Loader2,
  Megaphone,
  PauseCircle,
  PlayCircle,
  QrCode,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { AdsCampaign } from '@/types';
import { InstagramQuickflowsPanel } from '@/components/ads/instagram-quickflows-panel';

const AD_TYPE_LABELS: Record<AdsCampaign['ad_type'], string> = {
  click_to_whatsapp: 'Click to WhatsApp Ad',
  whatsapp_status: 'WhatsApp Status Ad (NEW)',
  lead_form: 'Lead Form Ad',
  website_to_whatsapp: 'Website to WhatsApp Ad',
};

export default function AdsManagerPage() {
  return (
    <Suspense fallback={null}>
      <AdsManagerInner />
    </Suspense>
  );
}

function AdsManagerInner() {
  const searchParams = useSearchParams();
  const initialTypeParam = searchParams.get('type');
  const resolvedInitialType: AdsCampaign['ad_type'] =
    initialTypeParam === 'whatsapp_status' ||
    initialTypeParam === 'lead_form' ||
    initialTypeParam === 'website_to_whatsapp' ||
    initialTypeParam === 'click_to_whatsapp'
      ? initialTypeParam
      : 'click_to_whatsapp';

  const [tab, setTab] = useState<'campaigns' | 'ads_agent' | 'trends' | 'growth_tools' | 'ig_quickflows'>('ads_agent');
  const [ads, setAds] = useState<AdsCampaign[]>([]);
  const [flows, setFlows] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [agents, setAgents] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);

  // AI Ads Agent state
  const [adType, setAdType] = useState<AdsCampaign['ad_type']>(resolvedInitialType);

  useEffect(() => {
    if (
      initialTypeParam === 'whatsapp_status' ||
      initialTypeParam === 'lead_form' ||
      initialTypeParam === 'website_to_whatsapp' ||
      initialTypeParam === 'click_to_whatsapp'
    ) {
      setAdType(initialTypeParam);
      setTab('ads_agent');
    }
  }, [initialTypeParam]);
  const [businessName, setBusinessName] = useState('FLYONGO Travel');
  const [websiteUrl, setWebsiteUrl] = useState('https://flyongo.com');
  const [targetAudience, setTargetAudience] = useState('Indian families & business travellers planning 2026 trips');
  const [aspectRatio, setAspectRatio] = useState('3:4');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [budgetInr, setBudgetInr] = useState(1000);
  const [metaAdId, setMetaAdId] = useState('');
  const [triggerFlowId, setTriggerFlowId] = useState('');
  const [triggerAgentId, setTriggerAgentId] = useState('');

  const [headline, setHeadline] = useState('');
  const [primaryText, setPrimaryText] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Send WhatsApp Message');
  const [imagePrompt, setImagePrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  // Growth Tools: WhatsApp Link & Website Widget
  const [waPhone, setWaPhone] = useState('919650388585');
  const [waMessage, setWaMessage] = useState('Hi FLYONGO! I want the best flight & tour quote.');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Meta Ad Library & Trends + Ad Creative A/B Tester
  const [trendQuery, setTrendQuery] = useState('flights holiday packages');
  const [trendIndustry, setTrendIndustry] = useState('Travel & Tourism');
  const [trendCountry, setTrendCountry] = useState('IN');
  const [loadingTrends, setLoadingTrends] = useState(false);
  const [trendsData, setTrendsData] = useState<{
    adLibraryUrl: string;
    searchProvider: string;
    usedAi: boolean;
    liveAds: Array<{
      title: string;
      body: string;
      pageName?: string;
      url: string;
      source: 'meta_ad_library' | 'web_trends';
    }>;
    featureKeywords: {
      ctwa_ads: string[];
      instagram_quickflows: string[];
      whatsapp_templates: string[];
      broadcast_campaigns: string[];
    };
    trendingHooks: Array<{
      headline: string;
      primary_text: string;
      cta_label: string;
      hook_angle: string;
      estimated_ctr: string;
    }>;
  } | null>(null);

  const [testingAd, setTestingAd] = useState(false);
  const [adTestResult, setAdTestResult] = useState<{
    score: number;
    policy_status: string;
    used_ai: boolean;
    strengths: string[];
    improvements: string[];
    challenger: {
      headline: string;
      primary_text: string;
      cta_label: string;
    };
  } | null>(null);

  async function runTrendsResearch() {
    setLoadingTrends(true);
    try {
      const res = await fetch('/api/ads/trends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'research',
          businessName,
          industry: trendIndustry,
          websiteUrl,
          targetAudience,
          country: trendCountry,
          query: trendQuery,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setTrendsData(data);
      }
    } finally {
      setLoadingTrends(false);
    }
  }

  async function runAdTest() {
    setTestingAd(true);
    try {
      const res = await fetch('/api/ads/trends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_ad',
          ad_type: adType,
          targetAudience,
          headline,
          primary_text: primaryText,
          cta_label: ctaLabel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.testResult) {
        setAdTestResult(data.testResult);
      }
    } finally {
      setTestingAd(false);
    }
  }

  function handleCopyKeyword(key: string, value: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  }

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ads', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setAds(data.ads ?? []);
        setFlows(data.flows ?? []);
        setAgents(data.agents ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleGenerateAd() {
    setGenerating(true);
    try {
      const res = await fetch('/api/ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          ad_type: adType,
          business_name: businessName,
          website_url: websiteUrl,
          target_audience: targetAudience,
          aspect_ratio: aspectRatio,
          media_type: mediaType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to generate ad');
        return;
      }
      setHeadline(data.draft.headline ?? '');
      setPrimaryText(data.draft.primary_text ?? '');
      setCtaLabel(data.draft.cta_label ?? 'Send WhatsApp Message');
      setImagePrompt(data.draft.image_prompt ?? '');
      toast.success('AI generated your WhatsApp Ad creative & copy!');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveCampaign() {
    setSaving(true);
    try {
      const res = await fetch('/api/ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          name: headline || `${AD_TYPE_LABELS[adType]} — ${businessName}`,
          ad_type: adType,
          website_url: websiteUrl,
          target_audience: targetAudience,
          meta_ad_id: metaAdId || null,
          headline,
          primary_text: primaryText,
          cta_label: ctaLabel,
          media_type: mediaType,
          aspect_ratio: aspectRatio,
          image_prompt: imagePrompt,
          trigger_flow_id: triggerFlowId || null,
          trigger_agent_id: triggerAgentId || null,
          daily_budget_inr: budgetInr,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error(d.error ?? 'Failed to save campaign');
        return;
      }
      toast.success('Ad campaign & Meta Ad Flow Trigger saved!');
      setHeadline('');
      setPrimaryText('');
      setImagePrompt('');
      setMetaAdId('');
      setTab('campaigns');
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(ad: AdsCampaign) {
    const res = await fetch('/api/ads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle', id: ad.id, status: ad.status }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(d.error ?? 'Could not update ad status');
      return;
    }
    toast.success(ad.status === 'active' ? 'Campaign paused' : 'Campaign activated');
    await loadData();
  }

  async function handleDelete(id: string) {
    const res = await fetch('/api/ads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(d.error ?? 'Could not delete campaign');
      return;
    }
    toast.success('Campaign deleted');
    await loadData();
  }

  const waDirectLink = useMemo(() => {
    const cleanPhone = waPhone.replace(/\D/g, '');
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waMessage)}`;
  }, [waPhone, waMessage]);

  const widgetSnippet = useMemo(
    () =>
      `<a href="${waDirectLink}" target="_blank" rel="noopener" style="position:fixed;bottom:20px;right:20px;z-index:9999;background:#5919ec;color:#fff;padding:12px 18px;border-radius:9999px;font-family:sans-serif;font-weight:600;text-decoration:none;box-shadow:0 8px 24px rgba(89,25,236,0.35)">Chat on WhatsApp</a>`,
    [waDirectLink],
  );

  function copyValue(key: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    toast.success('Copied to clipboard');
    setTimeout(() => setCopiedKey(null), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-foreground">Ads Manager &amp; Growth Tools</h1>
            <Badge className="text-[10px]">AI · CTWA · STATUS ADS</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Generate Click-to-WhatsApp, Status &amp; Lead Form ads, bind Meta Ad IDs to instant Chatflows, and create wa.me links &amp; website widgets.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={tab === 'ads_agent' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab('ads_agent')}
          >
            <Sparkles className="mr-1.5 size-4" />
            Ads Agent AI
          </Button>
          <Button
            variant={tab === 'campaigns' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab('campaigns')}
          >
            <Megaphone className="mr-1.5 size-4" />
            Saved Ads &amp; Flow Triggers ({ads.length})
          </Button>
          <Button
            variant={tab === 'growth_tools' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab('growth_tools')}
          >
            <Link2 className="mr-1.5 size-4" />
            WA Link &amp; Website Widget
          </Button>
          <Button
            variant={tab === 'ig_quickflows' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab('ig_quickflows')}
          >
            <Camera className="mr-1.5 size-4" />
            Instagram Quickflows
          </Button>
          <Button
            variant={tab === 'trends' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab('trends')}
          >
            Meta Ad Library &amp; Trends
          </Button>
        </div>
      </div>

      {tab === 'ads_agent' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Wand2 className="size-4 text-primary" />
                AI Ads Agent
                <Badge variant="secondary" className="text-[10px]">AI-POWERED</Badge>
              </CardTitle>
              <CardDescription>
                Create high-converting Click-to-WhatsApp, Status Ad &amp; Lead Form creatives tailored for INR campaigns.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(Object.keys(AD_TYPE_LABELS) as AdsCampaign['ad_type'][]).map((k) => (
                  <Button
                    key={k}
                    type="button"
                    size="sm"
                    variant={adType === k ? 'default' : 'outline'}
                    onClick={() => setAdType(k)}
                  >
                    {AD_TYPE_LABELS[k]}
                  </Button>
                ))}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Business / Brand Name</Label>
                  <Input value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Website / Landing URL</Label>
                  <Input value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Target Audience</Label>
                <Input value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Media Format</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={mediaType}
                    onChange={(e) => setMediaType(e.target.value as 'image' | 'video')}
                  >
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Aspect Ratio</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                  >
                    <option value="3:4">3:4 (Feed Portrait)</option>
                    <option value="1:1">1:1 (Square)</option>
                    <option value="9:16">9:16 (WhatsApp Status / Reels)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Daily Budget (INR)</Label>
                  <Input
                    type="number"
                    min={100}
                    value={budgetInr}
                    onChange={(e) => setBudgetInr(Number(e.target.value) || 500)}
                  />
                </div>
              </div>

              <Button type="button" onClick={() => void handleGenerateAd()} disabled={generating}>
                {generating ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Sparkles className="mr-2 size-4" />}
                Generate Ad with AI
              </Button>

              <div className="space-y-3 border-t border-border pt-4">
                <div className="space-y-1.5">
                  <Label>Ad Headline</Label>
                  <Input
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="e.g. FLYONGO Flash Flight Deals in ₹"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Primary Text</Label>
                  <Textarea
                    rows={3}
                    value={primaryText}
                    onChange={(e) => setPrimaryText(e.target.value)}
                    placeholder="Primary ad copy shown above creative..."
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>CTA Button Label</Label>
                    <Input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Meta Ad ID (Multiple Ad Chatflow Trigger PREMIUM)</Label>
                    <Input
                      value={metaAdId}
                      onChange={(e) => setMetaAdId(e.target.value)}
                      placeholder="Optional Meta Ad source_id (e.g. 12021459...)"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Trigger Chatbot Flow on Click</Label>
                    <select
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={triggerFlowId}
                      onChange={(e) => setTriggerFlowId(e.target.value)}
                    >
                      <option value="">Default Routing</option>
                      {flows.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.status})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Assign AI Sales Agent</Label>
                    <select
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={triggerAgentId}
                      onChange={(e) => setTriggerAgentId(e.target.value)}
                    >
                      <option value="">Workspace Default AI Agent</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <Button type="button" onClick={() => void handleSaveCampaign()} disabled={saving}>
                  {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Save Campaign &amp; Ad Flow Trigger
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void runAdTest()}
                  disabled={testingAd || (!headline.trim() && !primaryText.trim())}
                >
                  {testingAd && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Test &amp; Score Ad (A/B)
                </Button>
              </div>

              {adTestResult && (
                <div className="mt-4 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">Ad Creative Score:</span>
                      <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                        {adTestResult.score}/100
                      </span>
                      <span className="rounded-full border border-border px-2 py-0.5 text-xs">
                        Policy: {adTestResult.policy_status}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {adTestResult.used_ai ? 'AI Audit' : 'Heuristic Audit'}
                      </span>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2 text-xs">
                    <div className="space-y-1">
                      <p className="font-semibold text-emerald-500">Strengths</p>
                      <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                        {adTestResult.strengths.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold text-amber-500">Improvements</p>
                      <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                        {adTestResult.improvements.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/70 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">A/B Challenger Variant</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setHeadline(adTestResult.challenger.headline);
                          setPrimaryText(adTestResult.challenger.primary_text);
                          setCtaLabel(adTestResult.challenger.cta_label);
                        }}
                      >
                        Apply Challenger
                      </Button>
                    </div>
                    <p className="text-xs font-medium">{adTestResult.challenger.headline}</p>
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                      {adTestResult.challenger.primary_text}
                    </p>
                    <p className="text-[11px] text-indigo-400">
                      CTA: {adTestResult.challenger.cta_label}
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Live Ad Preview */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Live Meta Ad Preview</CardTitle>
              <CardDescription>{AD_TYPE_LABELS[adType]} · {aspectRatio}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">{businessName}</span>
                  <Badge variant="outline" className="text-[10px]">Sponsored</Badge>
                </div>
                <p className="text-xs text-foreground">
                  {primaryText || 'Generate or type your primary ad text to preview how Indian WhatsApp shoppers will see your offer.'}
                </p>
                <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-border bg-gradient-to-br from-primary/20 via-violet-500/10 to-amber-500/10 p-4 text-center text-xs text-muted-foreground">
                  {imagePrompt || `Creative Brief (${aspectRatio} ${mediaType})`}
                </div>
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="text-xs font-semibold text-foreground truncate">
                    {headline || `${businessName} Official Offer`}
                  </span>
                  <Badge className="shrink-0 text-[10px]">{ctaLabel}</Badge>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Budget: ₹{budgetInr.toLocaleString('en-IN')}/day · Auto-attributed via Meta `referral.ctwa_clid` &amp; `meta_ad_id`.
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'campaigns' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Configured Ads &amp; Meta-Ad Flow Triggers</CardTitle>
            <CardDescription>
              Inbound customers clicking a Meta Ad matching `meta_ad_id` launch its mapped Chatbot Flow automatically.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Loading ads...
              </div>
            ) : ads.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No ads saved yet — create one in Ads Agent AI.
              </p>
            ) : (
              <div className="space-y-3">
                {ads.map((ad) => (
                  <div
                    key={ad.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3.5"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">{ad.name}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {AD_TYPE_LABELS[ad.ad_type]}
                        </Badge>
                        <Badge variant={ad.status === 'active' ? 'default' : 'secondary'} className="text-[10px]">
                          {ad.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Budget: ₹{Number(ad.daily_budget_inr).toLocaleString('en-IN')}/day
                        {ad.meta_ad_id ? ` · Meta Ad ID: ${ad.meta_ad_id}` : ''}
                        {ad.trigger_flow_id
                          ? ` · Flow: ${flows.find((f) => f.id === ad.trigger_flow_id)?.name ?? ad.trigger_flow_id}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => void handleToggle(ad)}>
                        {ad.status === 'active' ? (
                          <><PauseCircle className="mr-1 size-3.5" /> Pause</>
                        ) : (
                          <><PlayCircle className="mr-1 size-3.5" /> Activate</>
                        )}
                      </Button>
                      <Button size="icon-sm" variant="ghost" onClick={() => void handleDelete(ad.id)}>
                        <Trash2 className="size-4 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'growth_tools' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <QrCode className="size-4 text-primary" />
                WhatsApp Link &amp; Click Generator
              </CardTitle>
              <CardDescription>
                Create instant `wa.me` links with pre-filled messages for Instagram bio, emails, and QR flyers.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>WhatsApp Business Number (with country code)</Label>
                <Input value={waPhone} onChange={(e) => setWaPhone(e.target.value)} placeholder="919650388585" />
              </div>
              <div className="space-y-1.5">
                <Label>Pre-filled Customer Message</Label>
                <Textarea rows={2} value={waMessage} onChange={(e) => setWaMessage(e.target.value)} />
              </div>
              <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs break-all font-mono">
                {waDirectLink}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => copyValue('link', waDirectLink)}>
                  {copiedKey === 'link' ? <Check className="mr-1.5 size-3.5" /> : <Copy className="mr-1.5 size-3.5" />}
                  Copy wa.me Link
                </Button>
                <a href={waDirectLink} target="_blank" rel="noreferrer">
                  <Button type="button" size="sm" variant="outline">
                    <ExternalLink className="mr-1.5 size-3.5" /> Test Link
                  </Button>
                </a>
                <a
                  href={`https://api.qrserver.com/v1/create-qr-code/?size=360x360&data=${encodeURIComponent(waDirectLink)}`}
                  target="_blank"
                  rel="noreferrer"
                  download="flyongo-whatsapp-qr.png"
                >
                  <Button type="button" size="sm" variant="outline">
                    <QrCode className="mr-1.5 size-3.5" /> Open / Download QR
                  </Button>
                </a>
              </div>
              <div className="flex items-center gap-3 rounded-lg border border-border bg-background p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(waDirectLink)}`}
                  alt="WhatsApp QR Code"
                  className="h-24 w-24 rounded border border-border bg-white p-1"
                />
                <div className="text-xs text-muted-foreground space-y-1">
                  <p className="font-medium text-foreground">Instant Print &amp; Flyer QR</p>
                  <p>Scan with any phone camera to open your pre-filled WhatsApp chat immediately.</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Code2 className="size-4 text-primary" />
                WhatsApp Website Chat Button Widget
              </CardTitle>
              <CardDescription>
                Paste this branded floating button snippet before `&lt;/body&gt;` on your website.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea rows={5} readOnly value={widgetSnippet} className="font-mono text-xs" />
              <Button type="button" size="sm" onClick={() => copyValue('widget', widgetSnippet)}>
                {copiedKey === 'widget' ? <Check className="mr-1.5 size-3.5" /> : <Copy className="mr-1.5 size-3.5" />}
                Copy HTML Widget Snippet
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'trends' && (
        <div className="space-y-4">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Meta Ad Library &amp; Niche Trends</h2>
                  <p className="text-xs text-muted-foreground">
                    Search Meta Ad Library and live web trends for your business to extract top keywords across CTWA Ads, Instagram Quickflows, WhatsApp Templates, and Broadcasts.
                  </p>
                </div>
                {trendsData?.adLibraryUrl && (
                  <a
                    href={trendsData.adLibraryUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    Open Live Meta Ad Library
                  </a>
                )}
              </div>

              <div className="grid gap-3 md:grid-cols-4">
                <div className="space-y-1 md:col-span-2">
                  <label className="text-xs font-medium">Search Keywords / Competitor / Niche</label>
                  <input
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={trendQuery}
                    onChange={(e) => setTrendQuery(e.target.value)}
                    placeholder="e.g. flights holiday packages, skincare, real estate"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Industry</label>
                  <input
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={trendIndustry}
                    onChange={(e) => setTrendIndustry(e.target.value)}
                    placeholder="Travel & Tourism"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Country Code</label>
                  <input
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm uppercase"
                    value={trendCountry}
                    onChange={(e) => setTrendCountry(e.target.value.toUpperCase())}
                    placeholder="IN"
                    maxLength={4}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" onClick={() => void runTrendsResearch()} disabled={loadingTrends}>
                  {loadingTrends && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Search Meta Ad Library &amp; Trends
                </Button>
                {trendsData && (
                  <span className="text-xs text-muted-foreground">
                    Source: {trendsData.searchProvider} {trendsData.usedAi ? '• AI Keyword Synthesis Active' : '• Heuristic Fallback'}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {trendsData && (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                {(
                  [
                    ['ctwa_ads', 'Click-to-WhatsApp Ads Keywords'],
                    ['instagram_quickflows', 'Instagram Quickflows Keywords'],
                    ['whatsapp_templates', 'WhatsApp Templates Keywords'],
                    ['broadcast_campaigns', 'Broadcast Campaigns Keywords'],
                  ] as const
                ).map(([featureKey, label]) => (
                  <Card key={featureKey}>
                    <CardContent className="pt-5 space-y-2.5">
                      <h3 className="text-sm font-semibold">{label}</h3>
                      <div className="flex flex-wrap gap-1.5">
                        {trendsData.featureKeywords[featureKey].map((kw) => {
                          const keyId = `${featureKey}:${kw}`;
                          return (
                            <button
                              key={keyId}
                              type="button"
                              onClick={() => handleCopyKeyword(keyId, kw)}
                              className="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs hover:bg-muted transition"
                              title="Click to copy keyword"
                            >
                              {copiedKey === keyId ? `Copied: ${kw}` : kw}
                            </button>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Card>
                <CardContent className="pt-5 space-y-3">
                  <h3 className="text-sm font-semibold">Trending Ad Concepts (1-Click Apply to Ad Studio)</h3>
                  <div className="grid gap-3 md:grid-cols-3">
                    {trendsData.trendingHooks.map((hook, idx) => (
                      <div key={idx} className="rounded-xl border border-border/70 p-3.5 space-y-2 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span>{hook.hook_angle}</span>
                            <span className="font-semibold text-emerald-500">{hook.estimated_ctr}</span>
                          </div>
                          <p className="text-sm font-semibold">{hook.headline}</p>
                          <p className="text-xs text-muted-foreground">{hook.primary_text}</p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setHeadline(hook.headline);
                            setPrimaryText(hook.primary_text);
                            setCtaLabel(hook.cta_label);
                            setTab('ads_agent');
                          }}
                        >
                          Apply to Ad Studio
                        </Button>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-5 space-y-3">
                  <h3 className="text-sm font-semibold">Live Ad Library &amp; Web Trend Snippets</h3>
                  {trendsData.liveAds.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No live snippets returned for this query — use the &quot;Open Live Meta Ad Library&quot; button above or connect a Meta / Search key in Settings.
                    </p>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                      {trendsData.liveAds.map((item, idx) => (
                        <div key={idx} className="rounded-lg border border-border/60 p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold line-clamp-1">{item.title}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase">
                              {item.source === 'meta_ad_library' ? 'Meta Ad Library' : 'Web Trend'}
                            </span>
                          </div>
                          {item.pageName && (
                            <p className="text-[11px] text-muted-foreground">Page: {item.pageName}</p>
                          )}
                          <p className="text-xs text-muted-foreground line-clamp-3">{item.body}</p>
                          {item.url && (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-block text-[11px] text-indigo-400 hover:underline"
                            >
                              View source
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {tab === 'ig_quickflows' && <InstagramQuickflowsPanel />}
    </div>
  );
}
