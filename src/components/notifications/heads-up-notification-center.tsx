"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Loader2,
  MessageSquare,
  PhoneIncoming,
  Send,
  VolumeX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { stopCallRingtone } from "@/lib/notifications/sound";

export interface HeadsUpNotificationPayload {
  id: string;
  title: string;
  body: string;
  url: string;
  conversationId?: string;
  isCall?: boolean;
}

export function emitHeadsUpNotification(detail: HeadsUpNotificationPayload) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<HeadsUpNotificationPayload>("wacrm:heads-up-notification", {
      detail,
    }),
  );
}

export function dismissHeadsUpCall(id?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ id?: string }>("wacrm:dismiss-call", { detail: { id } }),
  );
}

export function HeadsUpNotificationCenter() {
  const router = useRouter();
  const [items, setItems] = useState<HeadsUpNotificationPayload[]>([]);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const pausedIdsRef = useRef<Set<string>>(new Set());
  const originalTitleRef = useRef<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const stopFlashing = () => {
      if (flashTimerRef.current !== null) {
        window.clearInterval(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      if (originalTitleRef.current) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
    };

    const startFlashing = (label: string) => {
      if (document.visibilityState === "visible") return;
      if (!originalTitleRef.current) originalTitleRef.current = document.title;
      stopFlashing();
      if (!originalTitleRef.current) originalTitleRef.current = document.title;
      let toggle = false;
      flashTimerRef.current = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          stopFlashing();
          return;
        }
        toggle = !toggle;
        document.title = toggle
          ? `💬 ${label}`
          : originalTitleRef.current || "FLYONGO CRM";
      }, 1100);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") stopFlashing();
    };

    const onHeadsUp = (e: Event) => {
      const detail = (e as CustomEvent<HeadsUpNotificationPayload>).detail;
      if (!detail?.id) return;

      setItems((prev) => {
        const filtered = prev.filter((x) => x.id !== detail.id);
        return [detail, ...filtered].slice(0, 3);
      });

      startFlashing(detail.isCall ? `📞 ${detail.title}` : detail.title);

      if (!detail.isCall) {
        window.setTimeout(() => {
          if (pausedIdsRef.current.has(detail.id)) return;
          setItems((prev) => prev.filter((x) => x.id !== detail.id));
        }, 9000);
      }
    };

    const onDismissCall = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      setItems((prev) =>
        prev.filter((x) => (!x.isCall ? true : id ? x.id !== id : false)),
      );
      stopFlashing();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("wacrm:heads-up-notification", onHeadsUp);
    window.addEventListener("wacrm:dismiss-call", onDismissCall);

    return () => {
      stopFlashing();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("wacrm:heads-up-notification", onHeadsUp);
      window.removeEventListener("wacrm:dismiss-call", onDismissCall);
    };
  }, []);

  if (items.length === 0) return null;

  async function sendInlineReply(item: HeadsUpNotificationPayload) {
    const text = (replyText[item.id] || "").trim();
    if (!text || !item.conversationId) return;
    setSendingId(item.id);
    try {
      const res = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: item.conversationId,
          text,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Send failed");
      }
      toast.success(`Replied to ${item.title}`);
      setReplyText((prev) => ({ ...prev, [item.id]: "" }));
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reply");
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex flex-col gap-2.5 sm:inset-x-auto sm:right-4 sm:top-4 sm:w-[380px]"
    >
      {items.map((item) => (
        <div
          key={item.id}
          onMouseEnter={() => pausedIdsRef.current.add(item.id)}
          onMouseLeave={() => pausedIdsRef.current.delete(item.id)}
          className={`pointer-events-auto animate-in fade-in-0 slide-in-from-top-3 duration-200 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-md ${
            item.isCall
              ? "border-emerald-500/60 bg-slate-950/95 text-white"
              : "border-border bg-popover/95 text-popover-foreground"
          }`}
        >
          <div className="flex items-start gap-3 p-3.5">
            <div
              className={`flex size-10 shrink-0 items-center justify-center rounded-full font-bold text-white shadow-sm ${
                item.isCall
                  ? "animate-pulse bg-[#00a884]"
                  : "bg-[#00a884]"
              }`}
            >
              {item.isCall ? (
                <PhoneIncoming className="size-5" />
              ) : (
                <MessageSquare className="size-4" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold">
                  {item.title}
                </span>
                <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-[#00a884]">
                  {item.isCall ? "Incoming Call" : "WhatsApp"}
                </span>
              </div>
              <p
                className={`mt-0.5 line-clamp-2 text-xs ${
                  item.isCall ? "text-slate-300" : "text-muted-foreground"
                }`}
              >
                {item.body}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                if (item.isCall) stopCallRingtone();
                setItems((prev) => prev.filter((x) => x.id !== item.id));
              }}
              className="shrink-0 rounded-full p-1 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              aria-label="Dismiss notification"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {item.isCall ? (
            <div className="flex items-center gap-2 border-t border-white/10 bg-white/5 px-3.5 py-2.5">
              <Button
                type="button"
                size="sm"
                className="h-8 flex-1 bg-[#00a884] text-xs font-semibold text-white hover:bg-[#008f72]"
                onClick={() => {
                  stopCallRingtone();
                  setItems((prev) => prev.filter((x) => x.id !== item.id));
                  router.push(item.url);
                }}
              >
                Open Chat / Answer
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 border-white/20 bg-transparent text-xs text-white hover:bg-white/10"
                onClick={() => stopCallRingtone()}
              >
                <VolumeX className="mr-1 size-3.5" />
                Mute
              </Button>
            </div>
          ) : (
            <div className="border-t border-border/70 bg-muted/30 px-3 py-2 space-y-2">
              {item.conversationId && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendInlineReply(item);
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    value={replyText[item.id] || ""}
                    onFocus={() => pausedIdsRef.current.add(item.id)}
                    onChange={(e) =>
                      setReplyText((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    placeholder="Quick reply without leaving page…"
                    className="h-8 flex-1 rounded-full border border-border bg-background px-3 text-xs text-foreground outline-none focus:border-[#00a884]"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={
                      sendingId === item.id || !(replyText[item.id] || "").trim()
                    }
                    className="h-8 w-8 rounded-full bg-[#00a884] p-0 text-white hover:bg-[#008f72]"
                  >
                    {sendingId === item.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Send className="size-3.5" />
                    )}
                  </Button>
                </form>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setItems((prev) => prev.filter((x) => x.id !== item.id));
                    router.push(item.url);
                  }}
                  className="text-[11px] font-semibold text-[#00a884] hover:underline"
                >
                  Open Conversation →
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
