"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { LogOut, Menu, Settings as SettingsIcon, User } from "lucide-react";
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
import { ModeToggle } from "@/components/layout/mode-toggle";
import { AvailabilitySelector } from "@/components/presence/availability-selector";
import { AiAssistantDrawer } from "@/components/layout/ai-assistant-drawer";
import { CommandPalette } from "@/components/layout/command-palette";
import { PwaInstallButton } from "@/components/notifications/pwa-install-button";

const pageTitles: Record<string, string> = {
  "/dashboard": "dashboard",
  "/inbox": "inbox",
  "/catalogue": "catalogue",
  "/notifications": "notifications",
  "/contacts": "contacts",
  "/pipelines": "pipelines",
  "/travel": "travelDesk",
  "/commerce": "commerce",
  "/forms": "forms",
  "/tasks": "tasks",
  "/broadcasts": "broadcasts",
  "/templates": "templates",
  "/ads": "adsManager",
  "/channels": "channels",
  "/analytics": "analytics",
  "/automations": "automations",
  "/flows": "sidebar:flows",
  "/agents": "sidebar:aiAgents",
  "/settings": "settings",
};

function getPageTitleKey(pathname: string): string {
  if (pageTitles[pathname]) return pageTitles[pathname];
  const match = Object.entries(pageTitles).find(([path]) =>
    pathname.startsWith(path),
  );
  return match ? match[1] : "dashboard";
}

interface HeaderProps {
  /** Wired to the shell's drawer state. Used only on mobile — the
   *  hamburger button is hidden on lg+. */
  onOpenSidebar?: () => void;
  /** Hide on mobile (<md) when a full-screen mobile thread header is active. */
  hiddenOnMobile?: boolean;
}

import { useTranslations } from "next-intl";

export function Header({ onOpenSidebar, hiddenOnMobile = false }: HeaderProps) {
  const t = useTranslations("Header");
  const tSidebar = useTranslations("Sidebar");
  const pathname = usePathname();
  const { profile, signOut } = useAuth();
  const titleKey = getPageTitleKey(pathname);
  const resolvedTitle = titleKey.startsWith("sidebar:")
    ? tSidebar(titleKey.slice("sidebar:".length))
    : t(titleKey as string);

  const initial =
    profile?.full_name?.charAt(0)?.toUpperCase() ??
    profile?.email?.charAt(0)?.toUpperCase() ??
    "U";

  return (
    <header className={`sticky top-0 z-30 h-14 shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-card/85 px-4 shadow-2xs backdrop-blur-xl lg:px-6 ${hiddenOnMobile ? "hidden md:flex" : "flex"}`}>
      <div className="flex min-w-0 items-center gap-2">
        {/* Hamburger — mobile/tablet only. 44×44 hit target per Apple HIG. */}
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label={t("openMenu")}
          className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground transition-all duration-150 hover:bg-muted hover:text-foreground active:scale-95 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="truncate text-base font-bold tracking-tight text-foreground sm:text-lg">
          {resolvedTitle}
        </h1>
      </div>

      <div className="flex items-center gap-1 sm:gap-2">
        <CommandPalette />
        <PwaInstallButton compact />
        <AvailabilitySelector />
        <AiAssistantDrawer />
        <div className="hidden sm:block">
          <ModeToggle />
        </div>

        <DropdownMenu>
        <DropdownMenuTrigger
          className="flex items-center gap-2 rounded-xl px-1 py-1 transition-all duration-150 hover:bg-muted/70 focus:bg-muted/70 focus:outline-none active:scale-95 data-popup-open:bg-muted/70 sm:gap-3 sm:pl-1 sm:pr-3"
          aria-label={t("openAccountMenu")}
        >
          <Avatar className="size-8">
            {profile?.avatar_url ? (
              <AvatarImage
                src={profile.avatar_url}
                alt={profile.full_name ?? t("defaultAvatar")}
              />
            ) : null}
            <AvatarFallback className="bg-primary/10 text-sm font-medium text-primary">
              {initial}
            </AvatarFallback>
          </Avatar>
          <span className="hidden text-sm font-medium text-foreground sm:inline">
            {profile?.full_name ?? t("defaultUser")}
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={6}
          className="min-w-56 bg-popover text-popover-foreground ring-border"
        >
          <div className="px-2 py-1.5">
            <p className="truncate text-sm font-medium text-foreground">
              {profile?.full_name ?? t("defaultUser")}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {profile?.email ?? ""}
            </p>
          </div>
          <DropdownMenuSeparator className="bg-border" />
          <DropdownMenuItem
            render={
              <Link
                href="/settings?tab=profile"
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
                className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
              />
            }
          >
            <SettingsIcon className="size-4" />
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
      </div>
    </header>
  );
}
