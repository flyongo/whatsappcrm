'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import {
  Bot,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  Globe,
  HelpCircle,
  KeyRound,
  Layers,
  Loader2,
  Megaphone,
  MessageCircle,
  PauseCircle,
  Plus,
  RefreshCw,
  SearchCheck,
  ShieldCheck,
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
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { MetaCapabilitiesHub } from '@/components/channels/meta-capabilities-hub'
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

interface DiscoveredPage {
  id: string
  name: string
  category?: string
  accessToken: string
  instagram?: DiscoveredIg | null
}

interface DiscoveredIg {
  id: string
  username: string
  name: string
  followersCount: number
  profilePictureUrl?: string
  pageId: string
  accessToken: string
}

interface DiscoveredAdAccount {
  id: string
  name: string
  currency: string
  status: string
}

interface TokenInspection {
  ownerName: string
  ownerId: string
  grantedPermissions: string[]
}

const RECOMMENDED_META_PERMS = [
  'instagram_basic',
  'instagram_manage_messages',
  'pages_show_list',
  'pages_messaging',
  'leads_retrieval',
  'ads_read',
]

export default function MetaChannelsPage() {
  const formIdPrefix = useId()
  const [tab, setTab] = useState<'channels' | 'meta_ads' | 'leads' | 'mcp' | 'widget'>('channels')
  const [connectMode, setConnectMode] = useState<'discover' | 'manual'>('discover')
  const [showGuide, setShowGuide] = useState(true)
  const [channelFilter, setChannelFilter] = useState<'all' | MetaChannel['channel']>('all')

  const [channels, setChannels] = useState<MetaChannel[]>([])
  const [leads, setLeads] = useState<MetaLeadSubmission[]>([])
  const [flows, setFlows] = useState<FlowOption[]>([])
  const [waConfigured, setWaConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingNew, setTestingNew] = useState(false)
  const [testingToken, setTestingToken] = useState(false)
  const [discovering, setDiscovering] = useState(false)
  const [batchSaving, setBatchSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const [showToken, setShowToken] = useState(false)
  const [masterToken, setMasterToken] = useState('')
  const [tokenInfo, setTokenInfo] = useState<TokenInspection | null>(null)
  const [discoveredPages, setDiscoveredPages] = useState<DiscoveredPage[]>([])
  const [discoveredIg, setDiscoveredIg] = useState<DiscoveredIg[]>([])
  const [discoveredAds, setDiscoveredAds] = useState<DiscoveredAdAccount[]>([])
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({})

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
  const [widgetPhone, setWidgetPhone] = useState('919650388585')
  const [widgetGreeting, setWidgetGreeting] = useState('Hi FlyOnGo!')

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://whatsappcrm-orpin.vercel.app'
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

  async function handleTestToken(tokenToCheck: string) {
    if (!tokenToCheck.trim()) {
      toast.error('Paste a Meta Access Token first')
      return
    }
    setTestingToken(true)
    try {
      const res = await fetch('/api/meta/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_token', access_token: tokenToCheck.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        setTokenInfo(null)
        toast.error(data.error || 'Meta token test failed')
        return
      }
      setTokenInfo({
        ownerName: data.ownerName,
        ownerId: data.ownerId,
        grantedPermissions: data.grantedPermissions ?? [],
      })
      toast.success(`Token verified for ${data.ownerName} (${(data.grantedPermissions ?? []).length} permissions)`)
    } finally {
      setTestingToken(false)
    }
  }

  async function handleDiscoverAssets() {
    if (!masterToken.trim()) {
      toast.error('Paste your Meta User or System User Access Token first')
      return
    }
    setDiscovering(true)
    try {
      const res = await fetch('/api/meta/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'discover', access_token: masterToken.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        toast.error(data.error || 'Could not discover Meta Pages/IG/Ad Accounts')
        return
      }
      const pages: DiscoveredPage[] = data.pages ?? []
      const igs: DiscoveredIg[] = data.instagramProfiles ?? []
      const ads: DiscoveredAdAccount[] = data.adAccounts ?? []
      setDiscoveredPages(pages)
      setDiscoveredIg(igs)
      setDiscoveredAds(ads)

      const defaults: Record<string, boolean> = {}
      for (const ig of igs) defaults[`ig:${ig.id}`] = true
      for (const p of pages) defaults[`fb:${p.id}`] = true
      for (const a of ads) defaults[`ad:${a.id}`] = true
      setSelectedKeys(defaults)

      toast.success(`Found ${igs.length} Instagram, ${pages.length} Facebook Pages, ${ads.length} Ad Accounts`)
    } finally {
      setDiscovering(false)
    }
  }

  async function handleBatchConnect() {
    const items: Array<Record<string, unknown>> = []
    for (const ig of discoveredIg) {
      if (selectedKeys[`ig:${ig.id}`]) {
        items.push({
          channel: 'instagram',
          display_name: `@${ig.username}`,
          external_account_id: ig.id,
          page_id: ig.pageId,
          access_token: ig.accessToken || masterToken.trim(),
          default_flow_id: defaultFlowId || null,
        })
      }
    }
    for (const p of discoveredPages) {
      if (selectedKeys[`fb:${p.id}`]) {
        items.push({
          channel: 'messenger',
          display_name: p.name,
          external_account_id: p.id,
          page_id: p.id,
          access_token: p.accessToken || masterToken.trim(),
          default_flow_id: defaultFlowId || null,
        })
      }
    }
    for (const a of discoveredAds) {
      if (selectedKeys[`ad:${a.id}`]) {
        items.push({
          channel: 'meta_ads',
          display_name: `${a.name} (${a.currency})`,
          external_account_id: a.id,
          page_id: a.id,
          access_token: masterToken.trim(),
        })
      }
    }

    if (items.length === 0) {
      toast.error('Select at least one Instagram, Facebook Page, or Ad Account')
      return
    }

    setBatchSaving(true)
    try {
      const res = await fetch('/api/meta/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_connect',
          items,
          verify_token: verifyToken,
          auto_welcome_text: welcomeText,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        toast.error(data.errors?.[0] || data.error || 'Batch connect failed')
        return
      }
      toast.success(`Connected ${data.savedCount} Meta channels cleanly!`)
      void loadAll()
    } finally {
      setBatchSaving(false)
    }
  }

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
        toast.error('Display name and Page/IG/Ad Account ID are required')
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
      toast.success(`Connected ${channelType.replace(/_/g, ' ')}!`)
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
  const selectedTotal = Object.values(selectedKeys).filter(Boolean).length

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'flyongo-meta-crm': {
          url: `${origin}/api/mcp`,
          headers: { Authorization: 'Bearer YOUR_WORKSPACE_API_KEY' },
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
    <div className="animate-in fade-in-50 slide-in-from-bottom-2 space-y-6 duration-200">
      {/* Header */}
      <MetaCapabilitiesHub />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/80 p-5 shadow-xs backdrop-blur-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Meta 360° Channels &amp; Ads Hub
            </h2>
            <Badge className="bg-primary/15 text-primary hover:bg-primary/20">
              WhatsApp · Instagram · Facebook · Ads
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Connect multiple Instagram profiles, Facebook Pages, and Meta Ad Accounts in 1 click, test tokens live, and route every DM or ad lead into your inbox.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setShowGuide((v) => !v)}
          className="gap-1.5"
        >
          <HelpCircle className="size-4 text-primary" />
          {showGuide ? 'Hide Step Guide' : 'Show Setup Steps'}
          {showGuide ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </Button>
      </div>

      {/* 4 Meta Pillar Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-emerald-500/25 bg-emerald-500/5 transition-all duration-150 hover:border-emerald-500/45">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">WhatsApp Cloud API</p>
              <p className="mt-0.5 text-lg font-bold text-foreground">
                {waConfigured ? 'Connected' : 'Setup Pending'}
              </p>
            </div>
            <MessageCircle className="size-6 text-emerald-500" />
          </CardContent>
        </Card>
        <Card className="border-pink-500/25 bg-pink-500/5 transition-all duration-150 hover:border-pink-500/45">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Multi-Instagram DMs</p>
              <p className="mt-0.5 text-lg font-bold text-foreground">{igCount} Profiles</p>
            </div>
            <Camera className="size-6 text-pink-500" />
          </CardContent>
        </Card>
        <Card className="border-sky-500/25 bg-sky-500/5 transition-all duration-150 hover:border-sky-500/45">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Multi-Facebook Pages</p>
              <p className="mt-0.5 text-lg font-bold text-foreground">{fbCount} Pages</p>
            </div>
            <Users className="size-6 text-sky-500" />
          </CardContent>
        </Card>
        <Card className="border-violet-500/25 bg-violet-500/5 transition-all duration-150 hover:border-violet-500/45">
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Meta Ads &amp; Lead Forms</p>
              <p className="mt-0.5 text-lg font-bold text-foreground">{adCount} Accounts</p>
            </div>
            <Megaphone className="size-6 text-violet-500" />
          </CardContent>
        </Card>
      </div>

      {/* Collapsible 3-Step Pointer Guide */}
      {showGuide && (
        <Card className="border-primary/25 bg-primary/5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="size-4 text-primary" />
              3-Step Quick Guide: How to Connect Multi-Instagram, Facebook Pages &amp; Meta Ads
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-card/85 p-3.5 text-xs">
              <Badge variant="outline" className="mb-2 border-primary/40 text-primary">
                Step 1 · Generate Meta Token
              </Badge>
              <p className="font-semibold text-foreground">Meta Business Suite / Graph Explorer</p>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                Create a System User Token in Meta Business Settings (or Graph API Explorer) with{' '}
                <code>instagram_manage_messages</code>, <code>pages_messaging</code>,{' '}
                <code>leads_retrieval</code>, and <code>ads_read</code>.
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-card/85 p-3.5 text-xs">
              <Badge variant="outline" className="mb-2 border-primary/40 text-primary">
                Step 2 · Test Key &amp; Auto-Discover
              </Badge>
              <p className="font-semibold text-foreground">Verify &amp; Check Multiple Accounts</p>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                Paste your token below and click <strong>Test Key</strong> to inspect permissions, then click{' '}
                <strong>Auto-Discover</strong> to pull all Instagram profiles, Facebook Pages, and Ad Accounts at once.
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-card/85 p-3.5 text-xs">
              <Badge variant="outline" className="mb-2 border-primary/40 text-primary">
                Step 3 · Point Meta Webhook
              </Badge>
              <p className="font-semibold text-foreground">Subscribe Real-Time DMs &amp; Leads</p>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                Set Callback URL to <code>/api/meta/webhook</code> with verify token{' '}
                <code>{verifyToken}</code> in Meta App Webhooks, then click <strong>Subscribe</strong> on any connected page.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Segmented Touch Navigation */}
      <div className="no-scrollbar flex w-full gap-1.5 overflow-x-auto rounded-2xl bg-muted/85 p-1.5 ring-1 ring-border/60 backdrop-blur-md">
        {(
          [
            { id: 'channels', label: '1. Connect IG / FB / Ads', icon: Layers },
            { id: 'meta_ads', label: '2. Meta Ads Sync', icon: Megaphone },
            { id: 'leads', label: `3. Lead Ads (${leads.length})`, icon: Users },
            { id: 'mcp', label: '4. AI MCP Server', icon: Bot },
            { id: 'widget', label: '5. Chat Widget', icon: Globe },
          ] as const
        ).map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id)
                if (item.id === 'meta_ads' && campaigns.length === 0) {
                  void loadMetaCampaigns()
                }
              }}
              className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 active:scale-[0.98] sm:text-sm ${
                tab === item.id
                  ? 'bg-card text-primary shadow-sm ring-1 ring-border/70'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="size-4" />
              {item.label}
            </button>
          )
        })}
      </div>

      {tab === 'channels' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Connection Workspace (7 cols) */}
          <Card className="lg:col-span-7">
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Connect Multi-Instagram, Facebook &amp; Meta Ads</CardTitle>
                  <CardDescription>
                    Use 1-Click Auto-Discovery for multiple accounts or add individual IDs manually.
                  </CardDescription>
                </div>
                <div className="flex rounded-lg bg-muted p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setConnectMode('discover')}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      connectMode === 'discover' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                    }`}
                  >
                    1-Click Auto-Discover
                  </button>
                  <button
                    type="button"
                    onClick={() => setConnectMode('manual')}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      connectMode === 'manual' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                    }`}
                  >
                    Manual Entry
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/50 px-3 py-2 text-xs">
                <span className="shrink-0 font-semibold text-muted-foreground">Webhook URL:</span>
                <code className="flex-1 truncate font-mono text-foreground">{webhookUrl}</code>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => copy('wh', webhookUrl)}>
                  {copied === 'wh' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {connectMode === 'discover' ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor={`${formIdPrefix}-master-token`} className="text-xs font-semibold">
                      Meta User / System User Access Token
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      <div className="relative min-w-52 flex-1">
                        <Input
                          id={`${formIdPrefix}-master-token`}
                          type={showToken ? 'text' : 'password'}
                          value={masterToken}
                          onChange={(e) => setMasterToken(e.target.value)}
                          placeholder="EAAG... (paste Meta Graph token)"
                          className="pr-9"
                          autoComplete="off"
                        />
                        <button
                          type="button"
                          onClick={() => setShowToken((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          tabIndex={-1}
                        >
                          {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void handleTestToken(masterToken)}
                        disabled={testingToken || discovering}
                      >
                        {testingToken ? (
                          <Loader2 className="mr-1.5 size-4 animate-spin" />
                        ) : (
                          <KeyRound className="mr-1.5 size-4" />
                        )}
                        Test Key
                      </Button>
                      <Button
                        type="button"
                        onClick={() => void handleDiscoverAssets()}
                        disabled={discovering || testingToken}
                      >
                        {discovering ? (
                          <Loader2 className="mr-1.5 size-4 animate-spin" />
                        ) : (
                          <SearchCheck className="mr-1.5 size-4" />
                        )}
                        Auto-Discover All
                      </Button>
                    </div>
                  </div>

                  {tokenInfo && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Verified Owner: {tokenInfo.ownerName} (ID: {tokenInfo.ownerId})
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {tokenInfo.grantedPermissions.length} Permissions
                        </Badge>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {RECOMMENDED_META_PERMS.map((perm) => {
                          const hasPerm = tokenInfo.grantedPermissions.includes(perm)
                          return (
                            <span
                              key={perm}
                              className={`rounded-md px-2 py-0.5 font-mono text-[10px] ${
                                hasPerm
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {hasPerm ? '✓' : '!'} {perm}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {(discoveredIg.length > 0 || discoveredPages.length > 0 || discoveredAds.length > 0) && (
                    <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          Select Accounts to Connect ({selectedTotal} selected)
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          disabled={batchSaving || selectedTotal === 0}
                          onClick={() => void handleBatchConnect()}
                        >
                          {batchSaving ? (
                            <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                          ) : (
                            <Plus className="mr-1.5 size-3.5" />
                          )}
                          Connect Selected ({selectedTotal})
                        </Button>
                      </div>

                      {discoveredIg.length > 0 && (
                        <div className="space-y-1.5">
                          <Label className="text-[11px] uppercase tracking-wider text-pink-500">
                            Instagram Business Profiles ({discoveredIg.length})
                          </Label>
                          {discoveredIg.map((ig) => (
                            <label
                              key={ig.id}
                              className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 bg-card px-3 py-2 text-xs hover:border-pink-500/40"
                            >
                              <div className="flex items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedKeys[`ig:${ig.id}`])}
                                  onChange={(e) =>
                                    setSelectedKeys((prev) => ({ ...prev, [`ig:${ig.id}`]: e.target.checked }))
                                  }
                                />
                                <Camera className="size-3.5 text-pink-500" />
                                <span className="font-semibold">@{ig.username}</span>
                                <span className="font-mono text-[11px] text-muted-foreground">{ig.id}</span>
                              </div>
                              <Badge variant="outline" className="text-[10px]">
                                {ig.followersCount.toLocaleString()} followers
                              </Badge>
                            </label>
                          ))}
                        </div>
                      )}

                      {discoveredPages.length > 0 && (
                        <div className="space-y-1.5">
                          <Label className="text-[11px] uppercase tracking-wider text-sky-500">
                            Facebook Messenger Pages ({discoveredPages.length})
                          </Label>
                          {discoveredPages.map((p) => (
                            <label
                              key={p.id}
                              className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 bg-card px-3 py-2 text-xs hover:border-sky-500/40"
                            >
                              <div className="flex items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedKeys[`fb:${p.id}`])}
                                  onChange={(e) =>
                                    setSelectedKeys((prev) => ({ ...prev, [`fb:${p.id}`]: e.target.checked }))
                                  }
                                />
                                <MessageCircle className="size-3.5 text-sky-500" />
                                <span className="font-semibold">{p.name}</span>
                                <span className="font-mono text-[11px] text-muted-foreground">{p.id}</span>
                              </div>
                              {p.category && (
                                <Badge variant="outline" className="text-[10px]">
                                  {p.category}
                                </Badge>
                              )}
                            </label>
                          ))}
                        </div>
                      )}

                      {discoveredAds.length > 0 && (
                        <div className="space-y-1.5">
                          <Label className="text-[11px] uppercase tracking-wider text-violet-500">
                            Meta Ad Accounts ({discoveredAds.length})
                          </Label>
                          {discoveredAds.map((a) => (
                            <label
                              key={a.id}
                              className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 bg-card px-3 py-2 text-xs hover:border-violet-500/40"
                            >
                              <div className="flex items-center gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedKeys[`ad:${a.id}`])}
                                  onChange={(e) =>
                                    setSelectedKeys((prev) => ({ ...prev, [`ad:${a.id}`]: e.target.checked }))
                                  }
                                />
                                <Megaphone className="size-3.5 text-violet-500" />
                                <span className="font-semibold">{a.name}</span>
                                <span className="font-mono text-[11px] text-muted-foreground">{a.id}</span>
                              </div>
                              <Badge variant="outline" className="text-[10px]">
                                {a.currency} · {a.status}
                              </Badge>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor={`${formIdPrefix}-channel`} className="text-xs">
                        Channel Type
                      </Label>
                      <select
                        id={`${formIdPrefix}-channel`}
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={channelType}
                        onChange={(e) => setChannelType(e.target.value as MetaChannel['channel'])}
                      >
                        <option value="instagram">Instagram Business Profile (Multi-IG)</option>
                        <option value="messenger">Facebook Messenger Page (Multi-FB)</option>
                        <option value="meta_ads">Meta Ads Manager (Ad Account &amp; CTWA)</option>
                        <option value="meta_lead_ads">Meta Lead Ads (Instant Forms)</option>
                        <option value="webchat">Website Live Chat</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${formIdPrefix}-name`} className="text-xs">
                        Display Name / Handle
                      </Label>
                      <Input
                        id={`${formIdPrefix}-name`}
                        placeholder={
                          channelType === 'instagram'
                            ? '@flyongoholidays'
                            : channelType === 'meta_ads'
                              ? 'FlyOnGo India Ads'
                              : 'FlyOnGo Holidays Page'
                        }
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor={`${formIdPrefix}-ext-id`} className="text-xs">
                        {channelType === 'meta_ads'
                          ? 'Meta Ad Account ID'
                          : channelType === 'instagram'
                            ? 'Instagram Business ID'
                            : 'Facebook Page ID'}
                      </Label>
                      <Input
                        id={`${formIdPrefix}-ext-id`}
                        placeholder={channelType === 'meta_ads' ? 'act_1234567890' : '1784140...'}
                        value={externalId}
                        onChange={(e) => setExternalId(e.target.value)}
                      />
                    </div>
                    {channelType === 'meta_ads' ? (
                      <div className="space-y-1">
                        <Label htmlFor={`${formIdPrefix}-pixel`} className="text-xs">
                          Pixel / Dataset ID (Optional)
                        </Label>
                        <Input
                          id={`${formIdPrefix}-pixel`}
                          placeholder="Pixel ID for CAPI"
                          value={pixelId}
                          onChange={(e) => setPixelId(e.target.value)}
                        />
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <Label htmlFor={`${formIdPrefix}-verify`} className="text-xs">
                          Webhook Verify Token
                        </Label>
                        <Input
                          id={`${formIdPrefix}-verify`}
                          value={verifyToken}
                          onChange={(e) => setVerifyToken(e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`${formIdPrefix}-token`} className="text-xs">
                      Meta Access Token
                    </Label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Input
                          id={`${formIdPrefix}-token`}
                          type={showToken ? 'text' : 'password'}
                          placeholder="EAAG... (Page / IG / System User Token)"
                          value={accessToken}
                          onChange={(e) => setAccessToken(e.target.value)}
                          className="pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowToken((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          tabIndex={-1}
                        >
                          {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void handleTestToken(accessToken)}
                        disabled={testingToken}
                      >
                        <KeyRound className="mr-1.5 size-4" /> Test Key
                      </Button>
                    </div>
                  </div>

                  {channelType !== 'meta_ads' && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor={`${formIdPrefix}-welcome`} className="text-xs">
                          Auto-Welcome Reply
                        </Label>
                        <Input
                          id={`${formIdPrefix}-welcome`}
                          value={welcomeText}
                          onChange={(e) => setWelcomeText(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`${formIdPrefix}-flow`} className="text-xs">
                          Default Flow (Optional)
                        </Label>
                        <select
                          id={`${formIdPrefix}-flow`}
                          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={defaultFlowId}
                          onChange={(e) => setDefaultFlowId(e.target.value)}
                        >
                          <option value="">None</option>
                          {flows.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({f.status})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-primary/20 bg-primary/5 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                    <strong className="text-foreground">Where to find ID &amp; Token:</strong>{' '}
                    {channelType === 'instagram' && (
                      <>
                        Use <strong>1-Click Auto-Discover</strong> above, or in <strong>Meta Business Settings → Accounts → Instagram Accounts</strong> copy the numeric IG ID and attach a System User Token with <code>instagram_basic</code> &amp; <code>instagram_manage_messages</code>.
                      </>
                    )}
                    {channelType === 'messenger' && (
                      <>
                        Open your <strong>Facebook Page → About → Page Transparency</strong> (or Business Settings → Pages) to copy the Page ID, and generate a Page/System User Token with <code>pages_messaging</code> &amp; <code>pages_show_list</code>.
                      </>
                    )}
                    {channelType === 'meta_ads' && (
                      <>
                        Open <strong>Meta Ads Manager</strong> (URL shows <code>act=123456...</code>) to copy your Ad Account ID (<code>act_...</code>), and use a System User Token with <code>ads_read</code> (plus optional Pixel ID from Events Manager).
                      </>
                    )}
                    {channelType === 'meta_lead_ads' && (
                      <>
                        Enter the <strong>Facebook Page ID</strong> running your Instant Forms and a token with <code>leads_retrieval</code> &amp; <code>pages_manage_ads</code>, then click <strong>Subscribe</strong> after connecting.
                      </>
                    )}
                    {channelType === 'webchat' && (
                      <>
                        Enter any unique Website Widget ID (e.g. <code>flyongo-web-in</code>) and your preferred brand display name.
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button type="button" variant="outline" onClick={testNewChannel} disabled={testingNew || saving}>
                      {testingNew ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" />
                      ) : (
                        <FlaskConical className="mr-1.5 size-4" />
                      )}
                      Test Endpoint
                    </Button>
                    <Button onClick={saveChannel} disabled={saving || testingNew}>
                      <Plus className="mr-1.5 size-4" /> {saving ? 'Connecting…' : 'Connect Meta Channel'}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Right: Connected Accounts (5 cols) */}
          <Card className="lg:col-span-5">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Connected Accounts ({filteredChannels.length})</CardTitle>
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
            <CardContent className="space-y-2.5">
              {loading ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="h-16 animate-pulse rounded-lg bg-muted/60" />
                  ))}
                </div>
              ) : filteredChannels.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                  No Meta accounts connected in this filter yet.
                </p>
              ) : (
                filteredChannels.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/70 p-3 text-xs transition-all duration-150 hover:border-primary/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {ch.channel === 'instagram' ? (
                          <Camera className="size-4 shrink-0 text-pink-500" />
                        ) : ch.channel === 'meta_ads' ? (
                          <Megaphone className="size-4 shrink-0 text-violet-500" />
                        ) : (
                          <MessageCircle className="size-4 shrink-0 text-sky-400" />
                        )}
                        <span className="truncate font-semibold text-foreground">{ch.display_name}</span>
                        <Badge variant="secondary" className="text-[10px] uppercase">
                          {ch.channel.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                      {ch.is_active ? (
                        <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                      ) : (
                        <PauseCircle className="size-4 shrink-0 text-muted-foreground" />
                      )}
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      ID: {ch.external_account_id}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2">
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          disabled={busyId === ch.id}
                          onClick={() => void runChannelAction(ch, 'test')}
                        >
                          <FlaskConical className="mr-1 size-3" /> Test Key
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
                      </div>
                      <div className="flex items-center gap-2">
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
                Live campaign performance (30-day impressions, clicks, spend) pulled from your connected Meta Ad Account.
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
                Connect a <strong>Meta Ads Manager</strong> account in Tab 1, then click <strong>Sync Live Campaigns</strong>.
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
                    <th className="py-2 pr-3">Captured</th>
                    <th className="py-2 text-right">CRM</th>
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
                      <td className="py-2 pr-3 text-muted-foreground">{new Date(l.created_at).toLocaleString()}</td>
                      <td className="py-2 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          disabled={!l.phone}
                          onClick={async () => {
                            try {
                              const res = await fetch('/api/contacts', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  name: l.full_name || l.phone,
                                  phone: l.phone,
                                  email: l.email || undefined,
                                }),
                              });
                              const j = await res.json().catch(() => ({}));
                              if (!res.ok) throw new Error(j.error || 'Failed to save contact');
                              toast.success('Lead added to Contacts');
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : 'Failed to save contact');
                            }
                          }}
                        >
                          Add to Contacts
                        </Button>
                      </td>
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
            <div className="grid gap-2 text-xs sm:grid-cols-3">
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
