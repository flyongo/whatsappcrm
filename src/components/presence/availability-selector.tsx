"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type AgentAvailability = "online" | "away" | "offline";

const STATUS_META: Record<
  AgentAvailability,
  {
    label: string;
    description: string;
    dotClass: string;
    pillClass: string;
  }
> = {
  online: {
    label: "Online",
    description: "Active — receiving chats & alerts",
    dotClass: "bg-emerald-500",
    pillClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15",
  },
  away: {
    label: "Away",
    description: "Paused — no new auto-assignments",
    dotClass: "bg-amber-500",
    pillClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15",
  },
  offline: {
    label: "Offline",
    description: "Unavailable — stop all chat routing",
    dotClass: "bg-zinc-400 dark:bg-zinc-500",
    pillClass:
      "border-border bg-muted/60 text-muted-foreground hover:bg-muted",
  },
};

export function AvailabilitySelector() {
  const [availability, setAvailability] = useState<AgentAvailability>("online");
  const [pendingTarget, setPendingTarget] = useState<"away" | "offline" | null>(null);
  const [confirmStep, setConfirmStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/account/availability")
      .then((r) => r.json())
      .then((d) => {
        if (d.availability === "online" || d.availability === "away" || d.availability === "offline") {
          setAvailability(d.availability);
        } else {
          setAvailability("online");
        }
      })
      .catch(() => {
        setAvailability("online");
      });
  }, []);

  async function commitAvailability(next: AgentAvailability) {
    setSaving(true);
    setAvailability(next);
    try {
      await fetch("/api/account/availability", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ availability: next }),
      });
      toast.success(`Status updated to ${STATUS_META[next].label}`);
    } catch {
      toast.error("Could not update availability");
    } finally {
      setSaving(false);
    }
  }

  function handleSelect(next: AgentAvailability) {
    if (next === availability) return;
    if (next === "online") {
      void commitAvailability("online");
      return;
    }
    // Require 3-step confirmation before switching to Away or Offline
    setPendingTarget(next);
    setConfirmStep(1);
  }

  function handleCancelConfirm() {
    setPendingTarget(null);
    setConfirmStep(1);
  }

  function handleAdvanceConfirm() {
    if (!pendingTarget) return;
    if (confirmStep < 3) {
      setConfirmStep((s) => (s + 1) as 1 | 2 | 3);
      return;
    }
    const target = pendingTarget;
    setPendingTarget(null);
    setConfirmStep(1);
    void commitAvailability(target);
  }

  const current = STATUS_META[availability];
  const targetMeta = pendingTarget ? STATUS_META[pendingTarget] : null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Agent availability"
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-all duration-150 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
            current.pillClass,
          )}
        >
          <span className="relative flex size-2">
            {availability === "online" && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
            )}
            <span className={cn("relative inline-flex size-2 rounded-full", current.dotClass)} />
          </span>
          <span className="hidden sm:inline">{current.label}</span>
          <ChevronDown className="size-3 opacity-70" />
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-64 p-1.5">
          <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Agent Availability
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {(["online", "away", "offline"] as const).map((status) => {
            const meta = STATUS_META[status];
            const active = availability === status;
            return (
              <DropdownMenuItem
                key={status}
                onClick={() => handleSelect(status)}
                className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer"
              >
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", meta.dotClass)} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">{meta.label}</span>
                    {active && <Check className="size-3.5 text-primary" />}
                  </div>
                  <p className="text-[11px] text-muted-foreground">{meta.description}</p>
                </div>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={pendingTarget !== null}
        onOpenChange={(open) => {
          if (!open) handleCancelConfirm();
        }}
      >
        <DialogContent className="bg-popover border-border sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-500">
                <ShieldAlert className="size-3.5" />
                Confirmation {confirmStep} of 3
              </span>
            </div>
            <DialogTitle className="pt-1 text-popover-foreground">
              {confirmStep === 1 && `Switch status to ${targetMeta?.label}?`}
              {confirmStep === 2 && `Confirm ${targetMeta?.label} impact`}
              {confirmStep === 3 && `Final confirmation: Go ${targetMeta?.label}`}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {confirmStep === 1 &&
                `You are about to change your availability from Online to ${targetMeta?.label}.`}
              {confirmStep === 2 &&
                `While ${targetMeta?.label}, new customer chats and team alerts may not route to you.`}
              {confirmStep === 3 &&
                `Please confirm one final time that you want to set your status to ${targetMeta?.label} now.`}
            </DialogDescription>
          </DialogHeader>

          {/* 3-step progress bar */}
          <div className="grid grid-cols-3 gap-1.5 py-1">
            {[1, 2, 3].map((step) => (
              <div
                key={step}
                className={cn(
                  "h-1.5 rounded-full transition-colors duration-200",
                  step <= confirmStep ? "bg-amber-500" : "bg-muted",
                )}
              />
            ))}
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-muted-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
            <span>
              Default status is always <strong>Online</strong>. You can switch back to Online anytime in one click.
            </span>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="outline" onClick={handleCancelConfirm}>
              Stay Online
            </Button>
            <Button
              type="button"
              variant={confirmStep === 3 ? "destructive" : "default"}
              onClick={handleAdvanceConfirm}
              disabled={saving}
            >
              {confirmStep === 1 && "Continue (1/3)"}
              {confirmStep === 2 && "I Understand (2/3)"}
              {confirmStep === 3 && `Confirm & Go ${targetMeta?.label}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
