'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Bot,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Globe,
  Layers,
  Loader2,
  Megaphone,
  MessageCircle,
  PauseCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
  Webhook,
} from 'lucide-react'
import { toast } from 'sonner'
import { downloadCsv } from '@/lib/export/csv'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { MetaChannel, MetaLeadSubmission } from '@/types'

interface FlowOption {
  id: string
  name: string
  status: string
}

interface MetaAdCampaignRow {
  id: string
  name: string
  status: string
  effective_status?: string
  objective?: string
  daily_budget?: string
  insights?: {
    data?: Array<{
      impressions?: string
      clicks?: string
      spend?: string
      ctr?: string
    }>
  }
}

export default function MetaChannelsPage() {
  const [tab, setTab] = useState<'channels' | 'meta_ads' | 'leads' | 'mcp' | 'widget'>('channels')
  const [channelFilter, setChannelFilter] = useState<'all' | MetaChannel['channel']>('all')
  const [channels, setChannels] = useState<MetaChannel[]>([])
  const [leads, setLeads] = useState<MetaLeadSubmission[]>([])
  const [flows, setFlows] = useState<FlowOption[]>([])
  const [waConfigured, setWaConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingNew, setTestingNew] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [widgetPhone, setWidgetPhone] = useState('919650388585')
  const [widgetGreeting, setWidgetGreeting] = useState('Hi FlyOnGo!')

  const [channelType, setChannelType] = useState<MetaChannel['channel']>('instagram')
  const [displayName, setDisplayName] = useState('')
  const [externalId, setExternalId] = useState('')
  const [pixelId, setPixelId] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [verifyToken, setVerifyToken] = useState('flyongo_meta_verify')
  const [defaultFlowId, setDefaultFlowId] = useState('')
  const [welcomeText, setWelcomeText] = useState(
    'Hi! Thanks for reaching out to FlyOnGo. How can we help you today?',
  )

  const [campaigns, setCampaigns] = useState<MetaAdCampaignRow[]>([])
  const [adAccountName, setAdAccountName] = useState('')
  const [loadingCampaigns, setLoadingCampaigns] = useState(false)

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://whatsappcrm-orpin.vercel.app'
  const webhookUrl = `${origin}/api/meta/webhook`

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/meta/channels')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not load Meta channels')
        return
      }
      setChannels(data.channels ?? [])
      setLeads(data.leads ?? [])
      setFlows(data.flows ?? [])
      setWaConfigured(Boolean(data.whatsapp?.phone_number_id))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function testNewChannel() {
    if (!externalId.trim() || !accessToken.trim()) {
      toast.error('Enter the Meta Page/IG/Ad Account ID and Access Token to test')
      return
    }
    setTestingNew(true)
    try {
      const res = await fetch('/api/meta/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          channel: channelType,
          external_account_id: externalId,
          access_token: accessToken,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        toast.error(data.error || 'Meta Graph verification failed')
        return
      }
      toast.success(data.detail || 'Meta Graph connection verified!')
    } finally {
      setTestingNew(false)
    }
  }

  async function saveChannel() {
    if (!displayName.trim() || !externalId.trim() || saving) {
      if (!displayName.trim() || !externalId.trim()) {
        toast.error('Display name and Page/Account ID are required')
      }
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/meta/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: channelType,
          display_name: displayName,
          external_account_id: externalId,
          page_id: externalId,
          access_token: accessToken,
          verify_token: verifyToken,
          default_flow_id: defaultFlowId || null,
          auto_welcome_text: welcomeText,
          config: pixelId.trim() ? { pixel_id: pixelId.trim() } : {},
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not save Meta channel')
        return
      }
      toast.success(`Connected ${channelType.replace(/_/g, ' ')} channel!`)
      setDisplayName('')
      setExternalId('')
      setPixelId('')
      setAccessToken('')
      void loadAll()
    } finally {
      setSaving(false)
    }
  }

  async function runChannelAction(ch: MetaChannel, action: 'test' | 'subscribe_webhook') {
    setBusyId(ch.id)
    try {
      const res = await fetch('/api/meta/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id: ch.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        toast.error(data.error || 'Meta action failed')
        return
      }
      toast.success(data.detail || 'Success')
    } finally {
      setBusyId(null)
    }
  }

  async function toggleChannelActive(ch: MetaChannel, nextActive: boolean) {
    const res = await fetch('/api/meta/channels', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: ch.id, is_active: nextActive }),
    })
    if (res.ok) {
      setChannels((prev) => prev.map((c) => (c.id === ch.id ? { ...c, is_active: nextActive } : c)))
      toast.success(nextActive ? `${ch.display_name} activated` : `${ch.display_name} paused`)
    }
  }

  async function loadMetaCampaigns(channelId?: string) {
    setLoadingCampaigns(true)
    try {
      const qs = channelId ? `?channelId=${encodeURIComponent(channelId)}` : ''
      const res = await fetch(`/api/meta/channels/campaigns${qs}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not sync Meta Ads campaigns')
        return
      }
      setCampaigns(data.campaigns ?? [])
      setAdAccountName(data.accountName || '')
      if (data.connected) {
        toast.success(`Synced ${(data.campaigns ?? []).length} Meta Ad campaigns`)
      }
    } finally {
      setLoadingCampaigns(false)
    }
  }

  async function copy(key: string, val: string) {
    await navigator.clipboard.writeText(val)
    setCopied(key)
    toast.success('Copied to clipboard')
    setTimeout(() => setCopied(null), 1500)
  }

  const igCount = channels.filter((c) => c.channel === 'instagram').length
  const fbCount = channels.filter((c) => c.channel === 'messenger').length
  const adCount = channels.filter((c) => c.channel === 'meta_ads' || c.channel === 'meta_lead_ads').length
  const filteredChannels =
    channelFilter === 'all' ? channels : channels.filter((c) => c.channel === channelFilter)

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'flyongo-meta-crm': {
          url: `${origin}/api/mcp`,
          headers: {
            Authorization: 'Bearer YOUR_WORKSPACE_API_KEY',
          },
        },
      },
    },
    null,
    2,
  )

  const cleanWidgetPhone = widgetPhone.replace(/\D/g, '') || '919650388585'
  const omniWidgetSnippet = `<script>
(function(){
  var b=document.createElement('a');
  b.href='https://wa.me/${cleanWidgetPhone}?text=${encodeURIComponent(widgetGreeting)}';
  b.target='_blank';
  b.innerHTML='💬 Chat on WhatsApp / Meta';
  b.style.cssText='position:fixed;bottom:20px;right:20px;z-index:9999;background:#10b981;color:#fff;padding:12px 18px;border-radius:999px;font-family:sans-serif;font-weight:600;text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,0.25);';
  document.body.appendChild(b);
})();
</script>`

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            FlyOnGo Meta 360° Channels, Ads &amp; MCP Hub
          </h2>
          <p className="text-sm text-muted-foreground">
            Connect multiple Instagram Business DMs, Facebook Messenger Pages, Meta Ad Accounts (CTWA &amp; Campaigns), and Instant Lead Forms in one unified CRM.
          </p>
        </div>
        <Badge variant={waConfigured ? 'secondary' : 'outline'}>
          WhatsApp Cloud: {waConfigured ? 'Connected' : 'Pending'}
        </Badge>
      </div>

      {/* Meta 3-Pillar Overview Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-emerald-500/25 bg-emerald-500/5">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">WhatsApp Cloud API</p>
              <p className="text-lg font-semibold text-foreground">{waConfigured ? 'Active' : 'Setup Pending'}</p>
            </div>
            <MessageCircle className="size-6 text-emerald-500" />
          </CardContent>
        </Card>
        <Card className="border-pink-500/25 bg-pink-500/5">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Multi-Instagram DMs</p>
              <p className="text-lg font-semibold text-foreground">{igCount} Connected</p>
            </div>
            <Camera className="size-6 text-pink-500" />
          </CardContent>
        </Card>
        <Card className="border-sky-500/25 bg-sky-500/5">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Multi-Facebook Pages</p>
              <p className="text-lg font-semibold text-foreground">{fbCount} Connected</p>
            </div>
            <Users className="size-6 text-sky-500" />
          </CardContent>
        </Card>
        <Card className="border-violet-500/25 bg-violet-500/5">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">Meta Ads &amp; Lead Forms</p>
              <p className="text-lg font-semibold text-foreground">{adCount} Connected</p>
            </div>
            <Megaphone className="size-6 text-violet-500" />
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {(
          [
            { id: 'channels', label: 'Meta Connectors (IG / FB / Ads)', icon: Layers },
            { id: 'meta_ads', label: 'Meta Ads Manager Sync', icon: Megaphone },
            { id: 'leads', label: `Meta Lead Ads (${leads.length})`, icon: Users },
            { id: 'mcp', label: 'AI Tools (MCP Server)', icon: Bot },
            { id: 'widget', label: 'Omnichannel Growth Widget', icon: Globe },
          ] as const
        ).map((item) => {
          const Icon = item.icon
          return (
            <Button
              key={item.id}
              size="sm"
              variant={tab === item.id ? 'default' : 'ghost'}
              onClick={() => {
                setTab(item.id)
                if (item.id === 'meta_ads' && campaigns.length === 0) {
                  void loadMetaCampaigns()
                }
              }}
              className="gap-1.5"
            >
              <Icon className="size-4" />
              {item.label}
            </Button>
          )
        })}
      </div>

      {tab === 'channels' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Connect Multi-Instagram, Facebook or Meta Ads</CardTitle>
              <CardDescription>
                Add as many Instagram accounts, Facebook Pages, or Meta Ad Accounts as needed. Point Meta App webhooks to:
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-2 rounded-md bg-muted p-2.5 text-xs">
                <code className="flex-1 truncate font-mono">{webhookUrl}</code>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => copy('wh', webhookUrl)}>
                  {copied === 'wh' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </div>

              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={channelType}
                onChange={(e) => setChannelType(e.target.value as MetaChannel['channel'])}
              >
                <option value="instagram">Instagram Business Account (Multi-IG DM)</option>
                <option value="messenger">Facebook Messenger Page (Multi-FB Page)</option>
                <option value="meta_ads">Meta Ads Manager (Ad Account &amp; CTWA)</option>
                <option value="meta_lead_ads">Meta Lead Ads (Instant Forms)</option>
                <option value="webchat">Website Live Chat</option>
              </select>

              <Input
                placeholder={
                  channelType === 'instagram'
                    ? 'Instagram Handle / Brand Name (e.g. @flyongoholidays)'
                    : channelType === 'meta_ads'
                      ? 'Ad Account Label (e.g. FlyOnGo India Performance Ads)'
                      : 'Page / Brand Display Name (e.g. FlyOnGo Holidays)'
                }
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
              <Input
                placeholder={
                  channelType === 'meta_ads'
                    ? 'Meta Ad Account ID (e.g. act_1234567890)'
                    : channelType === 'instagram'
                      ? 'Instagram Business Account ID (IG User ID)'
                      : 'Meta Page ID'
                }
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
              />
              {channelType === 'meta_ads' && (
                <Input
                  placeholder="Meta Pixel / Conversions API Dataset ID (optional)"
                  value={pixelId}
                  onChange={(e) => setPixelId(e.target.value)}
                />
              )}
              <Input
                type="password"
                placeholder={
                  channelType === 'meta_ads'
                    ? 'Meta Marketing API Access Token (ads_read / ads_management)'
                    : 'Meta Page / Instagram System User Access Token'
                }
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
              />
              {channelType !== 'meta_ads' && (
                <>
                  <Input
                    placeholder="Webhook Verify Token"
                    value={verifyToken}
                    onChange={(e) => setVerifyToken(e.target.value)}
                  />
                  <Input
                    placeholder="Auto-Welcome Reply Text"
                    value={welcomeText}
                    onChange={(e) => setWelcomeText(e.target.value)}
                  />
                </>
              )}
              {flows.length > 0 && (
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={defaultFlowId}
                  onChange={(e) => setDefaultFlowId(e.target.value)}
                >
                  <option value="">Default Automation Flow (Optional)</option>
                  {flows.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.status})
                    </option>
                  ))}
                </select>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button type="button" variant="outline" onClick={testNewChannel} disabled={testingNew || saving}>
                  {testingNew ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : (
                    <FlaskConical className="mr-1.5 size-4" />
                  )}
                  Test Meta Connection
                </Button>
                <Button onClick={saveChannel} disabled={saving || testingNew}>
                  <Plus className="mr-1.5 size-4" /> {saving ? 'Connecting…' : 'Connect Meta Channel'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Connected Meta Accounts ({filteredChannels.length})</CardTitle>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['all', 'All'],
                      ['instagram', 'IG'],
                      ['messenger', 'FB'],
                      ['meta_ads', 'Ads'],
                      ['meta_lead_ads', 'Leads'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setChannelFilter(val)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        channelFilter === val
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {loading ? (
                <p className="text-xs text-muted-foreground">Loading channels…</p>
              ) : filteredChannels.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  No Meta channels in this view yet. Add Instagram, Facebook Page, or Meta Ads on the left.
                </p>
              ) : (
                filteredChannels.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {ch.channel === 'instagram' ? (
                          <Camera className="size-3.5 shrink-0 text-pink-500" />
                        ) : ch.channel === 'meta_ads' ? (
                          <Megaphone className="size-3.5 shrink-0 text-violet-500" />
                        ) : (
                          <MessageCircle className="size-3.5 shrink-0 text-sky-400" />
                        )}
                        <span className="truncate font-semibold text-foreground">{ch.display_name}</span>
                        <Badge variant="secondary" className="text-[10px] uppercase">
                          {ch.channel.replace(/_/g, ' ')}
                        </Badge>
                        {ch.is_active ? (
                          <CheckCircle2 className="size-3.5 text-emerald-500" />
                        ) : (
                          <PauseCircle className="size-3.5 text-muted-foreground" />
                        )}
                      </div>
                      <p className="truncate font-mono text-muted-foreground">ID: {ch.external_account_id}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px]"
                        disabled={busyId === ch.id}
                        onClick={() => void runChannelAction(ch, 'test')}
                      >
                        <FlaskConical className="mr-1 size-3" /> Test
                      </Button>
                      {(ch.channel === 'messenger' || ch.channel === 'instagram' || ch.channel === 'meta_lead_ads') && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          disabled={busyId === ch.id}
                          onClick={() => void runChannelAction(ch, 'subscribe_webhook')}
                        >
                          <Webhook className="mr-1 size-3" /> Subscribe
                        </Button>
                      )}
                      <Switch
                        checked={ch.is_active}
                        onCheckedChange={(v) => void toggleChannelActive(ch, v)}
                      />
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={async () => {
                          const res = await fetch(`/api/meta/channels?id=${ch.id}`, { method: 'DELETE' })
                          if (!res.ok) {
                            toast.error('Could not disconnect channel')
                            return
                          }
                          toast.success('Channel disconnected')
                          void loadAll()
                        }}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'meta_ads' && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Meta Ads Manager Live Campaigns {adAccountName ? `· ${adAccountName}` : ''}
              </CardTitle>
              <CardDescription>
                Live campaign performance (30-day impressions, clicks, spend, CTR) pulled from your connected Meta Ad Account.
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadMetaCampaigns()} disabled={loadingCampaigns}>
              {loadingCampaigns ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 size-3.5" />}
              Sync Live Campaigns
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {campaigns.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Connect a <strong>Meta Ads Manager</strong> account in the first tab, then click <strong>Sync Live Campaigns</strong>.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Campaign</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Objective</th>
                    <th className="py-2 pr-3">Impressions</th>
                    <th className="py-2 pr-3">Clicks</th>
                    <th className="py-2">Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {campaigns.map((c) => {
                    const ins = c.insights?.data?.[0]
                    return (
                      <tr key={c.id}>
                        <td className="py-2 pr-3 font-medium text-foreground">{c.name}</td>
                        <td className="py-2 pr-3">
                          <Badge variant="outline" className="text-[10px] uppercase">
                            {c.effective_status || c.status}
                          </Badge>
                        </td>
                        <td className="py-2 pr-3 text-muted-foreground">{c.objective || '—'}</td>
                        <td className="py-2 pr-3 font-mono">{ins?.impressions || '0'}</td>
                        <td className="py-2 pr-3 font-mono">{ins?.clicks || '0'}</td>
                        <td className="py-2 font-mono">{ins?.spend || '0.00'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'leads' && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Meta Lead Ads Instant Form Submissions</CardTitle>
              <CardDescription>
                Real-time leads captured from Facebook &amp; Instagram Instant Forms (`leadgen` webhook).
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={leads.length === 0}
              onClick={() =>
                downloadCsv(
                  `meta-lead-ads-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Full Name', 'Phone', 'Email', 'Form ID', 'Ad ID', 'Captured At'],
                  leads.map((l) => [
                    l.full_name ?? '',
                    l.phone ?? '',
                    l.email ?? '',
                    l.form_id ?? '',
                    l.ad_id ?? '',
                    l.created_at,
                  ]),
                )
              }
            >
              Export Leads CSV
            </Button>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {leads.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No Meta Lead Ad submissions captured yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Phone</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Form / Ad ID</th>
                    <th className="py-2">Captured</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {leads.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-3 font-medium text-foreground">{l.full_name || '—'}</td>
                      <td className="py-2 pr-3 font-mono">{l.phone || '—'}</td>
                      <td className="py-2 pr-3">{l.email || '—'}</td>
                      <td className="py-2 pr-3 font-mono text-muted-foreground">
                        {l.form_id || '—'} / {l.ad_id || '—'}
                      </td>
                      <td className="py-2 text-muted-foreground">{new Date(l.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'mcp' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" />
              Connect FlyOnGo Meta CRM to Claude, ChatGPT, Cursor &amp; Gemini CLI (MCP)
            </CardTitle>
            <CardDescription>
              Use your Workspace API Key (Settings → API keys) as the Bearer token to let external AI assistants search contacts, read Meta chats, send messages, create tasks, and inspect orders.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Remote MCP JSON Config
              </span>
              <Button size="sm" variant="outline" onClick={() => copy('mcp', mcpSnippet)}>
                <Copy className="mr-1.5 size-3.5" /> Copy MCP Config
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted p-4 font-mono text-xs">
              {mcpSnippet}
            </pre>
            <div className="grid gap-2 sm:grid-cols-3 text-xs">
              {[
                'search_contacts',
                'list_conversations',
                'send_whatsapp_message',
                'create_crm_task',
                'track_custom_event',
                'list_commerce_orders',
              ].map((tool) => (
                <div key={tool} className="rounded border border-border bg-muted/40 px-3 py-2 font-mono">
                  {tool}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'widget' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Omnichannel Growth Chat Widget</CardTitle>
            <CardDescription>
              Embed a floating chat launcher on your website for WhatsApp, Messenger, and Instagram DMs.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                placeholder="WhatsApp Number with country code (e.g. 919650388585)"
                value={widgetPhone}
                onChange={(e) => setWidgetPhone(e.target.value)}
              />
              <Input
                placeholder="Prefilled greeting message"
                value={widgetGreeting}
                onChange={(e) => setWidgetGreeting(e.target.value)}
              />
            </div>
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted p-4 font-mono text-xs">
              {omniWidgetSnippet}
            </pre>
            <Button size="sm" onClick={() => copy('widget', omniWidgetSnippet)}>
              <Copy className="mr-1.5 size-3.5" /> Copy Website Widget HTML
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
