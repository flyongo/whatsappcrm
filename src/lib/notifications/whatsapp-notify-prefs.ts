export type BannerMode = 'always' | 'open_only' | 'never';
export type BadgeMode = 'always' | 'never';
export type NotificationTone = 'default' | 'chime' | 'pop' | 'mute';

export interface WhatsAppNotifyPrefs {
  bannerMode: BannerMode;
  badgeMode: BadgeMode;
  messagesEnabled: boolean;
  reactionNotifications: boolean;
  messageTone: NotificationTone;
  callsEnabled: boolean;
  callsSoundEnabled: boolean;
  showPreviews: boolean;
  outgoingSoundEnabled: boolean;
}

const STORAGE_KEY = 'wacrm.wa_notify_prefs.v1';

export const DEFAULT_WA_NOTIFY_PREFS: WhatsAppNotifyPrefs = {
  bannerMode: 'always',
  badgeMode: 'always',
  messagesEnabled: true,
  reactionNotifications: false,
  messageTone: 'default',
  callsEnabled: true,
  callsSoundEnabled: true,
  showPreviews: true,
  outgoingSoundEnabled: false,
};

export function readWhatsAppNotifyPrefs(): WhatsAppNotifyPrefs {
  if (typeof window === 'undefined') return DEFAULT_WA_NOTIFY_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WA_NOTIFY_PREFS;
    return { ...DEFAULT_WA_NOTIFY_PREFS, ...(JSON.parse(raw) as Partial<WhatsAppNotifyPrefs>) };
  } catch {
    return DEFAULT_WA_NOTIFY_PREFS;
  }
}

export function writeWhatsAppNotifyPrefs(next: WhatsAppNotifyPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('wacrm:wa-notify-prefs', { detail: next }));
  } catch {
    // ignore quota errors
  }
}

export function syncTaskbarBadge(unreadCount: number, badgeMode: BadgeMode): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (badgeMode === 'never' || unreadCount <= 0) {
    void nav.clearAppBadge?.().catch(() => undefined);
    return;
  }
  void nav.setAppBadge?.(unreadCount).catch(() => undefined);
}
