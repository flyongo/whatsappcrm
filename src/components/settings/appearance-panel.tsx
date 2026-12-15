"use client";

import { useState } from "react";
import { Check, Moon, Palette, Sparkles, SunMoon, Sun, Wand2 } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MODES,
  THEMES,
  buildCustomThemeVars,
  type AccountBrandTheme,
  type Mode,
  type ThemeId,
} from "@/lib/themes";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { SettingsPanelHead } from "./settings-panel-head";

/**
 * Appearance panel — light/dark mode + accent-color picker.
 *
 * Two independent controls: a mode toggle (light / dark) and the
 * accent grid. Either applies + persists immediately. No save button:
 * each change is a single attribute swap on <html>, there's nothing
 * to roll back.
 *
 * Persistence: localStorage only (device-scoped). The boot script in
 * layout.tsx replays both choices before first paint on subsequent
 * loads.
 */
export function AppearancePanel() {
  const { theme, setTheme, mode, setMode } = useTheme();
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
          // Skip transparent, near-white, and near-black background pixels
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
    <section className="max-w-3xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title={t("title")}
        description={t("description")}
      />

      <div className="space-y-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <SunMoon className="size-4 text-muted-foreground" />
          {t("mode")}
        </h3>

        <div
          role="radiogroup"
          aria-label={t("colorMode")}
          className="grid max-w-md grid-cols-2 gap-3"
        >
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
