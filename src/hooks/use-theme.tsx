"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_DENSITY,
  DEFAULT_FONT_SCALE,
  DEFAULT_MODE,
  DEFAULT_RADIUS,
  DEFAULT_THEME,
  DEFAULT_WALLPAPER,
  DENSITY_STORAGE_KEY,
  FONT_SCALE_STORAGE_KEY,
  MODE_STORAGE_KEY,
  RADIUS_STORAGE_KEY,
  STORAGE_KEY,
  WALLPAPER_STORAGE_KEY,
  isMode,
  isThemeId,
  isUiDensity,
  isUiFontScale,
  isUiRadius,
  isWallpaperId,
  type ChatWallpaperId,
  type Mode,
  type ThemeId,
  type UiDensity,
  type UiFontScale,
  type UiRadius,
} from "@/lib/themes";

/**
 * ThemeProvider — wraps the whole app, owns the two theming axes:
 *   • `theme` — the accent color (`data-theme` on <html>)
 *   • `mode`  — light / dark (`data-mode` on <html>)
 * The two are independent, so any accent renders in either mode.
 *
 * The boot script in `src/app/layout.tsx` has already applied both
 * `data-theme` and `data-mode` before React hydrates, so by the time
 * this Provider mounts the page is already painted correctly. We just
 * read what's there and keep it in sync going forward.
 *
 * Persistence is localStorage only (device-scoped). A future
 * follow-up could mirror to `profiles.preferences` for cross-device
 * sync, but a per-device choice is also defensible — your phone may
 * deserve a different theme than your laptop.
 */

interface ThemeContextValue {
  theme: ThemeId;
  setTheme: (next: ThemeId) => void;
  mode: Mode;
  setMode: (next: Mode) => void;
  toggleMode: () => void;
  wallpaper: ChatWallpaperId;
  setWallpaper: (next: ChatWallpaperId) => void;
  radius: UiRadius;
  setRadius: (next: UiRadius) => void;
  fontScale: UiFontScale;
  setFontScale: (next: UiFontScale) => void;
  density: UiDensity;
  setDensity: (next: UiDensity) => void;
  reducedMotion: boolean;
  setReducedMotion: (next: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeId {
  if (typeof window === "undefined") return DEFAULT_THEME;
  // Whatever the boot script applied is the truth. Fall back to
  // localStorage / default if for some reason the attribute is missing
  // (e.g. someone bypassed the boot script in a custom layout).
  const fromAttr = document.documentElement.dataset.theme;
  if (isThemeId(fromAttr)) return fromAttr;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isThemeId(stored)) return stored;
  } catch {
    // localStorage can throw in private-browsing / sandboxed contexts.
  }
  return DEFAULT_THEME;
}

function readInitialMode(): Mode {
  if (typeof window === "undefined") return DEFAULT_MODE;
  const fromAttr = document.documentElement.dataset.mode;
  if (isMode(fromAttr)) return fromAttr;
  try {
    const stored = localStorage.getItem(MODE_STORAGE_KEY);
    if (isMode(stored)) return stored;
  } catch {
    // localStorage can throw in private-browsing / sandboxed contexts.
  }
  return DEFAULT_MODE;
}

function readInitialWallpaper(): ChatWallpaperId {
  if (typeof window === "undefined") return DEFAULT_WALLPAPER;
  const fromAttr = document.documentElement.dataset.wallpaper;
  if (isWallpaperId(fromAttr)) return fromAttr;
  try {
    const stored = localStorage.getItem(WALLPAPER_STORAGE_KEY);
    if (isWallpaperId(stored)) return stored;
  } catch {
    // ignore
  }
  return DEFAULT_WALLPAPER;
}

function readInitialRadius(): UiRadius {
  if (typeof window === "undefined") return DEFAULT_RADIUS;
  const fromAttr = document.documentElement.dataset.radius;
  if (isUiRadius(fromAttr)) return fromAttr;
  try {
    const stored = localStorage.getItem(RADIUS_STORAGE_KEY);
    if (isUiRadius(stored)) return stored;
  } catch {
    // ignore
  }
  return DEFAULT_RADIUS;
}

function readInitialFontScale(): UiFontScale {
  if (typeof window === "undefined") return DEFAULT_FONT_SCALE;
  try {
    const stored = localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    if (isUiFontScale(stored)) return stored;
  } catch {
    // ignore
  }
  return DEFAULT_FONT_SCALE;
}

function readInitialDensity(): UiDensity {
  if (typeof window === "undefined") return DEFAULT_DENSITY;
  try {
    const stored = localStorage.getItem(DENSITY_STORAGE_KEY);
    if (isUiDensity(stored)) return stored;
  } catch {
    // ignore
  }
  return DEFAULT_DENSITY;
}

function readInitialReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem("wacrm.reducedMotion") === "true";
  } catch {
    return false;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(readInitialTheme);
  const [mode, setModeState] = useState<Mode>(readInitialMode);
  const [wallpaper, setWallpaperState] = useState<ChatWallpaperId>(readInitialWallpaper);
  const [radius, setRadiusState] = useState<UiRadius>(readInitialRadius);
  const [fontScale, setFontScaleState] = useState<UiFontScale>(readInitialFontScale);
  const [density, setDensityState] = useState<UiDensity>(readInitialDensity);
  const [reducedMotion, setReducedMotionState] = useState<boolean>(readInitialReducedMotion);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.wallpaper = wallpaper;
    document.documentElement.dataset.radius = radius;
    document.documentElement.dataset.fontSize = fontScale;
    document.documentElement.dataset.density = density;
    document.documentElement.dataset.motion = reducedMotion ? "reduced" : "smooth";
  }, [wallpaper, radius, fontScale, density, reducedMotion]);

  const setTheme = useCallback((next: ThemeId) => {
    setThemeState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = next;
    }
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Same private-browsing edge case as above; the in-memory state
      // still updates so the current tab works for the session.
    }
  }, []);

  const setMode = useCallback((next: Mode) => {
    setModeState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.mode = next;
    }
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      // Same private-browsing edge case as above.
    }
  }, []);

  const toggleMode = useCallback(() => {
    setMode(mode === "dark" ? "light" : "dark");
  }, [mode, setMode]);

  const setWallpaper = useCallback((next: ChatWallpaperId) => {
    setWallpaperState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.wallpaper = next;
    }
    try {
      localStorage.setItem(WALLPAPER_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setRadius = useCallback((next: UiRadius) => {
    setRadiusState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.radius = next;
    }
    try {
      localStorage.setItem(RADIUS_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setFontScale = useCallback((next: UiFontScale) => {
    setFontScaleState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.fontSize = next;
    }
    try {
      localStorage.setItem(FONT_SCALE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setDensity = useCallback((next: UiDensity) => {
    setDensityState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.density = next;
    }
    try {
      localStorage.setItem(DENSITY_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setReducedMotion = useCallback((next: boolean) => {
    setReducedMotionState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.motion = next ? "reduced" : "smooth";
    }
    try {
      localStorage.setItem("wacrm.reducedMotion", String(next));
    } catch {
      // ignore
    }
  }, []);

  // Sync from other tabs — change theme or mode in tab A, tab B
  // catches up without a refresh.
  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key === STORAGE_KEY) {
        if (isThemeId(e.newValue) && e.newValue !== theme) {
          setThemeState(e.newValue);
          document.documentElement.dataset.theme = e.newValue;
        }
        return;
      }
      if (e.key === MODE_STORAGE_KEY) {
        if (isMode(e.newValue) && e.newValue !== mode) {
          setModeState(e.newValue);
          document.documentElement.dataset.mode = e.newValue;
        }
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [theme, mode]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        mode,
        setMode,
        toggleMode,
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
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    // Fallback for components rendered outside the provider — return
    // no-op setters so callers don't crash. The boot script still
    // applied the right CSS attributes, so visually the page is fine.
    return {
      theme: DEFAULT_THEME,
      setTheme: () => {},
      mode: DEFAULT_MODE,
      setMode: () => {},
      toggleMode: () => {},
      wallpaper: DEFAULT_WALLPAPER,
      setWallpaper: () => {},
      radius: DEFAULT_RADIUS,
      setRadius: () => {},
      fontScale: DEFAULT_FONT_SCALE,
      setFontScale: () => {},
      density: DEFAULT_DENSITY,
      setDensity: () => {},
      reducedMotion: false,
      setReducedMotion: () => {},
    };
  }
  return ctx;
}
