"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { FlyongoLogo } from "@/components/brand/flyongo-logo";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import {
  BarChart3,
  Bell,
  Bot,
  CheckSquare,
  ChevronLeft,
  Crown,
  FileSpreadsheet,
  GitBranch,
  Layers,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Plane,
  Store,
  Radio,
  Settings,
  Shield,
  ShoppingBag,
  User,
  UserCog,
  Users,
  UsersRound,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";

// Per-role chip metadata used in the sidebar's account strip + the
// Members tab roster. Keeping this near both consumers in a single
// place avoids drift between the two surfaces — when a designer
// wants to recolour "agent" rows, this is the one diff.
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    // Amber: scarce, immutable, "the boss" — gets visual emphasis.
    className:
      "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    // Primary-tinted: significant but not as scarce as owner.
    className:
      "border-primary/40 bg-primary/10 text-primary",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    // Neutral slate: the operational default.
    className:
      "border-border bg-muted text-foreground",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    // Muted slate: read-only role; visually quieter than agent.
    className:
      "border-border bg-card text-muted-foreground",
  },
};
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavItem {
  href: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  /**
   * When true, the nav row renders a small "Beta" chip after the label.
   * Purely informational — doesn't affect routing or access.
   */
  beta?: boolean;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Core",
    items: [
      { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
      { href: "/inbox", labelKey: "inbox", icon: MessageSquare },
      { href: "/catalogue", labelKey: "catalogue", icon: Store },
      { href: "/notifications", labelKey: "notifications", icon: Bell },
    ],
  },
  {
    title: "CRM & Travel",
    items: [
      { href: "/contacts", labelKey: "contacts", icon: Users },
      { href: "/pipelines", labelKey: "pipelines", icon: GitBranch },
      { href: "/travel", labelKey: "travelDesk", icon: Plane },
      ...(process.env.NEXT_PUBLIC_ENABLE_META_TRAVEL_CATALOGS === "true"
        ? [{ href: "/travel-catalogs", labelKey: "travelCatalogs", icon: Layers }]
        : []),
      { href: "/commerce", labelKey: "commerce", icon: ShoppingBag },
      { href: "/tasks", labelKey: "tasks", icon: CheckSquare },
      { href: "/forms", labelKey: "forms", icon: FileSpreadsheet },
    ],
  },
  {
    title: "Marketing & Meta",
    items: [
      { href: "/broadcasts", labelKey: "broadcasts", icon: Radio },
      { href: "/ads", labelKey: "adsManager", icon: Megaphone },
      { href: "/channels", labelKey: "channels", icon: Layers },
      { href: "/analytics", labelKey: "analytics", icon: BarChart3 },
    ],
  },
  {
    title: "AI & Automation",
    items: [
      { href: "/agents", labelKey: "aiAgents", icon: Bot },
      { href: "/flows", labelKey: "flows", icon: Workflow, beta: true },
      { href: "/automations", labelKey: "automations", icon: Zap },
    ],
  },
];

const bottomNavItems = [
  { href: "/settings", labelKey: "settings", icon: Settings },
];

interface SidebarProps {
  /** Controlled on mobile by the Header's hamburger button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
}

import { useTranslations } from "next-intl";

export function Sidebar({ open = false, onClose }: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const {
    profile,
    profileLoading,
    account,
    accountRole,
    enabledModules,
    whatsappNumber,
    whatsappBusinessName,
    signOut,
  } = useAuth();
  const brandName = whatsappBusinessName || account?.name || "Your Business";
  const isFlyongoBrand = /\bflyongo\b/i.test(brandName);
  const totalUnread = useTotalUnread();
  const unreadNotifications = useUnreadNotifications();

  // Desktop collapsible state — persisted across reloads
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("sidebar-collapsed") === "true";
  });
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("sidebar-collapsed", String(next));
      return next;
    });
  };
  // Only surface the account-name strip when it actually carries
  // information. A solo user's personal account is named after them
  // (the 017 signup trigger seeds it from `full_name`), so showing it
  // here would just duplicate the user name in the footer below. Once
  // the account is renamed or the user joins a shared account, the
  // name diverges and the strip becomes meaningful — that's the signal
  // we gate on. Wait for the profile fetch to settle first, otherwise
  // the strip flashes in once the row resolves (a layout jump).
  const showAccountStrip =
    !profileLoading &&
    !!account?.name &&
    account.name !== profile?.full_name;

  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => {
    setLogoFailed(false);
  }, [account?.logo_url]);

  const brandInitials = (brandName || "CRM")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "C";

  // Close the drawer when route changes — users opened it to navigate,
  // so once they pick a destination the drawer should get out of the way.
  useEffect(() => {
    onClose?.();
    // Only pathname drives this — onClose identity doesn't need to re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Lock body scroll and allow Escape to close while the drawer is open on
  // mobile. No-ops on desktop because the sidebar isn't positioned there.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop — only exists on mobile and only when open. Clicking
          it closes the drawer. Hidden from lg+ since the sidebar is
          part of the main flex row there. */}
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 touch-none bg-black/40 backdrop-blur-sm transition-opacity lg:hidden",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          // Mobile: fixed drawer that slides in from the left.
          "fixed inset-y-0 left-0 z-40 flex h-dvh flex-col border-r border-sidebar-border bg-sidebar/95 backdrop-blur-xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
          "w-64 transition-transform duration-200 ease-out will-change-transform",
          open ? "translate-x-0" : "-translate-x-full",
          // Desktop: static, always visible — reset all the mobile framing.
          // Width transitions between collapsed (w-16) and expanded (w-64)
          "lg:static lg:z-0 lg:h-full lg:translate-x-0 lg:pt-0 lg:pb-0",
          "lg:transition-all lg:duration-300",
          collapsed ? "lg:w-16" : "lg:w-64",
        )}
        aria-label={t("primaryNav")}
      >
        {/* Logo row. On mobile we put a close button here; on desktop the
            close button is hidden since the sidebar is always-visible. */}
        <div className={cn(
          "flex h-16 shrink-0 items-center border-b border-border/80 bg-sidebar/80",
          collapsed ? "justify-center px-2" : "justify-between gap-2 px-3.5",
        )}>
          {profileLoading ? (
            <div className="flex items-center gap-2.5">
              <div className="h-10 w-10 animate-pulse rounded-xl bg-muted" />
              {!collapsed && (
                <div className="space-y-1.5">
                  <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
                  <div className="h-2.5 w-14 animate-pulse rounded bg-muted" />
                </div>
              )}
            </div>
          ) : account?.logo_url && !logoFailed ? (
            <Link href="/dashboard" className="group flex min-w-0 items-center gap-2.5" aria-label={brandName || t("title")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={account.logo_url}
                alt={brandName}
                onError={() => setLogoFailed(true)}
                className="h-10 w-10 shrink-0 rounded-xl bg-background object-cover ring-1 ring-border/80 shadow-sm transition-transform duration-200 group-hover:scale-105"
              />
              {!collapsed && (
                <div className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-[13px] font-bold tracking-tight text-foreground" title={brandName}>
                    {brandName}
                  </span>
                  <span className="mt-0.5 inline-flex w-fit items-center rounded-full bg-gradient-to-r from-primary/20 to-primary/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary ring-1 ring-primary/25">
                    CRM
                  </span>
                </div>
              )}
            </Link>
          ) : account?.name && isFlyongoBrand ? (
            <Link href="/dashboard" className="group flex items-center gap-2.5" aria-label={t("title")}>
              {collapsed ? (
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#FF6045] to-[#FF8A65] text-sm font-bold text-white shadow-sm">F</span>
              ) : (
                <div className="flex min-w-0 flex-col leading-tight">
                  <FlyongoLogo wordmarkWidth={96} showCompactMark />
                  <span className="mt-0.5 inline-flex w-fit items-center rounded-full bg-[#FF6045]/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#FF6045] ring-1 ring-[#FF6045]/25">
                    CRM
                  </span>
                </div>
              )}
            </Link>
          ) : (
            <Link
              href="/settings?tab=whatsapp"
              className="group flex min-w-0 items-center gap-2.5"
              title="Sync WhatsApp Business profile logo from Meta"
              aria-label={`${brandName} — Workspace`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/70 text-xs font-bold tracking-tight text-primary-foreground shadow-sm transition-transform duration-200 group-hover:scale-105">
                {brandInitials}
              </span>
              {!collapsed && (
                <div className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-[13px] font-bold tracking-tight text-foreground" title={brandName}>
                    {brandName}
                  </span>
                  <span className="mt-0.5 inline-flex w-fit items-center rounded-full bg-gradient-to-r from-primary/20 to-primary/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary ring-1 ring-primary/25">
                    CRM
                  </span>
                </div>
              )}
            </Link>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeMenu")}
            className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-1">
              {collapsed ? (
                <div className="mx-auto my-1 h-px w-8 bg-sidebar-border/60" />
              ) : (
                <p className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/75">
                  {section.title}
                </p>
              )}
              <ul className="flex flex-col gap-0.5">
                {section.items
                  .filter((item) => {
                    if (item.href === "/travel") return enabledModules.travel_desk;
                    if (item.href === "/travel-catalogs") return enabledModules.travel_catalogs;
                    if (item.href === "/commerce") return enabledModules.commerce;
                    if (item.href === "/ads") return enabledModules.ads;
                    return true;
                  })
                  .map((item) => {
                  const isActive =
                    pathname === item.href ||
                    (item.href !== "/dashboard" && pathname.startsWith(item.href));

                  const showUnreadDot =
                    item.href === "/inbox" && totalUnread > 0 && !isActive;

                  const showNotificationBadge =
                    item.href === "/notifications" && unreadNotifications > 0;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed ? t(item.labelKey as string) : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150",
                          collapsed && "justify-center px-2",
                          isActive
                            ? "bg-gradient-to-r from-primary/15 via-primary/10 to-transparent text-primary shadow-2xs ring-1 ring-primary/20"
                            : "text-muted-foreground hover:translate-x-0.5 hover:bg-sidebar-accent/80 hover:text-foreground",
                        )}
                      >
                        <item.icon className="h-4 w-4 shrink-0" />
                        {!collapsed && (
                          <>
                            <span className="flex-1 truncate">{t(item.labelKey as string)}</span>
                            {item.beta && (
                              <span
                                aria-label={t("beta")}
                                className="rounded-full border border-[#FF6045]/40 bg-[#FF6045]/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#FF6045]"
                              >
                                {t("beta")}
                              </span>
                            )}
                          </>
                        )}
                        {showUnreadDot && (
                          <span
                            aria-label={t("unreadConversations", { count: totalUnread })}
                            className={cn("relative flex h-2 w-2", collapsed && "absolute top-1 right-1")}
                          >
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ff6045] opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#ff6045]" />
                          </span>
                        )}
                        {showNotificationBadge && !collapsed && (
                          <span
                            aria-label={t("unreadNotifications", { count: unreadNotifications })}
                            className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ff6045] px-1 text-[10px] font-semibold text-white shadow-xs"
                          >
                            {unreadNotifications > 9 ? "9+" : unreadNotifications}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="my-2 border-t border-sidebar-border/80" />

          <ul className="flex flex-col gap-1">
            {bottomNavItems.map((item) => {
              const isActive = pathname.startsWith(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors lg:py-2",
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <item.icon className="h-4 w-4" />
                    {t(item.labelKey as string)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* User section */}
        <div className="shrink-0 border-t border-border p-3">
          {!profileLoading ? (
            <Link
              href="/settings?tab=whatsapp"
              className="mb-2 flex items-center gap-2 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title={whatsappNumber ? `Linked WhatsApp: ${whatsappNumber}` : "Connect WhatsApp number"}
            >
              <Phone className="size-3.5 shrink-0 text-emerald-500" />
              <span className="truncate font-medium">
                {whatsappNumber ? whatsappNumber : "No WhatsApp linked"}
              </span>
            </Link>
          ) : null}
          {/* Account name display — surfaced only when the account
              name differs from the user's own name (see
              `showAccountStrip`). For a default solo account the two
              match, so we hide it to avoid duplicating the user name
              below; for renamed or shared accounts it tells the user
              which account they're acting in. */}
          {showAccountStrip && account?.name ? (
            <div className="mb-2 flex items-center gap-2 px-3 text-xs text-muted-foreground">
              <UsersRound className="size-3.5 shrink-0" />
              {/* `title=` exposes the full name on hover when it
                  gets truncated (long account names + narrow
                  sidebars). Cheap a11y win. */}
              <span className="truncate" title={account.name}>
                {account.name}
              </span>
              {accountRole ? (
                // Always render the chip — owners used to be
                // invisible here, which made them indistinguishable
                // from admins at a glance. Now everyone sees their
                // role (with a colour cue) regardless of tier.
                (() => {
                  const meta = ROLE_CHIP[accountRole];
                  const Icon = meta.icon;
                  return (
                    <span
                      className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${meta.className}`}
                    >
                      <Icon className="size-3" />
                      {t(meta.labelKey as string)}
                    </span>
                  );
                })()
              ) : null}
            </div>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted/60 focus:bg-muted/60 focus:outline-none data-popup-open:bg-muted/60">
              <Avatar className="size-8 shrink-0">
                {profile?.avatar_url ? (
                  <AvatarImage
                    src={profile.avatar_url}
                    alt={profile.full_name ?? t("defaultAvatar")}
                  />
                ) : null}
                <AvatarFallback className="bg-primary/10 text-sm font-medium text-primary">
                  {profile?.full_name?.charAt(0)?.toUpperCase() ??
                    profile?.email?.charAt(0)?.toUpperCase() ??
                    "U"}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {profile?.full_name ?? t("defaultUser")}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {profile?.email ?? ""}
                </p>
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="top"
              sideOffset={6}
              className="min-w-56 bg-popover text-popover-foreground ring-border"
            >
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=profile"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <User className="size-4" />
                {t("menuProfile")}
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=whatsapp"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <Settings className="size-4" />
                {t("menuSettings")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem
                onClick={signOut}
                className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
              >
                <LogOut className="size-4" />
                {t("menuSignOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Collapse toggle button — desktop only */}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? t("expandSidebar") : t("collapseSidebar")}
            className={cn(
              "hidden h-9 w-full items-center rounded-lg border border-border/70 bg-background/70 px-2.5 text-xs font-medium text-muted-foreground shadow-xs transition-all duration-200 hover:border-border hover:bg-muted hover:text-foreground lg:flex",
              collapsed ? "justify-center" : "justify-between",
            )}
            title={collapsed ? t("expandSidebar") : t("collapseSidebar")}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" />
            ) : (
              <>
                <span>Collapse</span>
                <PanelLeftClose className="h-4 w-4 shrink-0" />
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
