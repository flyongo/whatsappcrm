"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { useTotalUnread } from "@/hooks/use-total-unread";
import {
  isNotifySoundEnabled,
  playMessageChime,
  startCallRingtone,
  stopCallRingtone,
} from "@/lib/notifications/sound";
import { subscribeDeviceToWebPush } from "@/lib/notifications/push-client";
import {
  dismissHeadsUpCall,
  emitHeadsUpNotification,
} from "@/components/notifications/heads-up-notification-center";
import type { Message } from "@/types";

async function showOsNotification(
  title: string,
  options: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
    data?: { url?: string };
  },
  onFallbackClick?: () => void,
) {
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (reg && "showNotification" in reg) {
        await reg.showNotification(title, options);
        return;
      }
    } catch {
      // Fall through to window.Notification
    }
  }
  const notification = new Notification(title, options);
  notification.onclick = () => {
    window.focus();
    onFallbackClick?.();
    notification.close();
  };
}
import {
  DEFAULT_NOTIFICATION_LABELS,
  buildNotificationContent,
  conversationHref,
  getNotificationPermission,
  pickContactDisplayName,
  readBrowserNotifyPref,
  shouldNotifyForMessage,
  subscribeBrowserNotifyPref,
  viewedConversationFromLocation,
  type NotificationLabels,
} from "@/lib/notifications/browser-notify";

const serverSnapshot = () => false;

/**
 * The device-scoped "browser notifications" opt-in, kept in sync with
 * localStorage across this tab (settings toggle) and other tabs.
 */
export function useBrowserNotifyPref(): boolean {
  return useSyncExternalStore(
    subscribeBrowserNotifyPref,
    readBrowserNotifyPref,
    serverSnapshot,
  );
}

/**
 * Desktop notifications for new inbound customer messages. Mount ONCE
 * per signed-in dashboard tab (the dashboard shell does this via
 * <BrowserNotificationsListener />) so alerts fire on any page.
 *
 * Listens for realtime INSERTs on `messages` — RLS scopes the stream to
 * the caller's account, same as useTotalUnread / useRealtime. Only
 * live events are considered: there is no initial fetch, so an existing
 * backlog never produces a burst of alerts on page load.
 *
 * Own channel name so it coexists with the inbox page's subscription
 * and the sidebar's unread counters.
 *
 * Fires only while a dashboard tab is open — there is no service worker
 * or Web Push here, so a closed browser stays quiet.
 */
export function useBrowserNotifications(): void {
  const enabled = useBrowserNotifyPref();
  const router = useRouter();
  const t = useTranslations("Settings.browserNotifications.labels");

  // Translated labels, read inside the async Realtime callback. Kept in
  // a ref (assigned in an effect, not during render) so a locale change
  // doesn't tear down and re-open the channel.
  const labelsRef = useRef<NotificationLabels>(DEFAULT_NOTIFICATION_LABELS);
  useEffect(() => {
    labelsRef.current = {
      fallbackTitle: t("fallbackTitle"),
      image: t("image"),
      audio: t("audio"),
      video: t("video"),
      document: t("document"),
      location: t("location"),
      template: t("template"),
    };
  });

  // Message ids already handled, for replay dedupe. Survives re-renders,
  // pruned by shouldNotifyForMessage.
  const seenRef = useRef<Map<string, number>>(new Map());

  const totalUnread = useTotalUnread();

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (totalUnread > 0) {
      void nav.setAppBadge?.(totalUnread)?.catch(() => undefined);
    } else {
      void nav.clearAppBadge?.()?.catch(() => undefined);
    }
  }, [totalUnread]);

  useEffect(() => {
    if (!enabled) return;

    // Register & sync this device's PushSubscription when OS permission is granted.
    if (getNotificationPermission() === "granted") {
      void subscribeDeviceToWebPush(isNotifySoundEnabled());
    }

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "WACRM_PUSH_ALERT") {
        if (event.data.isCall) startCallRingtone();
        else playMessageChime();
        if (event.data.title) {
          emitHeadsUpNotification({
            id: `sw-${Date.now()}`,
            title: event.data.title,
            body: event.data.body || "",
            url: event.data.url || "/inbox",
            isCall: Boolean(event.data.isCall),
          });
        }
      }
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    const supabase = createClient();
    let cancelled = false;

    const notify = async (msg: Message) => {
      // One small select to put the contact's name in the title. A
      // failure here just means the generic fallback title.
      const { data } = await supabase
        .from("conversations")
        .select("contact:contacts(name, wa_username, phone)")
        .eq("id", msg.conversation_id)
        .maybeSingle();
      if (cancelled) return;

      const contact = (data as {
        contact?: { name?: string | null; wa_username?: string | null; phone?: string | null } | null;
      } | null)?.contact;
      const { title, body } = buildNotificationContent(
        msg,
        pickContactDisplayName(contact),
        labelsRef.current,
      );

      try {
        playMessageChime();
        emitHeadsUpNotification({
          id: msg.id,
          title,
          body,
          url: conversationHref(msg.conversation_id),
          conversationId: msg.conversation_id,
        });
        if (getNotificationPermission() === "granted") {
          await showOsNotification(
            title,
            {
              body,
              // One alert per conversation: a second message from the same
              // customer replaces the first instead of stacking.
              tag: msg.conversation_id,
              icon: "/icons/icon-any-192.png",
              badge: "/icons/icon-any-192.png",
              renotify: true,
              vibrate: [140, 60, 140],
              data: { url: conversationHref(msg.conversation_id) },
            },
            () => router.push(conversationHref(msg.conversation_id)),
          );
        }
      } catch (err) {
        // Some browsers throw from the constructor (e.g. Android Chrome
        // requires a service worker). Non-fatal.
        console.error("[useBrowserNotifications] failed to show:", err);
      }
    };

    const channel = supabase
      .channel("browser-notifications")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (payload) => {
          const msg = payload.new as Message;
          const shouldNotify = shouldNotifyForMessage(msg, {
            documentVisible: document.visibilityState === "visible",
            viewingConversationId: viewedConversationFromLocation(
              window.location.pathname,
              window.location.search,
            ),
            seen: seenRef.current,
          });
          if (!shouldNotify) return;
          void notify(msg);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "whatsapp_calls" },
        (payload) => {
          const call = (payload.new ?? null) as {
            id?: string;
            conversation_id?: string | null;
            direction?: string;
            status?: string;
            from_number?: string | null;
          } | null;
          if (!call || call.direction !== "inbound") return;
          if (call.status === "ringing") {
            startCallRingtone();
            const caller = call.from_number || "WhatsApp Caller";
            const url = call.conversation_id
              ? conversationHref(call.conversation_id)
              : "/inbox";
            const toastId = `wa-call-${call.id ?? caller}`;
            emitHeadsUpNotification({
              id: toastId,
              title: caller,
              body: `${caller} is calling on WhatsApp`,
              url,
              conversationId: call.conversation_id ?? undefined,
              isCall: true,
            });
            if (getNotificationPermission() === "granted") {
              void showOsNotification(
                "Incoming WhatsApp Call",
                {
                  body: `${caller} is calling on WhatsApp`,
                  tag: toastId,
                  icon: "/icons/icon-any-192.png",
                  badge: "/icons/icon-any-192.png",
                  requireInteraction: true,
                  renotify: true,
                  vibrate: [300, 150, 300, 150, 300],
                  data: { url },
                },
                () => {
                  stopCallRingtone();
                  router.push(url);
                },
              ).catch((err) =>
                console.error(
                  "[useBrowserNotifications] call notify failed:",
                  err,
                ),
              );
            }
          } else if (
            call.status === "ended" ||
            call.status === "rejected" ||
            call.status === "missed" ||
            call.status === "accepted" ||
            call.status === "terminated"
          ) {
            stopCallRingtone();
            dismissHeadsUpCall(call.id ? `wa-call-${call.id}` : undefined);
            if (call.id) toast.dismiss(`wa-call-${call.id}`);
          }
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      stopCallRingtone();
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
      supabase.removeChannel(channel);
    };
  }, [enabled, router]);
}
