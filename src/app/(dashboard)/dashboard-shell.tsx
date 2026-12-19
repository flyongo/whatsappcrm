"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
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
      <div className="flex h-dvh overflow-hidden bg-transparent">
        {/* Reports this tab's online/away presence once we know a user is
            signed in. Headless — renders nothing. */}
        <PresenceHeartbeat />
        {/* Desktop alerts for new customer messages (opt-in via Settings →
            Your profile). Headless — renders nothing. */}
        <BrowserNotificationsListener />
        <Sidebar open={sidebarOpen} onClose={closeSidebar} />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Header onOpenSidebar={() => setSidebarOpen(true)} />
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
