'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Compass,
  Copy,
  Loader2,
  MessageSquare,
  Plane,
  RotateCcw,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

type CopilotMode = 'flights' | 'itinerary' | 'whatsapp' | 'crm_ops';

interface CopilotWinner {
  id: string;
  label: string;
  provider: string;
  model: string;
  reason?: string;
}

interface CopilotSnapshot {
  unreadCount: number;
  bookingsCount: number;
  activeModels: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  winner?: CopilotWinner;
  latencyMs?: number;
  candidatesCount?: number;
}

const MODE_CONFIG: Record<
  CopilotMode,
  {
    label: string;
    icon: typeof Plane;
    prompts: string[];
  }
> = {
  flights: {
    label: 'Flights',
    icon: Plane,
    prompts: [
      'DEL to DXB return options next weekend — nonstop vs 1-stop fare breakdown',
      'Compare HDO vs DEL vs DXN departures for Goa family trip (4 pax)',
      'Draft a crisp Hinglish flight quote with baggage & fare expiry warning',
    ],
  },
  itinerary: {
    label: 'Itinerary',
    icon: Compass,
    prompts: [
      'Build a 5-day Bali honeymoon itinerary with transfers & weather tips',
      'Plan a 4-day Kashmir family package from Delhi with hotel tiers',
      'Suggest top visa-free international escapes from India this month',
    ],
  },
  whatsapp: {
    label: 'WhatsApp',
    icon: MessageSquare,
    prompts: [
      'Draft a Diwali flight deal WhatsApp template in Hinglish',
      'How do I prevent Meta 131026 frequency cap rejections in India?',
      'Write a polite follow-up for an unpaid flight quote expiring in 2 hours',
    ],
  },
  crm_ops: {
    label: 'CRM Ops',
    icon: Zap,
    prompts: [
      'Suggest a 3-step AI Campaign Agent workflow for dormant travel leads',
      'Summarize best practices for Reply Missed recovery & human takeover',
      'How should agents tag VIP corporate vs leisure inquiries in Inbox?',
    ],
  },
};

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  text: "Hi! I'm FLYONGO AI Copilot — powered by our First+Last+Fastest multi-model Travel Concierge race with live CRM context. Pick a mode below or ask anything about flights, itineraries, WhatsApp campaigns, or CRM ops.",
};

interface AIAssistantDrawerProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function AiAssistantDrawer({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: AIAssistantDrawerProps = {}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const onOpenChange = controlledOnOpenChange ?? setInternalOpen;
  const [mode, setMode] = useState<CopilotMode>('flights');
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<CopilotSnapshot | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const handleClear = () => {
    if (isLoading) return;
    setMessages([WELCOME_MESSAGE]);
  };

  const sendPrompt = async (promptText?: string) => {
    const query = (promptText ?? input).trim();
    if (!query || isLoading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: query,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/ai/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          mode,
          messages: nextHistory
            .filter((m) => m.id !== 'welcome')
            .map((m) => ({
              role: m.role,
              content: m.text,
            })),
        }),
      });

      const data = (await res.json()) as {
        reply?: string;
        error?: string;
        winner?: CopilotWinner;
        latencyMs?: number;
        candidatesCount?: number;
        snapshot?: CopilotSnapshot;
      };

      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Failed to generate copilot response');
      }

      if (data.snapshot) {
        setSnapshot(data.snapshot);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          text: data.reply!,
          winner: data.winner,
          latencyMs: data.latencyMs,
          candidatesCount: data.candidatesCount,
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach AI Copilot';
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: `Copilot error: ${msg}. Please verify your AI model keys in Settings → AI Agents.`,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const activePrompts = MODE_CONFIG[mode].prompts;

  return (
    <>
      {!isControlled && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenChange(true)}
          className="h-8 gap-1.5 px-2.5 text-xs font-medium"
        >
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span className="hidden sm:inline">AI Copilot</span>
        </Button>
      )}
      <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-lg flex flex-col p-0"
      >
        <SheetHeader className="px-4 py-3 border-b bg-gradient-to-r from-indigo-500/10 via-transparent to-emerald-500/10">
          <div className="flex items-center justify-between gap-2 pr-6">
            <SheetTitle className="flex items-center gap-2 text-base">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="flex flex-col text-left">
                <span className="leading-tight">FLYONGO AI Copilot</span>
                <span className="text-[11px] font-normal text-muted-foreground">
                  Multi-Model Concierge Ensemble
                </span>
              </div>
            </SheetTitle>

            <div className="flex items-center gap-1.5">
              {snapshot && (
                <Badge
                  variant="secondary"
                  className="text-[10px] font-medium px-2 py-0.5 tabular-nums"
                >
                  {snapshot.unreadCount} unread · {snapshot.activeModels} models
                </Badge>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={handleClear}
                disabled={isLoading || messages.length <= 1}
                title="Clear conversation"
                aria-label="Clear conversation"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2">
            {(Object.keys(MODE_CONFIG) as CopilotMode[]).map((key) => {
              const cfg = MODE_CONFIG[key];
              const Icon = cfg.icon;
              const isActive = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {cfg.label}
                </button>
              );
            })}
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-primary text-primary-foreground rounded-br-sm'
                    : 'bg-muted text-foreground rounded-bl-sm'
                }`}
              >
                {m.role === 'assistant' && (
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                      <Bot className="h-3 w-3" />
                      <span>Concierge</span>
                      {m.winner && (
                        <Badge
                          variant="outline"
                          className="text-[10px] font-medium px-1.5 py-0 h-4 bg-background/60 tabular-nums"
                        >
                          {m.winner.label}
                          {typeof m.latencyMs === 'number'
                            ? ` · ${m.latencyMs}ms`
                            : ''}
                        </Badge>
                      )}
                    </div>
                    {m.id !== 'welcome' && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(m.id, m.text)}
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                        title="Copy reply"
                        aria-label="Copy reply"
                      >
                        {copiedId === m.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-500" />
                            <span className="text-emerald-600 dark:text-emerald-400">
                              Copied
                            </span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
                <div>{m.text}</div>
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex justify-start">
              <div className="bg-muted rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-sm flex items-center gap-2 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Racing models & gathering live CRM context...</span>
              </div>
            </div>
          )}

          {messages.length === 1 && !isLoading && (
            <div className="pt-2 space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {MODE_CONFIG[mode].label} quick prompts
              </p>
              <div className="flex flex-col gap-1.5">
                {activePrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendPrompt(prompt)}
                    className="text-left text-xs px-3 py-2 rounded-xl border bg-background hover:bg-muted/60 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt();
          }}
          className="p-3 border-t flex items-center gap-2 bg-background"
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask ${MODE_CONFIG[mode].label} Copilot...`}
            className="flex-1"
            disabled={isLoading}
          />
          <Button
            type="submit"
            size="icon"
            disabled={isLoading || !input.trim()}
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </SheetContent>
    </Sheet>
    </>
  );
}
