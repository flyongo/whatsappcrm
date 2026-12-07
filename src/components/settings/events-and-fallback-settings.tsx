'use client'

import { useCallback, useEffect, useState } from 'react'
import { Activity, MessageSquareShare, Play, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { DEFAULT_FALLBACK_CHANNELS } from '@/lib/settings/workspace-settings'
import { useCan } from '@/hooks/use-can'
import type { CustomEventDefinition, WorkspaceFallbackChannels } from '@/types'

export function EventsAndFallbackSettings() {
  const canEditSettings = useCan('edit-settings')
  const [events, setEvents] = useState<CustomEventDefinition[]>([])
  const [logs, setLogs] = useState<Array<{ id: string; event_key: string; source: string; created_at: string }>>([])
  const [eventKey, setEventKey] = useState('')
  const [label, setLabel] = useState('')
  const [fallback, setFallback] = useState<WorkspaceFallbackChannels>(DEFAULT_FALLBACK_CHANNELS)

  const load = useCallback(async () => {
    const [evRes, omRes] = await Promise.all([fetch('/api/events'), fetch('/api/omnichannel')])
    const [evData, omData] = await Promise.all([evRes.json().catch(() => ({})), omRes.json().catch(() => ({}))])
    setEvents(evData.events ?? [])
    setLogs(evData.logs ?? [])
    if (omData.fallback_channels) setFallback(omData.fallback_channels)
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([fetch('/api/events'), fetch('/api/omnichannel')])
      .then(async ([evRes, omRes]) => {
        const [evData, omData] = await Promise.all([
          evRes.json().catch(() => ({})),
          omRes.json().catch(() => ({})),
        ])
        if (!active) return
        setEvents(evData.events ?? [])
        setLogs(evData.logs ?? [])
        if (omData.fallback_channels) setFallback(omData.fallback_channels)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  async function saveEvent() {
    if (!eventKey.trim()) {
      toast.error('Event key is required (e.g. cart_abandoned)')
      return
    }
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_key: eventKey, label: label || eventKey }),
    })
    if (!res.ok) {
      toast.error('Could not save custom event')
      return
    }
    toast.success('Custom event schema saved')
    setEventKey('')
    setLabel('')
    void load()
  }

  async function fireTestEvent(key: string) {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'track', event_key: key, payload: { test: true } }),
    })
    if (res.ok) {
      toast.success(`Fired event "${key}"`)
      void load()
    }
  }

  async function saveFallback() {
    const res = await fetch('/api/omnichannel', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fallback_channels: fallback }),
    })
    if (res.ok) toast.success('RCS & SMS Fallback channels saved')
    else toast.error('Failed to save fallback channels')
  }

  return (
    <div className="space-y-6">
      {/* Custom Events */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="size-4 text-primary" />
            Custom Events &amp; Conversion Triggers
          </CardTitle>
          <CardDescription>
            Track backend events via `POST /api/v1/events` (e.g. `order_placed`, `cart_abandoned`, `demo_booked`) to power Segments, Ongoing Campaigns, and Analytics.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Input
              className="max-w-xs font-mono text-xs"
              placeholder="event_key (e.g. cart_abandoned)"
              value={eventKey}
              onChange={(e) => setEventKey(e.target.value)}
            />
            <Input
              className="max-w-xs text-xs"
              placeholder="Friendly Label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <Button size="sm" onClick={saveEvent}>
              <Plus className="mr-1.5 size-4" /> Register Event
            </Button>
          </div>

          <div className="space-y-2">
            {events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between rounded border border-border p-2.5 text-xs">
                <div>
                  <span className="font-mono font-semibold text-foreground">{ev.event_key}</span>
                  <span className="ml-2 text-muted-foreground">{ev.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{ev.fired_count} fired</Badge>
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => fireTestEvent(ev.event_key)}>
                    <Play className="mr-1 size-3" /> Test Fire
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={async () => {
                      await fetch(`/api/events?id=${ev.id}`, { method: 'DELETE' })
                      void load()
                    }}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {logs.length > 0 && (
            <div className="rounded-md bg-muted/40 p-3 text-xs">
              <p className="mb-1.5 font-semibold">Recent Event Stream</p>
              {logs.slice(0, 6).map((l) => (
                <div key={l.id} className="flex justify-between py-0.5 text-muted-foreground">
                  <span className="font-mono text-foreground">{l.event_key}</span>
                  <span>
                    {l.source} · {new Date(l.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Multi-Channel Fallback: RCS + SMS */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquareShare className="size-4 text-primary" />
            Campaign Fallback Channels (RCS 1st Fallback · SMS 2nd Fallback)
          </CardTitle>
          <CardDescription>
            Automatically fall back to RCS or DLT-compliant SMS when WhatsApp campaign messages cannot be delivered.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">1st Fallback: RCS Business Messaging</p>
              <Switch
                checked={fallback.rcs_enabled}
                onCheckedChange={(v) => setFallback({ ...fallback, rcs_enabled: v })}
              />
            </div>
            <Input
              placeholder="RCS Dispatch Webhook URL (HTTPS)"
              value={fallback.rcs_webhook_url}
              onChange={(e) => setFallback({ ...fallback, rcs_webhook_url: e.target.value })}
            />
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">2nd Fallback: SMS (MSG91 / Twilio / Webhook)</p>
              <Switch
                checked={fallback.sms_enabled}
                onCheckedChange={(v) => setFallback({ ...fallback, sms_enabled: v })}
              />
            </div>
            <div className="grid gap-2 md:grid-cols-3">
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                value={fallback.sms_provider}
                onChange={(e) =>
                  setFallback({
                    ...fallback,
                    sms_provider: e.target.value as WorkspaceFallbackChannels['sms_provider'],
                  })
                }
              >
                <option value="msg91">MSG91 (India DLT)</option>
                <option value="twilio">Twilio SMS</option>
                <option value="custom_webhook">Custom SMS Webhook</option>
              </select>
              <Input
                placeholder="Sender ID (e.g. FLYONG)"
                value={fallback.sms_sender_id}
                onChange={(e) => setFallback({ ...fallback, sms_sender_id: e.target.value })}
              />
              <Input
                type="password"
                placeholder="Authkey / API Secret"
                value={fallback.sms_api_key}
                onChange={(e) => setFallback({ ...fallback, sms_api_key: e.target.value })}
              />
            </div>
            {fallback.sms_provider === 'custom_webhook' && (
              <Input
                placeholder="Custom SMS Webhook Endpoint (HTTPS)"
                value={fallback.sms_webhook_url}
                onChange={(e) => setFallback({ ...fallback, sms_webhook_url: e.target.value })}
              />
            )}
          </div>

          <Button size="sm" disabled={!canEditSettings} onClick={saveFallback}>
            Save Fallback Channels
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
