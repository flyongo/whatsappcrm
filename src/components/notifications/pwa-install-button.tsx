'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const noopSubscribe = () => () => {};

function subscribeStandalone(onChange: () => void): () => void {
  const mql = window.matchMedia('(display-mode: standalone)');
  mql.addEventListener('change', onChange);
  window.addEventListener('appinstalled', onChange);
  return () => {
    mql.removeEventListener('change', onChange);
    window.removeEventListener('appinstalled', onChange);
  };
}

function getStandaloneSnapshot(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
  );
}

function getIosSnapshot(): boolean {
  const ua = window.navigator.userAgent || '';
  return /iPad|iPhone|iPod/i.test(ua) && !('MSStream' in window);
}

/**
 * Registers the PWA Service Worker (`/sw.js`) and surfaces a 1-click
 * "Install App" button on Desktop Chrome/Edge, Android Chrome, and iOS Safari.
 */
export function PwaInstallButton({ compact = false }: { compact?: boolean }) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installedNow, setInstalledNow] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const isStandalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    () => false,
  );
  const isIos = useSyncExternalStore(
    noopSubscribe,
    getIosSnapshot,
    () => false,
  );
  const isInstalled = isStandalone || installedNow;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalledNow(true);
      setDeferredPrompt(null);
      toast.success('App installed! Open it anytime in one click from your desktop or home screen.');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (isInstalled) return null;
  if (!deferredPrompt && !isIos) return null;

  const handleInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return;
    }
    if (isIos) {
      setIosGuideOpen(true);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleInstall()}
        className={
          compact
            ? 'h-8 gap-1.5 px-2.5 text-xs border-primary/30 text-primary hover:bg-primary/10'
            : 'gap-1.5 border-primary/30 text-primary hover:bg-primary/10'
        }
        title="Install CRM as a desktop or mobile app for 1-click launch & native notifications"
      >
        <Download className="h-3.5 w-3.5" />
        <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
      </Button>

      <Dialog open={iosGuideOpen} onOpenChange={setIosGuideOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Smartphone className="h-4 w-4 text-primary" />
              Install CRM App on iPhone / iPad
            </DialogTitle>
            <DialogDescription className="text-xs">
              Install as an iOS Web App to get 1-click Home Screen launch and native iOS WhatsApp-style notifications.
            </DialogDescription>
          </DialogHeader>
          <ol className="space-y-2.5 text-xs text-foreground py-2">
            <li className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                1
              </span>
              <span>
                Tap the <Share className="mx-1 inline h-3.5 w-3.5 text-primary" /> <strong>Share</strong> button in Safari&apos;s toolbar.
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                2
              </span>
              <span>
                Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                3
              </span>
              <span>
                Open the app from your Home Screen and enable notifications in <strong>Settings → Inbox</strong>.
              </span>
            </li>
          </ol>
        </DialogContent>
      </Dialog>
    </>
  );
}
