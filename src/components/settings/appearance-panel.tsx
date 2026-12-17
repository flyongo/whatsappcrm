'use client';
import { useState } from "react";
import { Check, Gauge, LayoutGrid, MessageSquare, Moon, Palette, RotateCcw, Sparkles, SunMoon, Sun, Type, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  CHAT_WALLPAPERS,
  MODES,
  THEMES,
  UI_DENSITIES,
  UI_FONT_SCALES,
  UI_RADII,
  buildCustomThemeVars,
  type AccountBrandTheme,
  type Mode,
  type ThemeId,
} from "@/lib/themes";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { SettingsPanelHead } from "./settings-panel-head";

/**
 * Appearance panel — light/dark mode + accent-color picker + chat density options.
 *
 * Features:
 * - Adaptive theming (WhatsApp dark palette + custom accents).
 * - Chat Density (Compact / Comfortable modes).
 * - Custom tag preview.
 */

export function AppearancePanel() {
  const {
    theme,
    setTheme,
    mode,
    setMode,
    wallpaper,
    setWallpaper,
    radius,
    setRadius,
    fontScale,
    setFontScale,
    density,
    setDensity,
    reducedMotion,
    setReducedMotion,
  } = useTheme();
  const { canEditSettings, logoUrl, brandTheme, refreshProfile } = useAuth();
  const t = useTranslations("Settings.appearance");
  const [customHex, setCustomHex] = useState<string>(
    brandTheme?.preset === "custom" && brandTheme.customColor
      ? brandTheme.customColor
      : "#00A884",
  );
  const [savingBrand, setSavingBrand] = useState(false);

  const applyCustomVarsPreview = (hex: string | null) => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const keys = [
      "--primary",
      "--primary-foreground",
      "--primary-hover",
      "--primary-soft",
      "--primary-soft-2", 
      "--ring",
      "--chart-1",
      "--sidebar-primary",
      "--sidebar-primary-foreground",
      "--sidebar-ring",
    ];
    for (const k of keys) root.style.removeProperty(k);
    if (hex) {
      const vars = buildCustomThemeVars(hex);
      for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    }
  };

  const saveWorkspaceBrand = async (next: AccountBrandTheme | null) => {
    setSavingBrand(true);
    try {
      const res = await fetch("/api/account/workspace-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_theme: next }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(err?.error ?? "Failed to update workspace brand theme");
        return;
      }
      if (next?.preset === "custom" && next.customColor) {
        applyCustomVarsPreview(next.customColor);
      } else if (next && next.preset !== "custom") {
        applyCustomVarsPreview(null);
        setTheme(next.preset);
      } else {
        applyCustomVarsPreview(null);
        setTheme("whatsapp");
      }
      await refreshProfile();
      toast.success("Workspace brand color updated for your team");
    } catch {
      toast.error("Failed to update workspace brand theme");
    } finally {
      setSavingBrand(false);
    }
  };

  const handleMatchLogoColor = () => {
    if (!logoUrl) {
      toast.error("Upload a WhatsApp Business logo first");
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        ctx.drawImage(img, 0, 0, 24, 24);
        const { data } = ctx.getImageData(0, 0, 24, 24);
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          if (a < 180) continue;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          if (max > 240 && min > 230) continue;
          if (max < 20) continue;
          const sat = max === 0 ? 0 : (max - min) / max;
          const weight = sat > 0.2 ? 3 : 1;
          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          count += weight;
        }
        if (count === 0) {
          toast.info("Logo is mostly neutral — pick a custom brand color below");
          return;
        }
        const toHex = (n: number) =>
          Math.max(0, Math.min(255, Math.round(n / count)))
            .toString(16)
            .padStart(2, "0");
        const hex = `#${toHex(rSum)}${toHex(gSum)}${toHex(bSum)}`;
        setCustomHex(hex);
        applyCustomVarsPreview(hex);
        void saveWorkspaceBrand({ preset: "custom", customColor: hex });
      } catch {
        toast.info("Logo host blocks automatic color reading — pick your logo color below");
      }
    };
    img.onerror = () => {
      toast.info("Logo host blocks automatic color reading — pick your logo color below");
    };
    img.src = logoUrl;
  };

  return (
    <section className="max-w-5xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title={t("title")}
        description={t("description")}
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              applyCustomVarsPreview(null);
              setMode("light");
              setTheme("whatsapp");
              setWallpaper("classic");
              setRadius("rounded");
              setFontScale("default");
              setDensity("comfortable");
              toast.success("Reset to clean WhatsApp Business defaults");
            }}
          >
            <RotateCcw className="mr-1.5 size-3.5" />
            Reset Defaults
          </Button>
        }
      />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <div className="min-w-0">
          <div className="space-y-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <SunMoon className="size-4 text-muted-foreground" />
              {t("mode")}
            </h3>
            <div
              role="radiogroup"
              aria-label={t("colorMode")}
              className="grid max-w-md grid-cols-2 gap-3">
              {MODES.map((m) => (
                <ModeCard
                  key={m}
                  mode={m}
                  isActive={m === mode}
                  onPick={() => setMode(m)}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Chat Density Options */}
        <div className="mt-6 space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <LayoutGrid className="size-4 text-muted-foreground" />
            Chat Density
          </h3>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-foreground">Compact</span>
            <Switch checked={density === "compact"} onCheckedChange={() => setDensity("compact")} />
            <span className="text-sm text-muted-foreground">Comfortable</span>
            <Switch checked={density === "comfortable"} onCheckedChange={() => setDensity("comfortable")} />
          </div>
          <p className="text-xs text-muted-foreground mt-1">Use Compact for data-heavy threads and Comfortable for reduced visual clutter.</p>
        </div>

        <div className="mt-8 space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Palette className="size-4 text-muted-foreground" />
            {t("accentColor")}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {THEMES.map((tObj) => (
              <ThemeCard
                key={tObj.id}
                id={tObj.id}
                name={t(`themes.${tObj.id}.name`)}
                tagline={t(`themes.${tObj.id}.tagline`)}
                swatch={tObj.swatch}
                isActive={tObj.id === theme && brandTheme?.preset !== "custom"}
                onPick={() => {
                  applyCustomVarsPreview(null);
                  setTheme(tObj.id);
                }}
              />
            ))}
          </div>
        </div>

        {/* Chat Wallpaper Picker */}
        <div className="mt-8 space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <MessageSquare className="size-4 text-muted-foreground" />
            Inbox Chat Background
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {CHAT_WALLPAPERS.map((wp) => {
              const active = wallpaper === wp.id;
              const previewColor = mode === "dark" ? wp.darkSwatch : wp.swatch;
              return (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() => setWallpaper(wp.id)}
                  className={cn(
                    "flex flex-col gap-2 rounded-lg border bg-card p-3 text-left transition-all",
                    active
                      ? "border-primary/60 ring-2 ring-primary/40"
                      : "border-border hover:bg-muted/40",
                  )}
                >
                  <span
                    className="h-9 w-full rounded-md border border-black/10 dark:border-white/10"
                    style={{ backgroundColor: previewColor }}
                  />
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-medium text-foreground">
                      {wp.name}
                    </span>
                    {active && <Check className="size-3.5 shrink-0 text-primary" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Corner Radius, Font Scale and Motion */}
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <LayoutGrid className="size-4 text-muted-foreground" />
              Card &amp; Button Corner Style
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {UI_RADII.map((r) => {
                const active = radius === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRadius(r)}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg border bg-card px-2.5 py-2 text-xs font-semibold capitalize text-foreground transition-all",
                      active
                        ? "border-primary/60 bg-primary/5 ring-2 ring-primary/35 text-primary"
                        : "border-border hover:bg-muted/40",
                    )}
                  >
                    {active && <Check className="size-3 shrink-0 text-primary" />}
                    <span className="truncate">{r}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Type className="size-4 text-muted-foreground" />
              Text Size &amp; Readability
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {UI_FONT_SCALES.map((fs) => {
                const active = fontScale === fs;
                return (
                  <button
                    key={fs}
                    type="button"
                    onClick={() => setFontScale(fs)}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg border bg-card px-2.5 py-2 text-xs font-semibold capitalize text-foreground transition-all",
                      active
                        ? "border-primary/60 bg-primary/5 ring-2 ring-primary/35 text-primary"
                        : "border-border hover:bg-muted/40",
                    )}
                  >
                    {active && <Check className="size-3 shrink-0 text-primary" />}
                    <span className="truncate">{fs}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Gauge className="size-4 text-muted-foreground" />
              Workspace Density
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {UI_DENSITIES.map((d) => {
                const active = density === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDensity(d)}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg border bg-card px-2.5 py-2 text-xs font-semibold capitalize text-foreground transition-all",
                      active
                        ? "border-primary/60 bg-primary/5 ring-2 ring-primary/35 text-primary"
                        : "border-border hover:bg-muted/40",
                    )}
                  >
                    {active && <Check className="size-3 shrink-0 text-primary" />}
                    <span className="truncate">{d}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
            <div>
              <p className="text-xs font-semibold text-foreground">Reduced Motion</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Disable UI animations &amp; transitions for faster feel</p>
            </div>
            <Switch checked={reducedMotion} onCheckedChange={setReducedMotion} />
          </div>
        </div>

        {canEditSettings ? (
          <div className="mt-8 rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Sparkles className="size-4 text-primary" />
                  Workspace Brand Color (All Teammates)
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Set a default brand accent for everyone in this business — use WhatsApp Green, match your uploaded logo, or pick any custom color.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={savingBrand}
                  onClick={() => void saveWorkspaceBrand({ preset: "whatsapp" })}
                >
                  WhatsApp Default
                </Button>
                {logoUrl ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={savingBrand}
                    onClick={handleMatchLogoColor}
                  >
                    <Wand2 className="mr-1.5 size-3.5" />
                    Match Logo Color
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="color"
                aria-label="Pick custom brand color"
                value={/^#[0-9a-fA-F]{6}$/.test(customHex) ? customHex : "#00A884"}
                onChange={(e) => {
                  setCustomHex(e.target.value);
                  applyCustomVarsPreview(e.target.value);
                }}
                className="h-9 w-12 cursor-pointer rounded border border-border bg-transparent p-0.5"
              />
              <Input
                value={customHex}
                onChange={(e) => setCustomHex(e.target.value)}
                placeholder="#00A884"
                className="w-32 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                disabled={savingBrand || !/^#[0-9a-fA-F]{6}$/.test(customHex.trim())}
                onClick={() =>
                  void saveWorkspaceBrand({
                    preset: "custom",
                    customColor: customHex.trim(),
                  })
                }
              >
                {savingBrand ? "Saving…" : "Save for Team"}
              </Button>
            </div>
          </div>
        ) : null}
        
        {/* Sticky Live Multi-Surface Preview + Tag Preview */}
        <aside className="xl:sticky xl:top-6 space-y-3">
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b border-border bg-muted/40 px-3.5 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Live Preview
              </span>
              <span className="text-[10px] font-medium text-muted-foreground capitalize">
                {mode} · {theme}
              </span>
            </div>
            <div className="grid grid-cols-[96px_1fr]">
              <div className="flex flex-col gap-1 border-r border-sidebar-border bg-sidebar p-2 text-[11px] text-sidebar-foreground">
                <div className="rounded-md bg-sidebar-primary px-2 py-1 font-semibold text-sidebar-primary-foreground">
                  Inbox
                </div>
                <div className="rounded-md px-2 py-1 text-muted-foreground">Dashboard</div>
                <div className="rounded-md px-2 py-1 text-muted-foreground">Contacts</div>
                <div className="rounded-md px-2 py-1 text-muted-foreground">Broadcasts</div>
              </div>
              <div
                className="flex flex-col justify-between gap-2 p-3"
                style={{ backgroundColor: "var(--wa-wallpaper, #eae6df)" }}
              >
                <div className="max-w-[88%] self-start rounded-xl rounded-tl-xs bg-[var(--wa-incoming,#ffffff)] px-2.5 py-1.5 text-[11px] text-[var(--wa-incoming-foreground,#111b21)] shadow-xs">
                  Hi! Share today&apos;s rates?
                </div>
                <div className="max-w-[88%] self-end rounded-xl rounded-tr-xs bg-[var(--wa-outgoing,#d9fdd3)] px-2.5 py-1.5 text-[11px] text-[var(--wa-outgoing-foreground,#111b21)] shadow-xs">
                  Sending updated quote! ✓✓
                </div>
                {/* Custom Tags Preview */}
                <div className="flex gap-2 mt-2">
                  <div className="relative px-1.5 py-0.5 rounded-full bg-primary text-white text-[10px] font-semibold">
                    Hot Lead</div>
                  <div className="relative px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground text-[10px] font-semibold">
                    Payment Pending</div>
                </div>
              </div>
            </div>
            <div className="border-t border-border bg-muted/20 px-3.5 py-2 text-[11px] text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5 capitalize">
              <span>Wallpaper: <strong className="text-foreground">{wallpaper}</strong></span>
              <span>·</span>
              <span>Corner: <strong className="text-foreground">{radius}</strong></span>
              <span>·</span>
              <span>Density: <strong className="text-foreground">{density}</strong></span>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
function ModeCard({
  mode,
  isActive,
  onPick,
}: {
  mode: Mode;
  isActive: boolean;
  onPick: () => void;
}) {
  const t = useTranslations("Settings.appearance");
  const isLight = mode === "light";
  const Icon = isLight ? Sun : Moon;
  return (
    <button
      type="button"
      role="radio"
      onClick={onPick}
      aria-checked={isActive}
      aria-label={t("useMode", { mode: t(`modes.${mode}`) })}
      className={cn(
        "flex items-center gap-3 rounded-lg border bg-card p-4 text-left transition-colors",
        isActive
          ? "border-primary/60 ring-2 ring-primary/40"
          : "border-border hover:border-border hover:bg-muted/40",
      )}
    >
      <span
        aria-hidden
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground"
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="flex-1 text-sm font-semibold capitalize text-foreground">
        {t(`modes.${mode}`)}
      </span>
      {isActive && (
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
          <Check className="h-3 w-3" />
          {t("active")}
        </span>
      )}
    </button>
  );
}

function ThemeCard({
  id,
  name,
  tagline,
  swatch,
  isActive,
  onPick,
}: {
  id: ThemeId;
  name: string;
  tagline: string;
  swatch: string;
  isActive: boolean;
  onPick: () => void;
}) {
  const t = useTranslations("Settings.appearance");
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={isActive}
      aria-label={t("useTheme", { name })}
      className={cn(
        "flex flex-col gap-3 rounded-lg border bg-card p-4 text-left transition-colors",
        isActive
          ? "border-primary/60 ring-2 ring-primary/40"
          : "border-border hover:border-border hover:bg-muted/40",
      )}
    >
      <div className="flex items-center justify-between">
        <span
          aria-hidden
          className="h-8 w-8 shrink-0 rounded-full"
          style={{
            background: swatch,
            boxShadow: "inset 0 0 0 1px oklch(1 0 0 / 0.15)",
          }}
        />
        {isActive && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
            <Check className="h-3 w-3" />
            {t("active")}
          </span>
        )}
      </div>
      <div>
        <div className="text-sm font-semibold text-foreground">{name}</div>
        <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {tagline}
        </div>
      </div>
      <div
        className="mt-1 flex h-2 overflow-hidden rounded-full"
        aria-hidden
      >
        <span className="flex-1" style={{ background: swatch }} />
        <span className="w-3 bg-muted-foreground/60" />
        <span className="w-3 bg-muted" />
        <span className="w-3 bg-card" />
      </div>
      <span className="sr-only">{t("themeId", { id })}</span>
    </button>
  );
}
