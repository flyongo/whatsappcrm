'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Bot,
  Camera,
  Check,
  Copy,
  Globe,
  Layers,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { downloadCsv } from '@/lib/export/csv'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { MetaChannel, MetaLeadSubmission } from '@/types'

export default function MetaChannelsPage() {
  const [tab, setTab] = useState<'channels' | 'leads' | 'mcp' | 'widget'>('channels')
  const [channels, setChannels] = useState<MetaChannel[]>([])
  const [leads, setLeads] = useState<MetaLeadSubmission[]>([])
  const [waConfigured, setWaConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [widgetPhone, setWidgetPhone] = useState('919650388585')
  const [widgetGreeting, setWidgetGreeting] = useState('Hi FlyOnGo!')

  const [channelType, setChannelType] = useState<MetaChannel['channel']>('messenger')
  const [displayName, setDisplayName] = useState('')
  const [externalId, setExternalId] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [verifyToken, setVerifyToken] = useState('flyongo_meta_verify')
  const [welcomeText, setWelcomeText] = useState(
    'Hi! Thanks for reaching out to FlyOnGo. How can we help you today?',
  )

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
      setWaConfigured(Boolean(data.whatsapp?.phone_number_id))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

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
          auto_welcome_text: welcomeText,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not save Meta channel')
        return
      }
      toast.success(`Connected ${channelType.replace('_', ' ')} channel!`)
      setDisplayName('')
      setExternalId('')
      setAccessToken('')
      void loadAll()
    } finally {
      setSaving(false)
    }
  }

  async function copy(key: string, val: string) {
    await navigator.clipboard.writeText(val)
    setCopied(key)
    toast.success('Copied to clipboard')
    setTimeout(() => setCopied(null), 1500)
  }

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
            FlyOnGo Meta Channels, Lead Ads &amp; MCP Hub
          </h2>
          <p className="text-sm text-muted-foreground">
            Connect Facebook Messenger, Instagram DMs, Meta Instant Lead Forms, WhatsApp, and remote AI MCP tools in one workspace.
          </p>
        </div>
        <Badge variant={waConfigured ? 'secondary' : 'outline'}>
          WhatsApp Cloud: {waConfigured ? 'Connected' : 'Pending'}
        </Badge>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {(
          [
            { id: 'channels', label: 'Meta Channels', icon: Layers },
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
              onClick={() => setTab(item.id)}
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
              <CardTitle className="text-base">Connect a Meta Channel</CardTitle>
              <CardDescription>
                Point your Meta App webhook for <strong>Page</strong> (Messenger + Leadgen) and <strong>Instagram</strong> to:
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
                <option value="messenger">Facebook Messenger Page</option>
                <option value="instagram">Instagram Business Account</option>
                <option value="meta_lead_ads">Meta Lead Ads (Instant Forms)</option>
                <option value="webchat">Website Live Chat</option>
              </select>

              <Input
                placeholder="Page / Brand Display Name (e.g. FlyOnGo Holidays)"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
              <Input
                placeholder="Meta Page ID / IG Business ID"
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
              />
              <Input
                type="password"
                placeholder="Meta Page / Instagram Access Token"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
              />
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
              <Button onClick={saveChannel} disabled={saving}>
                <Plus className="mr-1.5 size-4" /> {saving ? 'Connecting…' : 'Connect Meta Channel'}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Connected Omnichannel Endpoints</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {loading ? (
                <p className="text-xs text-muted-foreground">Loading channels…</p>
              ) : channels.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  No Messenger, Instagram, or Lead Ads channels connected yet.
                </p>
              ) : (
                channels.map((ch) => (
                  <div key={ch.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        {ch.channel === 'instagram' ? (
                          <Camera className="size-3.5 text-pink-500" />
                        ) : (
                          <MessageCircle className="size-3.5 text-sky-400" />
                        )}
                        <span className="font-semibold text-foreground">{ch.display_name}</span>
                        <Badge variant="secondary" className="text-[10px] uppercase">
                          {ch.channel.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                      <p className="font-mono text-muted-foreground">ID: {ch.external_account_id}</p>
                    </div>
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
                ))
              )}
            </CardContent>
          </Card>
        </div>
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
