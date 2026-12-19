"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  CheckSquare,
  GitBranch,
  LayoutDashboard,
  Menu,
  MessageSquare,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTotalUnread } from "@/hooks/use-total-unread";

interface MobileBottomNavProps {
  onOpenMenu: () => void;
  hidden?: boolean;
}

/**
 * Compact 5-item bottom navigation bar for phones (<768px).
 * Gives employees 1-tap access to the core daily surfaces (Dashboard,
 * Inbox, Pipelines, Tasks) plus the full Sidebar drawer ("More") while
 * respecting iOS home-indicator safe areas. Automatically hidden when
 * viewing an active Inbox thread so the message composer has full room.
 */
export function MobileBottomNav({
  onOpenMenu,
  hidden = false,
}: MobileBottomNavProps) {
  const pathname = usePathname();
  const t = useTranslations("Sidebar");
  const totalUnread = useTotalUnread();

  if (hidden) return null;

  const items = [
    { href: "/dashboard", label: t("dashboard"), icon: LayoutDashboard },
    { href: "/inbox", label: t("inbox"), icon: MessageSquare, badge: totalUnread },
    { href: "/pipelines", label: t("pipelines"), icon: GitBranch },
    { href: "/tasks", label: t("tasks"), icon: CheckSquare },
  ];

  return (
    <nav
      aria-label={t("primaryNav")}
      className="flex shrink-0 items-center justify-around border-t border-border/80 bg-card/90 px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active =
          pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "relative flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium transition-all duration-150 active:scale-95",
              active
                ? "bg-primary/10 text-primary font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <div className="relative">
              <Icon className="h-5 w-5" />
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ff6045] px-1 text-[9px] font-bold text-white shadow-xs">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              )}
            </div>
            <span className="max-w-[60px] truncate">{item.label}</span>
            {active && (
              <span className="absolute top-0.5 h-0.5 w-6 rounded-full bg-primary" aria-hidden="true" />
            )}
          </Link>
        );
      })}

      <button
        type="button"
        onClick={onOpenMenu}
        aria-label={t("primaryNav")}
        className="flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium text-muted-foreground transition-all duration-150 hover:bg-muted/60 hover:text-foreground active:scale-95"
      >
        <Menu className="h-5 w-5" />
        <span>All</span>
      </button>
    </nav>
  );
}
