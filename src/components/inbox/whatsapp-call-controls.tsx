"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { WhatsAppCall } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Mic, MicOff, PhoneCall, PhoneIncoming, PhoneOff, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

interface WhatsAppCallControlsProps {
  accountId: string;
  conversationId: string;
  contactId: string;
  contactPhone: string;
  contactName: string;
  canCall: boolean;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

async function waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    }, 2500);
    function check() {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      }
    }
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export function WhatsAppCallButton({
  conversationId,
  contactId,
  contactPhone,
  contactName,
  canCall,
}: {
  conversationId: string;
  contactId: string;
  contactPhone: string;
  contactName: string;
  canCall: boolean;
}) {
  const t = useTranslations("Inbox.calling");
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [permStatus, setPermStatus] = useState<string>("unknown");
  const [busy, setBusy] = useState(false);

  const checkPermissions = async () => {
    setOpen(true);
    setChecking(true);
    try {
      const cleanDigits = contactPhone.replace(/\D/g, "");
      const res = await fetch(
        `/api/whatsapp/calls/permissions?user_wa_id=${encodeURIComponent(cleanDigits)}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Permission check failed");
      setPermStatus(data.status || "unknown");
    } catch (err) {
      setPermStatus("unknown");
      toast.error(err instanceof Error ? err.message : "Could not verify call permissions");
    } finally {
      setChecking(false);
    }
  };

  const handleRequestPermission = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/whatsapp/calls/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: contactPhone,
          conversation_id: conversationId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send request");
      setPermStatus("pending");
      toast.success(t("permissionSent"));
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send call permission request");
    } finally {
      setBusy(false);
    }
  };

  const handleStartCall = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      toast.error(t("webrtcUnsupported"));
      return;
    }
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc);

      const sdp = pc.localDescription?.sdp;
      if (!sdp) throw new Error("Failed to build WebRTC SDP offer");

      const res = await fetch("/api/whatsapp/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "connect",
          to: contactPhone,
          contact_id: contactId,
          conversation_id: conversationId,
          sdp,
        }),
      });
      const data = await res.json();
      pc.close();
      stream.getTracks().forEach((tr) => tr.stop());
      if (!res.ok) throw new Error(data.error || "Failed to start WhatsApp call");
      toast.success(t("outboundInitiated"));
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Call failed");
    } finally {
      setBusy(false);
    }
  };

  if (!canCall || !contactPhone) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => void checkPermissions()}
        title={t("callTooltip")}
        aria-label={t("callTooltip")}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-emerald-400"
      >
        <PhoneCall className="h-3.5 w-3.5" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("dialogTitle", { name: contactName })}</DialogTitle>
            <DialogDescription>{t("dialogDesc")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-sm">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
              <span className="text-muted-foreground">{t("permissionLabel")}</span>
              {checking ? (
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
              ) : (
                <Badge
                  variant="outline"
                  className={
                    permStatus === "granted"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  }
                >
                  {permStatus}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{t("permissionExplain")}</p>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || checking}
              onClick={() => void handleRequestPermission()}
            >
              <ShieldCheck className="mr-1.5 h-4 w-4" />
              {t("requestPermissionButton")}
            </Button>
            <Button
              type="button"
              disabled={busy || checking || permStatus !== "granted"}
              onClick={() => void handleStartCall()}
            >
              {busy ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <PhoneCall className="mr-1.5 h-4 w-4" />
              )}
              {t("startVoiceCall")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function WhatsAppCallBanner({
  accountId,
  conversationId,
  canCall,
}: Pick<WhatsAppCallControlsProps, "accountId" | "conversationId" | "canCall">) {
  const t = useTranslations("Inbox.calling");
  const [activeCall, setActiveCall] = useState<WhatsAppCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [busy, setBusy] = useState(false);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const cleanupRtc = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setMuted(false);
  }, []);

  useEffect(() => {
    if (!accountId || !conversationId) return;
    const supabase = createClient();

    const loadActive = async () => {
      const { data } = await supabase
        .from("whatsapp_calls")
        .select("*")
        .eq("conversation_id", conversationId)
        .in("status", ["ringing", "pre_accepted", "connected"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      setActiveCall((data as WhatsAppCall | null) ?? null);
    };

    void loadActive();

    const channel = supabase
      .channel(`wa-calls:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "whatsapp_calls",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as WhatsAppCall | undefined;
          if (!row) return;
          if (row.status === "ringing" || row.status === "pre_accepted" || row.status === "connected") {
            setActiveCall(row);
          } else {
            cleanupRtc();
            setActiveCall(null);
          }
        },
      )
      .subscribe();

    return () => {
      cleanupRtc();
      void supabase.removeChannel(channel);
    };
  }, [accountId, conversationId, cleanupRtc]);

  const handleAnswer = async () => {
    if (!activeCall?.offer_sdp) {
      toast.error(t("missingOfferSdp"));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      toast.error(t("webrtcUnsupported"));
      return;
    }
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;

      stream.getTracks().forEach((tr) => pc.addTrack(tr, stream));
      pc.ontrack = (evt) => {
        if (audioRef.current && evt.streams[0]) {
          audioRef.current.srcObject = evt.streams[0];
          void audioRef.current.play().catch(() => {});
        }
      };

      await pc.setRemoteDescription({ type: "offer", sdp: activeCall.offer_sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceGathering(pc);

      const sdp = pc.localDescription?.sdp;
      if (!sdp) throw new Error("Failed to generate WebRTC SDP answer");

      await fetch("/api/whatsapp/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pre_accept",
          call_id: activeCall.call_id,
          sdp,
        }),
      });

      const res = await fetch("/api/whatsapp/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "accept",
          call_id: activeCall.call_id,
          sdp,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to accept call");
      if (data.call) setActiveCall(data.call);
      toast.success(t("callConnected"));
    } catch (err) {
      cleanupRtc();
      toast.error(err instanceof Error ? err.message : "Failed to answer call");
    } finally {
      setBusy(false);
    }
  };

  const handleSignal = async (action: "reject" | "terminate") => {
    if (!activeCall) return;
    setBusy(true);
    try {
      await fetch("/api/whatsapp/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, call_id: activeCall.call_id }),
      });
      cleanupRtc();
      setActiveCall(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to end call");
    } finally {
      setBusy(false);
    }
  };

  const toggleMute = () => {
    const tracks = streamRef.current?.getAudioTracks() ?? [];
    const nextMuted = !muted;
    tracks.forEach((tr) => {
      tr.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  if (!activeCall || !canCall) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs">
      <audio ref={audioRef} autoPlay className="hidden" />
      <div className="flex items-center gap-2">
        <PhoneIncoming className="h-4 w-4 animate-pulse text-emerald-400" />
        <span className="font-medium text-foreground">
          {activeCall.status === "connected"
            ? t("inCallLabel")
            : t("incomingCallLabel", {
                number: activeCall.from_number || activeCall.to_number || "",
              })}
        </span>
        <Badge variant="outline" className="text-[10px]">
          {activeCall.status}
        </Badge>
      </div>
      <div className="flex items-center gap-1.5">
        {activeCall.status === "ringing" && activeCall.direction === "inbound" && (
          <>
            <Button
              type="button"
              size="sm"
              className="h-7 bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={busy}
              onClick={() => void handleAnswer()}
            >
              {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
              {t("answerButton")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 border-rose-500/40 text-rose-400"
              disabled={busy}
              onClick={() => void handleSignal("reject")}
            >
              {t("rejectButton")}
            </Button>
          </>
        )}
        {activeCall.status === "connected" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7"
            onClick={toggleMute}
          >
            {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          </Button>
        )}
        {(activeCall.status === "connected" ||
          activeCall.status === "pre_accepted" ||
          activeCall.direction === "outbound") && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 border-rose-500/40 text-rose-400"
            disabled={busy}
            onClick={() => void handleSignal("terminate")}
          >
            <PhoneOff className="mr-1 h-3.5 w-3.5" />
            {t("hangUpButton")}
          </Button>
        )}
      </div>
    </div>
  );
}
