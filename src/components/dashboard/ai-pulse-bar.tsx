'use client'

import { useState } from 'react'
import { Loader2, Send, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { DashboardOverview } from '@/lib/dashboard/overview'

const QUICK_PROMPTS = [
  'Summarize today’s inbox & SLA health',
  'Where should my team focus first?',
  'How is our pipeline performing?',
]

export function AiPulseBar({
  data,
  onlineCount,
}: {
  data: DashboardOverview | null
  onlineCount: number
}) {
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<string | null>(null)

  async function askAi(promptText?: string) {
    const q = (promptText ?? question).trim()
    if (!q || asking) return
    setAsking(true)
    try {
      const metrics = data
        ? {
            rangeDays: data.days,
            attention: data.attention,
            kpis: data.kpis,
            medianHumanReplyMin: data.replies.medianHuman,
            replyTargetMin: data.replyTargetMinutes,
            onlineAgents: onlineCount,
            pipelineStages: data.pipeline.stages,
          }
        : { onlineAgents: onlineCount }

      const res = await fetch('/api/analytics/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, metrics }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        answer?: string
        error?: string
      }
      if (!res.ok) throw new Error(json.error || 'Could not ask AI')
      setAnswer(json.answer || 'No insights returned.')
      if (!promptText) setQuestion('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'AI assistant unavailable')
    } finally {
      setAsking(false)
    }
  }

  return (
    <div className="animate-in fade-in-50 slide-in-from-bottom-2 duration-200 rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 via-card to-emerald-500/10 p-3.5 shadow-2xs">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            <span className="relative flex size-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            Live CRM Telemetry
          </span>
          <span className="text-xs text-muted-foreground">
            <strong className="text-foreground">{onlineCount}</strong> agent{onlineCount === 1 ? '' : 's'} online
            {data ? (
              <>
                {' · '}
                <strong className="text-foreground">{data.attention.waiting}</strong> waiting
                {data.attention.windowsClosing > 0 && (
                  <>
                    {' · '}
                    <strong className="text-amber-600 dark:text-amber-400">
                      {data.attention.windowsClosing}
                    </strong>{' '}
                    24h windows closing
                  </>
                )}
              </>
            ) : null}
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void askAi()
          }}
          className="flex flex-1 items-center gap-2 lg:max-w-md"
        >
          <div className="relative flex-1">
            <Sparkles className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-primary" />
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask CRM AI about today’s metrics…"
              className="h-8 bg-background/80 pl-8 text-xs"
            />
          </div>
          <Button type="submit" size="sm" className="h-8 px-3 text-xs" disabled={asking || !question.trim()}>
            {asking ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          </Button>
        </form>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          Quick AI Briefs:
        </span>
        {QUICK_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            disabled={asking}
            onClick={() => void askAi(p)}
            className="rounded-full border border-border/80 bg-background/70 px-2.5 py-0.5 text-[11px] text-foreground transition hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50"
          >
            {p}
          </button>
        ))}
      </div>

      {answer && (
        <div className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-primary/25 bg-background/90 p-3 text-xs leading-relaxed text-foreground">
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <p className="whitespace-pre-wrap">{answer}</p>
          </div>
          <button
            type="button"
            onClick={() => setAnswer(null)}
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Dismiss AI brief"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
