"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";

interface MobileShellContextValue {
  setHideMobileNav: (hide: boolean) => void;
}

const MobileShellContext = createContext<MobileShellContextValue>({
  setHideMobileNav: () => {},
});

export function useMobileShell() {
  return useContext(MobileShellContext);
}

// Auth-gated dashboard shell. Extracted from the layout so the layout
// itself can stay a server component and export metadata (noindex) —
// client components can't export Next's metadata object.

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isInboxRoute = pathname?.startsWith("/inbox") ?? false;
  const t = useTranslations("DashboardShell");

  // Sidebar drawer state — only used on mobile/tablet (<lg). On lg+ the sidebar is
  // always visible and this stays at `false` (ignored by the component).
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hideMobileNav, setHideMobileNav] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  // Mobile-only Deep Refresh prompt when a newer Vercel deployment goes live.
  const initialBuildRef = useRef<string | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [refreshingApp, setRefreshingApp] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isMobileOrPwa =
      window.matchMedia("(max-width: 767px)").matches ||
      window.matchMedia("(display-mode: standalone)").matches;
    if (!isMobileOrPwa) return;

    let cancelled = false;
    const checkVersion = async () => {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        const buildId = data.buildId;
        if (!buildId || buildId === "local" || cancelled) return;
        if (!initialBuildRef.current) {
          initialBuildRef.current = buildId;
        } else if (initialBuildRef.current !== buildId) {
          setUpdateAvailable(true);
        }
      } catch {
        // ignore transient offline errors
      }
    };

    void checkVersion();
    const interval = window.setInterval(checkVersion, 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void checkVersion();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const handleMobileDeepRefresh = useCallback(async () => {
    setRefreshingApp(true);
    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
    } catch {
      // fallback to hard reload
    }
    window.location.reload();
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <MobileShellContext.Provider value={{ setHideMobileNav }}>
      <div className="flex h-dvh overflow-hidden bg-background">
        {/* Reports this tab's online/away presence once we know a user is
            signed in. Headless — renders nothing. */}
        <PresenceHeartbeat />
        {/* Desktop alerts for new customer messages (opt-in via Settings →
            Your profile). Headless — renders nothing. */}
        <BrowserNotificationsListener />
        <Sidebar open={sidebarOpen} onClose={closeSidebar} />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Header
            onOpenSidebar={() => setSidebarOpen(true)}
            hiddenOnMobile={isInboxRoute && hideMobileNav}
          />
          {/* Thinner horizontal padding on mobile so cards have room to breathe;
              bottom clearance prevents MobileBottomNav from overlapping CTAs. */}
          <main
            className={
              isInboxRoute
                ? "flex-1 overflow-hidden p-0"
                : hideMobileNav
                  ? "flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain p-3 sm:p-6"
                  : "flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain p-3 pb-20 sm:p-6 md:pb-6"
            }
          >
            {/* Above every page: writes are being rejected and here's why.
                Renders nothing unless the account/role failed to resolve. */}
            <AccountAccessAlert />
            <div className="animate-page-in h-full">{children}</div>
          </main>
          <MobileBottomNav
            onOpenMenu={() => setSidebarOpen(true)}
            hidden={hideMobileNav}
          />
          {updateAvailable && (
            <div
              role="status"
              className="fixed inset-x-3 bottom-16 z-50 flex items-center justify-between gap-2 rounded-2xl border border-primary/35 bg-popover/95 px-3.5 py-2.5 text-xs shadow-2xl ring-1 ring-border/80 backdrop-blur-xl animate-in fade-in-0 slide-in-from-bottom-3 md:hidden"
            >
              <div className="min-w-0">
                <p className="font-semibold text-foreground">New app update ready</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  Tap Deep Refresh to load the latest version
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={refreshingApp}
                  onClick={() => void handleMobileDeepRefresh()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm active:scale-95 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingApp ? "animate-spin" : ""}`} />
                  {refreshingApp ? "Updating…" : "Deep Refresh"}
                </button>
                <button
                  type="button"
                  aria-label="Dismiss update"
                  onClick={() => setUpdateAvailable(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </MobileShellContext.Provider>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <DashboardShellInner>{children}</DashboardShellInner>
    </AuthProvider>
  );
}
