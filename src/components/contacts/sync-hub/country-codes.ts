export interface CountryCodeOption {
  code: string;
  label: string;
}

export const COUNTRY_CODE_OPTIONS: CountryCodeOption[] = [
  { code: '91', label: '+91 (India)' },
  { code: '971', label: '+971 (UAE)' },
  { code: '66', label: '+66 (Thailand)' },
  { code: '84', label: '+84 (Vietnam)' },
  { code: '65', label: '+65 (Singapore)' },
  { code: '60', label: '+60 (Malaysia)' },
  { code: '62', label: '+62 (Indonesia)' },
  { code: '966', label: '+966 (Saudi Arabia)' },
  { code: '974', label: '+974 (Qatar)' },
  { code: '968', label: '+968 (Oman)' },
  { code: '965', label: '+965 (Kuwait)' },
  { code: '973', label: '+973 (Bahrain)' },
  { code: '1', label: '+1 (US / Canada)' },
  { code: '44', label: '+44 (UK)' },
  { code: '61', label: '+61 (Australia)' },
  { code: '64', label: '+64 (New Zealand)' },
  { code: '49', label: '+49 (Germany)' },
  { code: '33', label: '+33 (France)' },
  { code: '39', label: '+39 (Italy)' },
  { code: '34', label: '+34 (Spain)' },
  { code: '41', label: '+41 (Switzerland)' },
  { code: '90', label: '+90 (Turkey)' },
  { code: '20', label: '+20 (Egypt)' },
  { code: '81', label: '+81 (Japan)' },
  { code: '82', label: '+82 (South Korea)' },
  { code: '63', label: '+63 (Philippines)' },
  { code: '94', label: '+94 (Sri Lanka)' },
  { code: '977', label: '+977 (Nepal)' },
  { code: '880', label: '+880 (Bangladesh)' },
  { code: '27', label: '+27 (South Africa)' },
  { code: '', label: 'None (E.164 only)' },
];

export function safeGetStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in private/restricted browser contexts.
  }
}
