'use client';

import { useState, useSyncExternalStore } from 'react';
import { Bell, BellRing, CircleAlert, Loader2, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useBrowserNotifyPref } from '@/hooks/use-browser-notifications';
import {
  DEFAULT_WA_NOTIFY_PREFS,
  readWhatsAppNotifyPrefs,
  writeWhatsAppNotifyPrefs,
  type WhatsAppNotifyPrefs,
} from '@/lib/notifications/whatsapp-notify-prefs';
import { PwaInstallButton } from '@/components/notifications/pwa-install-button';
import {
  isNotifySoundEnabled,
  playMessageChime,
  setNotifySoundEnabled,
} from '@/lib/notifications/sound';
import {
  subscribeDeviceToWebPush,
  syncWebPushSoundPref,
  unsubscribeDeviceFromWebPush,
} from '@/lib/notifications/push-client';
import {
  BROWSER_NOTIFY_CHANGE_EVENT,
  getNotificationPermission,
  writeBrowserNotifyPref,
  type BrowserNotifyPermission,
} from '@/lib/notifications/browser-notify';

// `Notification.permission` has no change event of its own. Re-read it
// whenever the tab regains focus (the user may have flipped the site
// setting in the browser UI) and whenever our own preference changes
// (right after requestPermission resolves).
function subscribePermission(onChange: () => void): () => void {
  window.addEventListener('focus', onChange);
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener(BROWSER_NOTIFY_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('focus', onChange);
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener(BROWSER_NOTIFY_CHANGE_EVENT, onChange);
  };
}

const serverPermission = (): BrowserNotifyPermission => 'unsupported';

/**
 * "Browser notifications" card — device-scoped opt-in for desktop
 * alerts about new customer messages (issue #516). Persistence is
 * localStorage; the browser's own permission grant is the real gate,
 * so the switch reads as off whenever that grant is missing.
 */
export function BrowserNotificationsCard({ className }: { className?: string }) {
  const t = useTranslations('Settings.browserNotifications');
  const [waPrefs, setWaPrefs] = useState<WhatsAppNotifyPrefs>(() =>
    typeof window !== 'undefined' ? readWhatsAppNotifyPrefs() : DEFAULT_WA_NOTIFY_PREFS,
  );
  function updateWaPrefs(patch: Partial<WhatsAppNotifyPrefs>) {
    const next = { ...waPrefs, ...patch };
    setWaPrefs(next);
    writeWhatsAppNotifyPrefs(next);
  }
  const enabled = useBrowserNotifyPref();
  const permission = useSyncExternalStore(
    subscribePermission,
    getNotificationPermission,
    serverPermission,
  );
  const [requesting, setRequesting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() =>
    isNotifySoundEnabled(),
  );

  const supported = permission !== 'unsupported';
  const checked = enabled && permission === 'granted';

  const onToggle = async (next: boolean) => {
    if (!next) {
      writeBrowserNotifyPref(false);
      void unsubscribeDeviceFromWebPush();
      return;
    }
    if (permission === 'granted') {
      writeBrowserNotifyPref(true);
      const res = await subscribeDeviceToWebPush(soundEnabled);
      if (res.ok) {
        toast.success('Background push enabled for this device');
      }
      return;
    }
    if (permission === 'denied') {
      toast.error(t('statusDenied'), { description: t('deniedHint') });
      return;
    }
    setRequesting(true);
    try {
      const result = await Notification.requestPermission();
      // Also dispatches the change event, which refreshes `permission`.
      writeBrowserNotifyPref(result === 'granted');
      if (result === 'granted') {
        const res = await subscribeDeviceToWebPush(soundEnabled);
        if (res.ok) {
          toast.success('Background push enabled — alerts work even when closed');
        }
      } else if (result === 'denied') {
        toast.error(t('permissionDeniedToast'), { description: t('deniedHint') });
      }
    } finally {
      setRequesting(false);
    }
  };

  const sendTest = async () => {
    playMessageChime();
    try {
      const options: NotificationOptions & {
        vibrate?: number[];
        data?: { url?: string };
      } = {
        body: t('testBody'),
        icon: '/icons/icon-any-192.png',
        badge: '/icons/icon-any-192.png',
        tag: 'wacrm-test-notification',
        vibrate: [140, 60, 140],
        data: { url: '/inbox' },
      };
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        await navigator.serviceWorker.register('/sw.js').catch(() => undefined);
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
        if (reg && 'showNotification' in reg) {
          await reg.showNotification(t('testTitle'), options);
          return;
        }
      }
      new Notification(t('testTitle'), options);
    } catch {
      toast.error(t('unsupported'));
    }
    // Also fire a real server-side Web Push test if subscribed
    void fetch('/api/notifications/push-subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ test: true }),
    }).catch(() => undefined);
  };

  const statusKey =
    permission === 'granted'
      ? 'statusGranted'
      : permission === 'denied'
        ? 'statusDenied'
        : 'statusDefault';

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Bell className="size-4 text-muted-foreground" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!supported ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleAlert className="size-4 shrink-0" />
            {t('unsupported')}
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {t('toggleLabel')}
                </p>
                <p className="text-xs text-muted-foreground">{t('toggleDesc')}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {requesting && (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                )}
                <Switch
                  checked={checked}
                  onCheckedChange={(next) => void onToggle(next)}
                  disabled={requesting || permission === 'denied'}
                  aria-label={t('toggleLabel')}
                />
              </div>
            </div>

            <p className="text-xs text-muted-foreground">{t(statusKey)}</p>

            {permission === 'denied' && (
              <p className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{t('deniedHint')}</span>
              </p>
            )}

            <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <Volume2 className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    Message chime &amp; call ringtone
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Play WhatsApp-style sound alerts for new messages and incoming calls.
                  </p>
                </div>
              </div>
              <Switch
                checked={soundEnabled}
                onCheckedChange={(next) => {
                  setSoundEnabled(next);
                  setNotifySoundEnabled(next);
                  void syncWebPushSoundPref(next);
                  if (next) playMessageChime();
                }}
                aria-label="Toggle notification sound and call ringtone"
              />
            </div>

            {checked && (
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                Background Web Push active — works even when the browser is closed on Desktop, Android, and iOS Home Screen app.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void sendTest()}
                disabled={!checked}
              >
                <BellRing className="size-4" />
                {t('sendTest')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => playMessageChime()}
              >
                <Volume2 className="size-4" />
                Test WhatsApp Sound
              </Button>
              <PwaInstallButton />
            </div>

            {/* WhatsApp-Native Notification Controls */}
            <div className="space-y-3 rounded-xl border border-border/70 bg-muted/15 p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                WhatsApp App Notification Controls
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">Show notification banner</span>
                  <select
                    className="rounded border border-border bg-background px-2 py-1 text-xs"
                    value={waPrefs.bannerMode}
                    onChange={(e) =>
                      updateWaPrefs({ bannerMode: e.target.value as WhatsAppNotifyPrefs['bannerMode'] })
                    }
                  >
                    <option value="always">Always</option>
                    <option value="open_only">Only when app is open</option>
                    <option value="never">Never</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">Taskbar notification badge</span>
                  <select
                    className="rounded border border-border bg-background px-2 py-1 text-xs"
                    value={waPrefs.badgeMode}
                    onChange={(e) =>
                      updateWaPrefs({ badgeMode: e.target.value as WhatsAppNotifyPrefs['badgeMode'] })
                    }
                  >
                    <option value="always">Always</option>
                    <option value="never">Never</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">Message tone</span>
                  <select
                    className="rounded border border-border bg-background px-2 py-1 text-xs"
                    value={waPrefs.messageTone}
                    onChange={(e) => {
                      const tone = e.target.value as WhatsAppNotifyPrefs['messageTone'];
                      updateWaPrefs({ messageTone: tone });
                      if (tone !== 'mute') playMessageChime();
                    }}
                  >
                    <option value="default">Default (WhatsApp)</option>
                    <option value="chime">Chime</option>
                    <option value="pop">Pop</option>
                    <option value="mute">Mute</option>
                  </select>
                </label>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">Show message previews</span>
                  <Switch
                    checked={waPrefs.showPreviews}
                    onCheckedChange={(v) => updateWaPrefs({ showPreviews: v })}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">Incoming calls alerts &amp; ringtone</span>
                  <Switch
                    checked={waPrefs.callsEnabled && waPrefs.callsSoundEnabled}
                    onCheckedChange={(v) =>
                      updateWaPrefs({ callsEnabled: v, callsSoundEnabled: v })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs">
                  <span className="font-medium text-foreground">Reaction notifications</span>
                  <Switch
                    checked={waPrefs.reactionNotifications}
                    onCheckedChange={(v) => updateWaPrefs({ reactionNotifications: v })}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs sm:col-span-2">
                  <span className="font-medium text-foreground">Play sound for outgoing messages</span>
                  <Switch
                    checked={waPrefs.outgoingSoundEnabled}
                    onCheckedChange={(v) => updateWaPrefs({ outgoingSoundEnabled: v })}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
