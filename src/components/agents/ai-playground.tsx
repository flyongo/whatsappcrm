'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Bot, RotateCcw, Send, Loader2, UserCircle2, ArrowRight, Sparkles, CheckCircle2, AlertCircle, Zap, ThumbsUp, ThumbsDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const QUICK_SCENARIOS = [
  {
    label: 'Flight Quote (DEL → DXB)',
    prompt: 'Hi, I need 2 return economy tickets from Delhi (DEL) to Dubai (DXB) next month. What is your best fare?',
  },
  {
    label: '4-Pax Thailand Holiday',
    prompt: 'Looking for a 5N/6D Thailand package for 4 adults in December with 4-star hotel and airport transfers.',
  },
  {
    label: 'Track Booking / PNR',
    prompt: 'Hey can I check my ticket PNR and flight timing status?',
  },
  {
    label: 'OTA Price Match',
    prompt: 'MakeMyTrip is showing ₹18,400 for this flight. Can your team beat this rate?',
  },
  {
    label: 'Hinglish Inquiry',
    prompt: 'Bhai Goa ke liye 3 logo ka weekend package kitne ka padega?',
  },
] as const;

interface CandidateInfo {
  id: string;
  label: string;
  provider: string;
  model: string;
  text: string;
  latencyMs: number;
  score: number;
}

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** assistant-only: the agent signalled a human handoff on this turn. */
  handoff?: boolean;
  latencyMs?: number;
  rated?: 'up' | 'down';
  winner?: {
    label: string;
    provider: string;
    model: string;
    reason: string;
  };
  candidates?: CandidateInfo[];
}

export function AiPlayground({ onGoToSetup }: { onGoToSetup?: () => void }) {
  const t = useTranslations('Agents.playground');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [engineInfo, setEngineInfo] = useState<{
    configured: boolean;
    provider?: string;
    model?: string;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/ai/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (active) {
          setEngineInfo({
            configured: Boolean(data?.configured && data?.has_key),
            provider: data?.provider,
            model: data?.model,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turns, sending]);

  const send = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    const next: Turn[] = [...turns, { role: 'user', content: text }];
    setTurns(next);
    if (!overrideText) setInput('');
    setSending(true);
    const startedAt = performance.now();
    try {
      const res = await fetch('/api/ai/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Send only role+content — the server ignores anything else.
        body: JSON.stringify({
          messages: next.map((t) => ({ role: t.role, content: t.content })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const latencyMs = Math.round(performance.now() - startedAt);
      if (!res.ok) {
        if (data.code === 'ai_not_configured') {
          toast.error(t('notConfigured'));
        } else {
          toast.error(data.error ?? t('noReply'));
        }
        // Roll the unsent user turn back so the transcript stays clean.
        setTurns(turns);
        if (!overrideText) setInput(text);
        return;
      }
      setTurns([
        ...next,
        {
          role: 'assistant',
          content:
            typeof data.reply === 'string' && data.reply.trim()
              ? data.reply
              : '',
          handoff: Boolean(data.handoff),
          latencyMs,
          winner: data.winner,
          candidates: Array.isArray(data.candidates) ? data.candidates : undefined,
        },
      ]);
    } catch {
      toast.error(t('unreachable'));
      setTurns(turns);
      if (!overrideText) setInput(text);
    } finally {
      setSending(false);
    }
  };

  const rateTurn = async (idx: number, rating: 'up' | 'down') => {
    const turn = turns[idx];
    if (!turn || turn.role !== 'assistant') return;
    const prevUser = [...turns.slice(0, idx)].reverse().find((t) => t.role === 'user');
    setTurns((prev) =>
      prev.map((t, i) => (i === idx ? { ...t, rated: rating } : t)),
    );
    const res = await fetch('/api/ai/coarena-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: turn.winner?.model || engineInfo?.model,
        rating,
        prompt: prevUser?.content,
        reply: turn.content,
      }),
    }).catch(() => null);
    if (res?.ok) {
      toast.success('Feedback sent to Coarena API');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="flex h-[60vh] min-h-[420px] flex-col rounded-xl border border-border bg-card">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Bot className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium text-foreground">{t('title')}</span>
          <span className="text-xs text-muted-foreground">
            {t('subtitle')}
          </span>
          {engineInfo && (
            engineInfo.configured ? (
              <Badge variant="outline" className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-400">
                <CheckCircle2 className="h-3 w-3" />
                {engineInfo.provider} · {engineInfo.model}
              </Badge>
            ) : (
              <Badge variant="outline" className="gap-1 border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-300">
                <AlertCircle className="h-3 w-3" />
                No API key attached
              </Badge>
            )
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setTurns([])}
          disabled={turns.length === 0 || sending}
          className="text-muted-foreground"
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> {t('reset')}
        </Button>
      </div>

      {/* 1-Click Scenario Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 bg-muted/20 px-4 py-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <Zap className="h-3 w-3 text-primary" /> Quick Test:
        </span>
        {QUICK_SCENARIOS.map((sc) => (
          <button
            key={sc.label}
            type="button"
            disabled={sending}
            onClick={() => void send(sc.prompt)}
            className="rounded-full border border-border bg-background/70 px-2.5 py-0.5 text-[11px] text-foreground transition hover:border-primary/50 hover:bg-primary/10 disabled:opacity-50"
          >
            {sc.label}
          </button>
        ))}
      </div>

      {/* Transcript */}
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
        {turns.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center text-sm text-muted-foreground">
            <Sparkles className="mb-2 h-8 w-8 text-primary/70" />
            <p className="font-medium text-foreground">{t('emptyTitle')}</p>
            <p className="mt-1 max-w-md text-xs">
              {t('emptyDesc')} Click any Quick Test scenario above or type a customer message below.
            </p>
            {onGoToSetup && !engineInfo?.configured && (
              <Button
                variant="link"
                size="sm"
                onClick={onGoToSetup}
                className="mt-2 h-auto p-0 text-xs"
              >
                {t('goToSetup')} <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            )}
          </div>
        )}

        {turns.map((turn, i) => (
          <div
            key={i}
            className={cn(
              'flex gap-2',
              turn.role === 'user' ? 'justify-end' : 'justify-start',
            )}
          >
            {turn.role === 'assistant' && (
              <Bot className="mt-1 h-5 w-5 shrink-0 text-primary" />
            )}
            <div
              className={cn(
                'max-w-[80%] rounded-2xl px-3.5 py-2 text-sm',
                turn.role === 'user'
                  ? 'rounded-br-sm bg-primary text-primary-foreground'
                  : 'rounded-bl-sm bg-muted text-foreground',
              )}
            >
              {turn.content && <p className="whitespace-pre-wrap">{turn.content}</p>}
              {turn.role === 'assistant' && (turn.handoff || turn.latencyMs || turn.winner) && (
                <div className={cn('space-y-1.5 text-[11px]', turn.content && 'mt-1.5 border-t border-border/50 pt-1.5')}>
                  <div className="flex flex-wrap items-center gap-2">
                    {turn.winner && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary">
                        Best Answer: {turn.winner.model}
                        {turn.candidates && turn.candidates.length > 1
                          ? ` (selected from ${turn.candidates.length} active models)`
                          : ''}
                      </span>
                    )}
                    {turn.latencyMs && (
                      <span className="text-muted-foreground">{turn.latencyMs}ms</span>
                    )}
                    {turn.handoff && (
                      <span className="flex items-center gap-1 text-amber-500">
                        <UserCircle2 className="h-3.5 w-3.5" />
                        {t('handoff')}
                      </span>
                    )}
                    <span className="ml-auto inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void rateTurn(i, 'up')}
                        aria-label="Rate reply helpful"
                        className={cn(
                          'rounded p-1 transition-colors hover:bg-background',
                          turn.rated === 'up' ? 'text-emerald-500' : 'text-muted-foreground',
                        )}
                      >
                        <ThumbsUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void rateTurn(i, 'down')}
                        aria-label="Rate reply unhelpful"
                        className={cn(
                          'rounded p-1 transition-colors hover:bg-background',
                          turn.rated === 'down' ? 'text-destructive' : 'text-muted-foreground',
                        )}
                      >
                        <ThumbsDown className="h-3 w-3" />
                      </button>
                    </span>
                  </div>
                  {turn.candidates && turn.candidates.length > 1 && (
                    <details className="rounded border border-border/60 bg-background/60 p-2">
                      <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                        Compare all {turn.candidates.length} model suggestions ({turn.winner?.reason})
                      </summary>
                      <div className="mt-2 space-y-2">
                        {turn.candidates.map((c) => (
                          <div key={c.id} className="rounded border border-border/40 p-2">
                            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                              <span className="font-semibold text-foreground">
                                {c.label} · {c.model}
                              </span>
                              <span>{c.latencyMs}ms · Score {c.score}/100</span>
                            </div>
                            <p className="mt-1 whitespace-pre-wrap text-[11px] text-muted-foreground">
                              {c.text}
                            </p>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </div>
            {turn.role === 'user' && (
              <UserCircle2 className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
            )}
          </div>
        ))}

        {sending && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Bot className="h-5 w-5 text-primary" />
            <Loader2 className="h-4 w-4 animate-spin" /> {t('thinking')}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="flex items-end gap-2 border-t border-border p-3">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('placeholder')}
          rows={1}
          className="flex-1 resize-none rounded-xl border border-border bg-muted px-4 py-2.5 text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
        />
        <Button
          size="sm"
          onClick={() => void send()}
          disabled={!input.trim() || sending}
          className="h-9 w-9 shrink-0 p-0"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
