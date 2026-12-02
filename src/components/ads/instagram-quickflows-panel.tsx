'use client'

import { useEffect, useState } from 'react'
import { Camera, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { DEFAULT_INSTAGRAM_QUICKFLOWS } from '@/lib/settings/workspace-settings'
import type { InstagramQuickflowsConfig } from '@/types'

export function InstagramQuickflowsPanel() {
  const [cfg, setCfg] = useState<InstagramQuickflowsConfig>(DEFAULT_INSTAGRAM_QUICKFLOWS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/omnichannel')
      .then((r) => r.json())
      .then((d) => {
        if (d.instagram_quickflows) setCfg(d.instagram_quickflows)
      })
      .finally(() => setLoading(false))
  }, [])

  async function save() {
    setSaving(true)
    try {
      const res = await fetch('/api/omnichannel', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instagram_quickflows: cfg }),
      })
      if (!res.ok) {
        toast.error('Failed to save Instagram Quickflows')
        return
      }
      toast.success('Instagram DM & Comment Quickflows saved!')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading Instagram Quickflows…
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Camera className="size-4 text-pink-500" />
              Instagram Quickflows (Comment-to-DM &amp; Story Replies)
            </CardTitle>
            <CardDescription>
              Turn Instagram Reels comments, Story reactions, and “Price Please” inquiries into instant WhatsApp/DM conversions.
            </CardDescription>
          </div>
          <Switch checked={cfg.enabled} onCheckedChange={(v) => setCfg({ ...cfg, enabled: v })} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <Label className="text-xs">Instagram Handle / Page Name</Label>
            <Input value={cfg.page_name} onChange={(e) => setCfg({ ...cfg, page_name: e.target.value })} placeholder="@flyongo.travel" />
          </div>
          <div>
            <Label className="text-xs">Instagram Business Account ID</Label>
            <Input value={cfg.ig_business_id} onChange={(e) => setCfg({ ...cfg, ig_business_id: e.target.value })} placeholder="178414..." />
          </div>
        </div>

        {(
          [
            {
              key: 'price_please',
              title: '1. Price Please (PP) Auto-DM',
              desc: 'Sends pricing & itinerary DM whenever users comment "PP", "price", or "cost".',
              enabledField: 'price_please_enabled',
              kwField: 'price_please_keywords',
              replyField: 'price_please_reply',
            },
            {
              key: 'giveaway',
              title: '2. Giveaway Comment Funnel',
              desc: 'Auto-enters followers into contests and asks for their WhatsApp number.',
              enabledField: 'giveaway_enabled',
              kwField: 'giveaway_keywords',
              replyField: 'giveaway_reply',
            },
            {
              key: 'leadgen',
              title: '3. LeadGen Auto-DM Flow',
              desc: 'Captures budget, destination, and date directly from post comments.',
              enabledField: 'leadgen_enabled',
              kwField: 'leadgen_keywords',
              replyField: 'leadgen_reply',
            },
          ] as const
        ).map((item) => (
          <div key={item.key} className="space-y-2 rounded-lg border border-border p-3.5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">{item.title}</p>
                <p className="text-xs text-muted-foreground">{item.desc}</p>
              </div>
              <Switch
                checked={cfg[item.enabledField]}
                onCheckedChange={(v) => setCfg({ ...cfg, [item.enabledField]: v })}
              />
            </div>
            <Input
              placeholder="Keywords (comma separated)"
              value={cfg[item.kwField].join(', ')}
              onChange={(e) =>
                setCfg({
                  ...cfg,
                  [item.kwField]: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                })
              }
            />
            <Textarea
              rows={2}
              value={cfg[item.replyField]}
              onChange={(e) => setCfg({ ...cfg, [item.replyField]: e.target.value })}
            />
          </div>
        ))}

        <div className="space-y-2 rounded-lg border border-border p-3.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">4. Instagram Story Mention &amp; Reply Auto-Responder</p>
              <p className="text-xs text-muted-foreground">Instant reply when someone reacts or mentions you in a story.</p>
            </div>
            <Switch
              checked={cfg.story_reply_enabled}
              onCheckedChange={(v) => setCfg({ ...cfg, story_reply_enabled: v })}
            />
          </div>
          <Textarea
            rows={2}
            value={cfg.story_reply_text}
            onChange={(e) => setCfg({ ...cfg, story_reply_text: e.target.value })}
          />
        </div>

        <Button onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save Instagram Quickflows'}
        </Button>
      </CardContent>
    </Card>
  )
}
