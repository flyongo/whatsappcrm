'use client'

import { useCallback, useEffect, useState } from 'react'
import { BrainCircuit, PhoneIncoming, Plus, ShieldAlert, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { AiIntentRule, VoiceAiLog } from '@/types'

export function AiIntentsPanel() {
  const [rules, setRules] = useState<AiIntentRule[]>([])
  const [name, setName] = useState('')
  const [phrases, setPhrases] = useState('')
  const [replyText, setReplyText] = useState('')
  const [threshold, setThreshold] = useState('0.65')

  const [testPhrase, setTestPhrase] = useState('')
  const [testResult, setTestResult] = useState<string | null>(null)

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

  async function runTest() {
    if (!testPhrase.trim()) return
    const res = await fetch('/api/ai/intents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'test_match', message: testPhrase }),
    })
    const data = await res.json().catch(() => ({}))
    if (data.matched?.rule) {
      setTestResult(
        `Matched "${data.matched.rule.name}" (${Math.round(data.matched.score * 100)}% confidence)`,
      )
    } else {
      setTestResult('No intent matched above threshold — falls back to open-ended AI Sales/Support Agent.')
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
            Automatically route free-text customer inquiries to instant replies or workflows even when exact keywords do not match.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <Input placeholder="Intent Name (e.g. Track Booking Status)" value={name} onChange={(e) => setName(e.target.value)} />
          <Input placeholder="Confidence Threshold (0.3 - 0.95)" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          <Input
            className="md:col-span-2"
            placeholder="Sample customer phrases (comma-separated, e.g. where is my ticket, pnr status, flight timing)"
            value={phrases}
            onChange={(e) => setPhrases(e.target.value)}
          />
          <Input
            className="md:col-span-2"
            placeholder="Instant AI Intent Reply Message"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
          />
          <div>
            <Button size="sm" onClick={addRule}>
              <Plus className="mr-1.5 size-4" /> Add Intent Route
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="flex flex-wrap items-center gap-3 pt-4">
          <Sparkles className="size-4 text-primary" />
          <Input
            className="min-w-60 flex-1 bg-background"
            placeholder="Test a real customer sentence (e.g. hey can i get my ticket pnr?)"
            value={testPhrase}
            onChange={(e) => setTestPhrase(e.target.value)}
          />
          <Button size="sm" variant="outline" onClick={runTest}>
            Test Intent Match
          </Button>
          {testResult && <p className="w-full text-xs font-medium text-foreground">{testResult}</p>}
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

  return (
    <div className="space-y-6">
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
          <Input placeholder="Caller Name" value={callerName} onChange={(e) => setCallerName(e.target.value)} />
          <Input placeholder="Caller Phone (+91...)" value={callerPhone} onChange={(e) => setCallerPhone(e.target.value)} />
          <Input
            className="md:col-span-2"
            placeholder="AI Call Summary (e.g. Asked for 4 pax Thailand package in Dec)"
            value={aiSummary}
            onChange={(e) => setAiSummary(e.target.value)}
          />
          <Input type="date" value={callbackDate} onChange={(e) => setCallbackDate(e.target.value)} />
          <Input type="time" value={callbackTime} onChange={(e) => setCallbackTime(e.target.value)} />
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
