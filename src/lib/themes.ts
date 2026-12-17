/**
 * Single source of truth for the color-theme catalog.
 *
 * The CSS variables themselves live in `src/app/globals.css` under
 * `html[data-theme="..."]` blocks — that file is the one we paste
 * theme tokens into. This module only carries the metadata the UI
 * (settings picker, no-flash boot script) needs.
 *
 * Adding a new theme is a two-step change:
 *   1. Append the new `html[data-theme="<id>"]` block in globals.css
 *      with every token from an existing theme (use violet as the
 *      shape reference).
 *   2. Add an entry below. The order here drives the picker grid.
 */

export const THEME_IDS = [
  "flyongo",
  "whatsapp",
  "violet",
  "emerald",
  "cobalt",
  "amber",
  "rose",
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = "flyongo";
export const DEFAULT_NON_FLYONGO_THEME: ThemeId = "whatsapp";

export interface AccountBrandTheme {
  preset: ThemeId | "custom";
  customColor?: string | null;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeBrandTheme(raw: unknown): AccountBrandTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { preset?: unknown; customColor?: unknown };
  if (obj.preset === "custom" && typeof obj.customColor === "string" && HEX_COLOR_RE.test(obj.customColor.trim())) {
    return { preset: "custom", customColor: obj.customColor.trim().toLowerCase() };
  }
  if (isThemeId(obj.preset)) {
    return { preset: obj.preset, customColor: null };
  }
  return null;
}

/**
 * Computes accessible CSS custom properties for a custom hex brand color
 * so owners can match their uploaded logo or pick any color.
 */
export function buildCustomThemeVars(hex: string): Record<string, string> {
  const clean = HEX_COLOR_RE.test(hex.trim()) ? hex.trim() : "#00A884";
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  // Relative luminance (WCAG) to pick readable foreground text
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const fg = lum > 0.62 ? "#111b21" : "#ffffff";
  return {
    "--primary": clean,
    "--primary-foreground": fg,
    "--primary-hover": `color-mix(in srgb, ${clean} 88%, #000000)`,
    "--primary-soft": `rgba(${r}, ${g}, ${b}, 0.12)`,
    "--primary-soft-2": `rgba(${r}, ${g}, ${b}, 0.22)`,
    "--ring": clean,
    "--chart-1": clean,
    "--sidebar-primary": clean,
    "--sidebar-primary-foreground": fg,
    "--sidebar-ring": clean,
  };
}

export const STORAGE_KEY = "wacrm.theme";

/**
 * MODE — the light/dark dimension, orthogonal to the accent theme.
 *
 * The CSS variables live in `src/app/globals.css` under
 * `html[data-mode="..."]` blocks (neutral surfaces only). Applied
 * at runtime via `document.documentElement.dataset.mode`. Dark is
 * the historical default and stays the app's identity; light is the
 * opt-in eye-strain-friendly alternative.
 *
 * Persisted under its own localStorage key so it composes freely
 * with the accent choice (you can run Violet-light or Violet-dark).
 */
export const MODES = ["light", "dark"] as const;

export type Mode = (typeof MODES)[number];

export const DEFAULT_MODE: Mode = "light";

export const MODE_STORAGE_KEY = "wacrm.mode";

export function isMode(value: unknown): value is Mode {
  return (
    typeof value === "string" && (MODES as ReadonlyArray<string>).includes(value)
  );
}

export const CHAT_WALLPAPERS = [
  { id: "classic", name: "WhatsApp Classic", swatch: "#efeae2", darkSwatch: "#0b141a" },
  { id: "mint", name: "Fresh Mint", swatch: "#e8f5ef", darkSwatch: "#0a1f1a" },
  { id: "slate", name: "Clean Slate", swatch: "#eef2f6", darkSwatch: "#0f172a" },
  { id: "indigo", name: "Royal Indigo", swatch: "#f3f0ff", darkSwatch: "#151126" },
  { id: "midnight", name: "Midnight Pro", swatch: "#0b141a", darkSwatch: "#0b141a" },
] as const;

export type ChatWallpaperId = (typeof CHAT_WALLPAPERS)[number]["id"];
export const DEFAULT_WALLPAPER: ChatWallpaperId = "classic";
export const WALLPAPER_STORAGE_KEY = "wacrm.wallpaper";

export function isWallpaperId(value: unknown): value is ChatWallpaperId {
  return (
    typeof value === "string" &&
    CHAT_WALLPAPERS.some((w) => w.id === value)
  );
}

export const UI_RADII = ["sharp", "rounded", "soft"] as const;
export type UiRadius = (typeof UI_RADII)[number];
export const DEFAULT_RADIUS: UiRadius = "rounded";
export const RADIUS_STORAGE_KEY = "wacrm.radius";

export function isUiRadius(value: unknown): value is UiRadius {
  return (
    typeof value === "string" && (UI_RADII as ReadonlyArray<string>).includes(value)
  );
}

export const UI_FONT_SCALES = ["compact", "default", "large"] as const;
export type UiFontScale = (typeof UI_FONT_SCALES)[number];
export const DEFAULT_FONT_SCALE: UiFontScale = "default";
export const FONT_SCALE_STORAGE_KEY = "wacrm.fontScale";

export function isUiFontScale(value: unknown): value is UiFontScale {
  return (
    typeof value === "string" && (UI_FONT_SCALES as ReadonlyArray<string>).includes(value)
  );
}

export const UI_DENSITIES = ["compact", "comfortable", "spacious"] as const;
export type UiDensity = (typeof UI_DENSITIES)[number];
export const DEFAULT_DENSITY: UiDensity = "comfortable";
export const DENSITY_STORAGE_KEY = "wacrm.density";

export function isUiDensity(value: unknown): value is UiDensity {
  return (
    typeof value === "string" && (UI_DENSITIES as ReadonlyArray<string>).includes(value)
  );
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  /**
   * Static swatch color for the picker chip. Hard-coded so the boot
   * script / picker cards don't need a getComputedStyle round trip
   * before the page settles. Must mirror `--primary` of the same
   * theme in globals.css.
   */
  swatch: string;
}

export const THEMES: ReadonlyArray<ThemeMeta> = [
  {
    id: "flyongo",
    name: "FLYONGO Indigo",
    tagline: "Signature royal indigo (#290DAD) paired with FLYONGO coral (#FF6045).",
    swatch: "#290DAD",
  },
  {
    id: "whatsapp",
    name: "WhatsApp Business",
    tagline: "Crisp WhatsApp emerald (#00A884) with clean neutral workspace surfaces.",
    swatch: "#00A884",
  },
  {
    id: "violet",
    name: "Violet",
    tagline: "The default — confident, slightly playful.",
    swatch: "oklch(0.526 0.247 293)",
  },
  {
    id: "emerald",
    name: "Emerald",
    tagline: "Growth-coded, nods at messaging without copying WhatsApp green.",
    swatch: "oklch(0.62 0.16 162)",
  },
  {
    id: "cobalt",
    name: "Cobalt",
    tagline: "Clean B2B-SaaS blue — calm and product-y.",
    swatch: "oklch(0.585 0.2 254)",
  },
  {
    id: "amber",
    name: "Amber",
    tagline: "Warm and friendly — feels good for SMB teams.",
    swatch: "oklch(0.745 0.16 65)",
  },
  {
    id: "rose",
    name: "Rose",
    tagline: "Bold and modern — D2C, creator-economy, lifestyle.",
    swatch: "oklch(0.645 0.22 16)",
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return (
    typeof value === "string" &&
    (THEME_IDS as ReadonlyArray<string>).includes(value)
  );
}
