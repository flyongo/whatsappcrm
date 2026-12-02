import { enIN, es, ko, ptBR } from 'date-fns/locale';
import type { Locale } from 'date-fns';

const dateLocales: Record<string, Locale> = { en: enIN, pt: ptBR, es, ko };

/** Default IANA timezone for India-first business hours & travel scheduling. */
export const INDIA_TIME_ZONE = 'Asia/Kolkata';

/** Match date-fns labels to the app catalogue, defaulting English to Indian English (en-IN). */
export function getDateLocale(locale: string): Locale {
  return dateLocales[locale] ?? enIN;
}
