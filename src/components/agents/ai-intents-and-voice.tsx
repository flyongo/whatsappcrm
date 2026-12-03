'use client'

import { useCallback, useEffect, useState } from 'react'
import { BrainCircuit, Copy, Loader2, PhoneIncoming, Plus, ShieldAlert, Sparkles, Trash2, Wand2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { AiIntentRule, VoiceAiLog } from '@/types'

const INTENT_PRESETS = [
  {
    name: 'Track Booking / PNR',
    phrases: 'where is my ticket, pnr status, flight timing, booking confirmation, check my ticket',
    reply: 'Sure! Please share your PNR or booking reference number and registered phone/email so I can check your live ticket status right away.',
  },
  {
    name: 'Flight & Tour Pricing',
    phrases: 'flight price, package cost, kitne ka padega, quote please, best fare, holiday deal',
    reply: 'I can get you our lowest consolidator fare & package quote! Please share your origin city, destination, travel dates, and number of travelers.',
  },
  {
    name: 'Visa & Baggage Rules',
    phrases: 'visa required, baggage limit, luggage allowance, passport validity, visa on arrival',
    reply: 'Happy to help with visa and baggage details! Which destination and airline are you planning to fly with?',
  },
  {
    name: 'Speak to Human Agent',
    phrases: 'talk to human, call me, agent please, customer care, executive se baat karni hai',
    reply: 'Connecting you to a senior travel specialist right now. A team member will message or call you shortly!',
  },
] as const

export function AiIntentsPanel() {
  const [rules, setRules] = useState<AiIntentRule[]>([])
  const [name, setName] = useState('')
  const [phrases, setPhrases] = useState('')
  const [replyText, setReplyText] = useState('')
  const [threshold, setThreshold] = useState('0.65')
  const [generating, setGenerating] = useState(false)

  const [testPhrase, setTestPhrase] = useState('')
  const [testResult, setTestResult] = useState<{
    matched: boolean
    text: string
    score?: number
  } | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/ai/intents')
    const data = await res.json().catch(() => ({}))
    setRules(data.rules ?? [])
  }, [])

  useEffect(() => {
    let active = true
    fetch('/api/ai/intents')
      .then((r) => r.json())
      .then((data) => {
        if (active) setRules(data.rules ?? [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  async function addRule() {
    if (!name.trim() || !phrases.trim()) {
      toast.error('Intent name and sample phrases are required')
      return
    }
    const res = await fetch('/api/ai/intents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        sample_phrases: phrases,
        action_type: 'custom_reply',
        reply_text: replyText,
        confidence_threshold: Number(threshold) || 0.65,
      }),
    })
    if (!res.ok) {
      toast.error('Failed to save intent rule')
      return
    }
    toast.success('Semantic AI Intent Rule saved')
    setName('')
    setPhrases('')
    setReplyText('')
    void load()
  }

  async function generateWithAi() {
    if (!name.trim()) {
      toast.error('Enter an Intent Name first (e.g. Refund Request)')
      return
    }
    setGenerating(true)
    try {
      const res = await fetch('/api/ai/intents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate_intent', topic: name }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to generate intent')
        return
      }
      if (data.name) setName(data.name)
      if (data.sample_phrases) setPhrases(data.sample_phrases)
      if (data.reply_text) setReplyText(data.reply_text)
      toast.success(data.used_ai ? 'AI generated phrases & reply!' : 'Starter phrases & reply filled')
    } finally {
      setGenerating(false)
    }
  }

  async function runTest(overrideMsg?: string) {
    const msg = (overrideMsg ?? testPhrase).trim()
    if (!msg) return
    if (overrideMsg) setTestPhrase(overrideMsg)
    const res = await fetch('/api/ai/intents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'test_match', message: msg }),
    })
    const data = await res.json().catch(() => ({}))
    if (data.matched?.rule) {
      const pct = Math.round(data.matched.score * 100)
      setTestResult({
        matched: true,
        score: pct,
        text: `Matched "${data.matched.rule.name}" (${pct}% confidence)`,
      })
    } else {
      setTestResult({
        matched: false,
        text: 'No intent matched above threshold — falls back to open-ended AI Sales/Support Agent.',
      })
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BrainCircuit className="size-4 text-primary" />
            AI Semantic Intent Matching
          </CardTitle>
          <CardDescription>
            Automatically route free-text customer inquiries to instant replies or workflows even when exact keywords do not match. Pick a preset or describe an intent and let AI build it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">1-Click Quick Presets</Label>
            <div className="flex flex-wrap gap-1.5">
              {INTENT_PRESETS.map((preset) => (
                <Button
                  key={preset.name}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => {
                    setName(preset.name)
                    setPhrases(preset.phrases)
                    setReplyText(preset.reply)
                  }}
                >
                  <Zap className="mr-1 size-3 text-primary" />
                  {preset.name}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Intent Name</Label>
              <Input
                placeholder="e.g. Track Booking Status"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Confidence Threshold (0.30 – 0.95)</Label>
              <Input
                placeholder="0.65"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label className="text-xs">Sample Customer Phrases (comma-separated)</Label>
              <Input
                placeholder="e.g. where is my ticket, pnr status, flight timing"
                value={phrases}
                onChange={(e) => setPhrases(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label className="text-xs">Instant AI Intent Reply Message</Label>
              <Input
                placeholder="Reply sent automatically when this intent matches"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 md:col-span-2">
              <Button size="sm" onClick={addRule}>
                <Plus className="mr-1.5 size-4" /> Add Intent Route
              </Button>
              <Button
                size="sm"
                type="button"
                variant="outline"
                disabled={generating || !name.trim()}
                onClick={() => void generateWithAi()}
              >
                {generating ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <Wand2 className="mr-1.5 size-3.5 text-primary" />
                )}
                AI Auto-Fill Phrases &amp; Reply
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <Input
              className="min-w-60 flex-1 bg-background"
              placeholder="Test a real customer sentence (e.g. hey can i get my ticket pnr?)"
              value={testPhrase}
              onChange={(e) => setTestPhrase(e.target.value)}
            />
            <Button size="sm" variant="outline" onClick={() => void runTest()}>
              Test Intent Match
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>Try:</span>
            {['where is my ticket pnr', 'thailand package price for 4 people', 'connect me to human agent'].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => void runTest(sample)}
                className="rounded-full border border-border bg-background/70 px-2.5 py-0.5 hover:border-primary/50"
              >
                {sample}
              </button>
            ))}
          </div>
          {testResult && (
            <div className="space-y-1.5 rounded-lg border border-border/60 bg-background/80 p-3 text-xs">
              <p className={testResult.matched ? 'font-semibold text-emerald-400' : 'font-medium text-muted-foreground'}>
                {testResult.text}
              </p>
              {typeof testResult.score === 'number' && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, testResult.score)}%` }}
                  />
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {rules.map((r) => (
          <Card key={r.id}>
            <CardContent className="space-y-2 pt-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-semibold text-foreground">{r.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Threshold: {Math.round(r.confidence_threshold * 100)}% · Matched {r.match_count} times
                  </p>
                </div>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={async () => {
                    await fetch(`/api/ai/intents?id=${r.id}`, { method: 'DELETE' })
                    void load()
                  }}
                >
                  <Trash2 className="size-3.5 text-destructive" />
                </Button>
              </div>
              <div className="flex flex-wrap gap-1">
                {(r.sample_phrases ?? []).map((p, i) => (
                  <Badge key={i} variant="secondary" className="text-[10px]">
                    {p}
                  </Badge>
                ))}
              </div>
              {r.reply_text && <p className="rounded bg-muted p-2 text-xs">{r.reply_text}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}

export function VoiceAiPanel() {
  const [logs, setLogs] = useState<VoiceAiLog[]>([])
  const [callerName, setCallerName] = useState('')
  const [callerPhone, setCallerPhone] = useState('')
  const [aiSummary, setAiSummary] = useState('')
  const [callbackDate, setCallbackDate] = useState('')
  const [callbackTime, setCallbackTime] = useState('')
  const [sendWhatsApp, setSendWhatsApp] = useState(true)

  const load = useCallback(async () => {
    const res = await fetch('/api/voice-ai')
    const data = await res.json().catch(() => ({}))
    setLogs(data.logs ?? [])
  }, [])

  useEffect(() => {
    let active = true
    fetch('/api/voice-ai')
      .then((r) => r.json())
      .then((data) => {
        if (active) setLogs(data.logs ?? [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  async function logVoiceCall() {
    if (!callerPhone.trim()) {
      toast.error('Caller phone is required')
      return
    }
    const res = await fetch('/api/voice-ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        caller_name: callerName,
        caller_phone: callerPhone,
        call_type: callbackDate ? 'callback_scheduled' : 'answered_ai',
        ai_summary: aiSummary,
        callback_date: callbackDate,
        callback_time: callbackTime,
        send_whatsapp_summary: sendWhatsApp,
      }),
    })
    if (!res.ok) {
      toast.error('Failed to log Voice AI call')
      return
    }
    toast.success('Voice AI call & WhatsApp summary logged')
    setCallerName('')
    setCallerPhone('')
    setAiSummary('')
    void load()
  }

  const webhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/voice-ai` : '/api/voice-ai'

  const totalCalls = logs.length
  const callbacksCount = logs.filter((l) => l.call_type === 'callback_scheduled').length
  const spamBlocked = logs.filter((l) => l.spam_score > 0.7).length
  const waSentCount = logs.filter((l) => l.whatsapp_summary_sent).length

  function fillSampleCall() {
    setCallerName('Aarav Mehta')
    setCallerPhone('+919876543210')
    setAiSummary('AI Receptionist answered: Asked for 4-pax Thailand 5N/6D package in Dec with flights from Delhi.')
    setCallbackDate(new Date(Date.now() + 86400_000).toISOString().slice(0, 10))
    setCallbackTime('11:30')
    toast.success('Sample Voice AI call loaded — click "Log Call & Trigger Summary" to test!')
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Total Calls</p>
            <p className="mt-1 text-xl font-bold">{totalCalls}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Callbacks Scheduled</p>
            <p className="mt-1 text-xl font-bold text-primary">{callbacksCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">WhatsApp Summaries</p>
            <p className="mt-1 text-xl font-bold text-emerald-400">{waSentCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Spam Shield Blocked</p>
            <p className="mt-1 text-xl font-bold text-amber-400">{spamBlocked}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-foreground">
              Voice AI Inbound Webhook (CallKaro AI / MyCallGenie / Vapi / Retell)
            </p>
            <p className="font-mono text-[11px] text-muted-foreground">{webhookUrl}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (typeof navigator !== 'undefined' && navigator.clipboard) {
                  void navigator.clipboard.writeText(webhookUrl)
                  toast.success('Voice AI webhook URL copied')
                }
              }}
            >
              <Copy className="mr-1.5 size-3.5" /> Copy Webhook
            </Button>
            <Button size="sm" variant="secondary" onClick={fillSampleCall}>
              <Zap className="mr-1.5 size-3.5 text-primary" /> Load Sample Call
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <PhoneIncoming className="size-4 text-primary" />
            Voice AI Inbound Receptionist &amp; Missed-Call Capture
          </CardTitle>
          <CardDescription>
            24×7 AI call handling with Spam Shield, callback scheduling, and automatic WhatsApp call summaries (integrates with CallKaro AI / MyCallGenie).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Caller Name</Label>
            <Input placeholder="e.g. Aarav Mehta" value={callerName} onChange={(e) => setCallerName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Caller Phone</Label>
            <Input placeholder="+91..." value={callerPhone} onChange={(e) => setCallerPhone(e.target.value)} />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label className="text-xs">AI Call Summary</Label>
            <Input
              placeholder="e.g. Asked for 4 pax Thailand package in Dec"
              value={aiSummary}
              onChange={(e) => setAiSummary(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Callback Date (optional)</Label>
            <Input type="date" value={callbackDate} onChange={(e) => setCallbackDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Callback Time (optional)</Label>
            <Input type="time" value={callbackTime} onChange={(e) => setCallbackTime(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-xs md:col-span-2">
            <input
              type="checkbox"
              checked={sendWhatsApp}
              onChange={(e) => setSendWhatsApp(e.target.checked)}
            />
            Automatically send WhatsApp confirmation summary to caller
          </label>
          <div>
            <Button size="sm" onClick={logVoiceCall}>
              Log Call &amp; Trigger Summary
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Voice AI &amp; Missed-Call Leads</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {logs.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">No inbound voice AI calls logged yet.</p>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-3 text-xs">
                <div>
                  <p className="font-semibold text-foreground">
                    {l.caller_name || l.caller_phone} <span className="font-mono text-muted-foreground">({l.caller_phone})</span>
                  </p>
                  {l.ai_summary && <p className="mt-0.5 text-muted-foreground">{l.ai_summary}</p>}
                  {l.callback_date && (
                    <p className="mt-0.5 text-primary">
                      Callback: {l.callback_date} {l.callback_time || ''}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {l.spam_score > 0.7 && (
                    <Badge variant="destructive" className="gap-1">
                      <ShieldAlert className="size-3" /> Spam Shield
                    </Badge>
                  )}
                  <Badge variant="secondary">{l.call_type.replace('_', ' ')}</Badge>
                  {l.whatsapp_summary_sent && <Badge variant="outline">WA Summary Sent</Badge>}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
