/**
 * Currency — single source of truth for deal & booking formatting and
 * currency picker options (India-first: defaults to INR `₹` with `en-IN`
 * Lakh/Crore digit grouping).
 */

import { getT } from "@/lib/i18n/translate";

/** App-wide fallback when no account/deal currency is available. */
export const DEFAULT_CURRENCY = "INR";

export interface CurrencyOption {
  /** ISO-4217 code, e.g. "INR". Stored verbatim in the DB. */
  code: string;
  /** Human label for the dropdown, e.g. "Indian Rupee". */
  label: string;
  /** Symbol for compact display, e.g. "₹". */
  symbol: string;
}

const t = getT("Currency");

export const CURRENCIES: CurrencyOption[] = [
  { code: "INR", label: t("INR"), symbol: "₹" },
  { code: "USD", label: t("USD"), symbol: "$" },
  { code: "AED", label: t("AED"), symbol: "د.إ" },
  { code: "SGD", label: t("SGD"), symbol: "S$" },
  { code: "EUR", label: t("EUR"), symbol: "€" },
  { code: "GBP", label: t("GBP"), symbol: "£" },
  { code: "AUD", label: t("AUD"), symbol: "A$" },
  { code: "CAD", label: t("CAD"), symbol: "C$" },
  { code: "JPY", label: t("JPY"), symbol: "¥" },
  { code: "CNY", label: t("CNY"), symbol: "¥" },
  { code: "BRL", label: t("BRL"), symbol: "R$" },
  { code: "ZAR", label: t("ZAR"), symbol: "R" },
  { code: "NGN", label: t("NGN"), symbol: "₦" },
  { code: "MXN", label: t("MXN"), symbol: "$" },
  { code: "COP", label: t("COP"), symbol: "$" },
];

/**
 * Format an amount as whole-unit currency. Uses `'en-IN'` digit grouping
 * (₹1,25,000) automatically for INR.
 */
export function formatCurrency(
  value: number,
  currency: string = DEFAULT_CURRENCY,
): string {
  const code = (currency || DEFAULT_CURRENCY).trim();
  const amount = Number(value) || 0;
  const intlLocale = code.toUpperCase() === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(intlLocale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${code} ${new Intl.NumberFormat(intlLocale, {
      maximumFractionDigits: 0,
    }).format(amount)}`;
  }
}

/**
 * Compact currency for tight spaces (donut center, legend rows):
 * "₹1.25L" / "$1.2M" / "€34.5k" / "₹900".
 */
export function formatCurrencyShort(
  value: number,
  currency: string = DEFAULT_CURRENCY,
): string {
  const code = currency || DEFAULT_CURRENCY;
  const symbol = CURRENCIES.find((c) => c.code === code)?.symbol ?? `${code} `;
  return `${symbol}${formatCompactNumber(value)}`;
}

/** Compact Indian Rupee label with Lakhs/Crores when >= 1,00,000. */
export function formatInrShort(value: number): string {
  const v = Number(value || 0);
  if (v >= 10_000_000) return `₹${(v / 10_000_000).toFixed(2)}Cr`;
  if (v >= 100_000) return `₹${(v / 100_000).toFixed(2)}L`;
  return `₹${formatCompactNumber(v)}`;
}

/**
 * Compact number for tight spaces (chart tiles, legends): 1_234 → "1.2k",
 * 1_200_000 → "1.2M", 900 → "900".
 */
export function formatCompactNumber(value: number): string {
  const v = Number(value || 0);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return v.toFixed(0);
}
