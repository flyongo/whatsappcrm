"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Sparkles, Hand, Undo2, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useAuth } from "@/hooks/use-auth";
import { fetchAiAccountStatus } from "@/lib/ai/account-status-cache";

interface AiThreadBannerProps {
  conversationId: string;
  /** `conversations.ai_autoreply_disabled` — bot paused on this thread. */
  disabled: boolean;
  /** `conversations.ai_handoff_summary` — note the bot left on handoff. */
  handoffSummary?: string | null;
  /** Current assignee; when a human owns the thread the bot won't run,
   *  so the "AI active" banner is suppressed. */
  assignedAgentId?: string | null;
  /** The acting agent — "Take over" assigns the thread to them. */
  currentUserId?: string | null;
  /** Called after a successful toggle so the parent can patch its local
   *  conversation state (the realtime UPDATE also arrives, but this keeps
   *  the banner instant). */
  onChange?: (patch: {
    ai_autoreply_disabled: boolean;
    assigned_agent_id?: string | null;
  }) => void;
}

/**
 * Inbox banner that surfaces + controls the AI auto-reply bot per
 * conversation:
 *   - bot active here → "AI is replying automatically" + [Take over]
 *   - bot paused here → the handoff note (if any) + [Resume AI]
 * Renders nothing when the account has no auto-reply configured, or when
 * the bot is active but a human already owns the thread (nothing to do).
 */
export function AiThreadBanner({
  conversationId,
  disabled,
  handoffSummary,
  assignedAgentId,
  currentUserId,
  onChange,
}: AiThreadBannerProps) {
  const t = useTranslations("Inbox.aiBanner");
  const { accountId } = useAuth();
  const [autoReplyOn, setAutoReplyOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [catchingUp, setCatchingUp] = useState(false);
  const [autoIntervalMin, setAutoIntervalMin] = useState<number>(() => {
    if (typeof window === "undefined") return 2;
    const saved = Number(window.localStorage.getItem("flyongo_concierge_auto_min"));
    return [2, 3, 5, 7, 10].includes(saved) ? saved : 2;
  });
  const [takeoverStep, setTakeoverStep] = useState<0 | 1 | 2 | 3>(0);
  const autoCheckedRef = useRef<Set<string>>(new Set());
  // Optimistic local mirror of the pause flag so the banner flips
  // instantly on click; re-seeds whenever the thread (or its server
  // state via realtime) changes.
  const [paused, setPaused] = useState(disabled);
  useEffect(() => {
    setPaused(disabled);
    setTakeoverStep(0);
  }, [conversationId, disabled]);

  const runCatchup = useCallback(
    async (silent = false) => {
      if (catchingUp) return;
      setCatchingUp(true);
      try {
        const res = await fetch("/api/ai/concierge-catchup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId }),
          signal: AbortSignal.timeout(20_000),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.recovered) {
          toast.success("Flyongo's Travel Concierge caught up & sent the missed reply!");
        } else if (!silent) {
          toast.error(data.error || data.reason || `Concierge could not reply (HTTP ${res.status})`);
        }
      } catch (err) {
        if (!silent) {
          toast.error(err instanceof Error ? err.message : t("networkError"));
        }
      } finally {
        setCatchingUp(false);
      }
    },
    [catchingUp, conversationId, t],
  );

  useEffect(() => {
    if (!autoReplyOn || paused || assignedAgentId) return;
    if (!autoCheckedRef.current.has(conversationId)) {
      autoCheckedRef.current.add(conversationId);
      void runCatchup(true);
    }
    const timer = window.setInterval(() => {
      void runCatchup(true);
    }, autoIntervalMin * 60_000);
    return () => window.clearInterval(timer);
  }, [assignedAgentId, autoIntervalMin, autoReplyOn, conversationId, paused, runCatchup]);

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    fetchAiAccountStatus(accountId).then((s) => alive && setAutoReplyOn(s.autoReplyOn));
    return () => {
      alive = false;
    };
  }, [accountId]);

  const toggle = useCallback(
    async (paused: boolean) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/ai/autoreply/${conversationId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // "Take over" also assigns the thread to the acting agent.
          body: JSON.stringify({ paused, assign_to_me: paused }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          toast.error(j?.error ?? t("updateError"));
          return;
        }
        setPaused(paused);
        onChange?.({
          ai_autoreply_disabled: paused,
          // Take over assigns to the acting agent; resume releases only
          // the caller's own assignment. The realtime UPDATE reconciles
          // the exact value either way.
          ...(paused
            ? currentUserId
              ? { assigned_agent_id: currentUserId }
              : {}
            : { assigned_agent_id: null }),
        });
        toast.success(paused ? t("tookOver") : t("resumed"));
      } catch {
        toast.error(t("networkError"));
      } finally {
        setBusy(false);
      }
    },
    [conversationId, currentUserId, onChange, t],
  );

  // Account has no auto-reply → nothing to show. (Still loading → nothing.)
  if (!autoReplyOn) return null;

  // Paused here (a human took over, or the model handed off).
  if (paused) {
    return (
      <Banner tone="muted">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground">{t("pausedTitle")}</p>
          {handoffSummary && (
            <p className="truncate text-muted-foreground" title={handoffSummary}>
              {handoffSummary}
            </p>
          )}
        </div>
        <BannerButton onClick={() => toggle(false)} busy={busy} icon={Undo2}>
          {t("resume")}
        </BannerButton>
      </Banner>
    );
  }

  // Active, but a human already owns it → the bot won't fire; no banner.
  if (assignedAgentId) return null;

  // Active on this thread — 3-step warning guard before human takeover.
  if (takeoverStep > 0) {
    const warningMsg =
      takeoverStep === 1
        ? "Warning 1/3: Flyongo's Travel Concierge handles all travel queries automatically. Click Confirm only if you truly want to pause Concierge."
        : takeoverStep === 2
          ? "Warning 2/3: Pausing Flyongo's Travel Concierge stops instant automated replies on this thread."
          : "Final Warning 3/3: Switch this chat to Manual Human Mode?";

    const confirmLabel =
      takeoverStep === 1 ? "Confirm (1/3)" : takeoverStep === 2 ? "Confirm (2/3)" : "Switch to Human (3/3)";

    return (
      <Banner tone="muted">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-amber-600 dark:text-amber-400">{warningMsg}</p>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          <BannerButton onClick={() => setTakeoverStep(0)} busy={busy} icon={Undo2}>
            Keep Concierge
          </BannerButton>
          <BannerButton
            onClick={() => {
              if (takeoverStep < 3) {
                setTakeoverStep((s) => (s === 1 ? 2 : 3));
              } else {
                setTakeoverStep(0);
                void toggle(true);
              }
            }}
            busy={busy}
            icon={Hand}
          >
            {confirmLabel}
          </BannerButton>
        </div>
      </Banner>
    );
  }

  return (
    <Banner tone="primary">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
        <span className="truncate font-medium text-foreground sm:hidden">
          AI Active
        </span>
        <span className="hidden truncate font-medium text-foreground sm:inline">
          {t("activeText")}
        </span>
      </div>
      <div className="flex flex-shrink-0 items-center gap-1.5">
        <label className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground">
          <span className="hidden sm:inline">Auto</span>
          <select
            aria-label="Auto reply missed interval"
            className="bg-transparent font-semibold text-foreground outline-none"
            value={autoIntervalMin}
            onChange={(e) => {
              const next = Number(e.target.value);
              setAutoIntervalMin(next);
              if (typeof window !== "undefined") {
                window.localStorage.setItem("flyongo_concierge_auto_min", String(next));
              }
              toast.success(`Auto missed-reply check set to every ${next} min`);
            }}
          >
            {[2, 3, 5, 7, 10].map((m) => (
              <option key={m} value={m}>
                {m}m
              </option>
            ))}
          </select>
        </label>
        <span className="hidden sm:inline-flex">
          <BannerButton onClick={() => void runCatchup(false)} busy={catchingUp} icon={RefreshCw}>
            {catchingUp ? "Checking…" : "Reply Missed"}
          </BannerButton>
        </span>
        <BannerButton onClick={() => setTakeoverStep(1)} busy={busy} icon={Hand}>
          {t("takeOver")}
        </BannerButton>
      </div>
    </Banner>
  );
}

function Banner({
  tone,
  children,
}: {
  tone: "primary" | "muted";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b px-3 py-2 text-xs sm:px-4",
        tone === "primary"
          ? "border-primary/20 bg-primary/5"
          : "border-border bg-muted/40",
      )}
    >
      {children}
    </div>
  );
}

function BannerButton({
  onClick,
  busy,
  icon: Icon,
  children,
}: {
  onClick: () => void;
  busy: boolean;
  icon: typeof Hand;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
    >
      {busy ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <Icon className="h-3 w-3" />
      )}
      {children}
    </button>
  );
}
