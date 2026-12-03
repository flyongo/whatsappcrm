'use client';

import { useState } from 'react';
import { Bot, Loader2, Mic, Send, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

const STARTER_PROMPTS = [
  'Draft a Diwali flight deal WhatsApp template in Hinglish',
  'How do I prevent Meta 131026 frequency cap rejections in India?',
  'Suggest a 3-step AI Campaign Agent workflow for dormant travel leads',
];

export function AiAssistantDrawer() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([
    {
      role: 'assistant',
      text: 'Namaste! I am your FLYONGO AI CRM Assistant. Ask me about WhatsApp Cloud API v27, campaign copy, Indian travel pricing, or lead workflows.',
    },
  ]);

  async function sendPrompt(textToSend = input) {
    const clean = textToSend.trim();
    if (!clean || loading) return;
    const nextHistory = [...messages, { role: 'user' as const, text: clean }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({
            role: m.role,
            content: m.text,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const replyText =
        typeof data.reply === 'string' && data.reply.trim()
          ? data.reply.trim()
          : typeof data.text === 'string' && data.text.trim()
            ? data.text.trim()
            : data.error
              ? `Note: ${data.error}`
              : 'Configure an LLM key in AI Agents -> Setup (or Connectors Hub LLM) to unlock full conversational answers.';
      setMessages((prev) => [...prev, { role: 'assistant', text: replyText }]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: 'Could not reach AI assistant right now.' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function startVoiceInput() {
    type SpeechRecognitionLike = {
      lang: string;
      interimResults: boolean;
      onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) return;
    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) setInput((p) => (p ? `${p} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-8 gap-1.5 border-primary/30 text-xs"
        title="Open FLYONGO AI Copilot"
      >
        <Sparkles className="size-3.5 text-primary" />
        <span className="hidden sm:inline">AI Copilot</span>
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex h-dvh w-full max-w-md flex-col gap-0 p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:max-w-md"
        >
          <SheetHeader className="border-b border-border px-4 py-3 pr-12">
            <SheetTitle className="flex items-center gap-2 text-base">
              <Bot className="size-5 text-primary" />
              <span>FLYONGO AI Copilot</span>
              <Badge variant="secondary" className="text-[10px]">PRO</Badge>
            </SheetTitle>
          </SheetHeader>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            <div className="flex flex-wrap gap-1.5">
              {STARTER_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void sendPrompt(p)}
                  className="cursor-pointer rounded-full border border-border bg-muted/50 px-2.5 py-1 text-left text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {p}
                </button>
              ))}
            </div>

            {messages.map((m, i) => (
              <div
                key={i}
                className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-8 bg-primary text-primary-foreground'
                    : 'mr-6 border border-border bg-muted/40 text-foreground'
                }`}
              >
                {m.text}
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin text-primary" /> Thinking...
              </div>
            )}
          </div>

          <div className="border-t border-border p-3">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="icon-sm"
                variant={listening ? 'default' : 'outline'}
                onClick={startVoiceInput}
                title="Voice input (en-IN)"
              >
                <Mic className="size-4" />
              </Button>
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void sendPrompt()}
                placeholder="Ask anything or dictate..."
                className="h-9 text-base md:h-8 md:text-xs"
              />
              <Button
                type="button"
                size="icon-sm"
                onClick={() => void sendPrompt()}
                disabled={loading || !input.trim()}
              >
                <Send className="size-4" />
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
