'use client';

import { useId } from 'react';
import { Check, RotateCcw, Star } from 'lucide-react';

interface LeadFiltersBarProps {
  showSeniority: boolean;
  leadSeniority: string;
  onLeadSeniorityChange: (value: string) => void;
  requirePhone: boolean;
  onRequirePhoneChange: (next: boolean) => void;
  requireEmail: boolean;
  onRequireEmailChange: (next: boolean) => void;
  requireWebsite: boolean;
  onRequireWebsiteChange: (next: boolean) => void;
  minRating: 'any' | '4.0';
  onMinRatingChange: (next: 'any' | '4.0') => void;
  onReset: () => void;
}

export function LeadFiltersBar({
  showSeniority,
  leadSeniority,
  onLeadSeniorityChange,
  requirePhone,
  onRequirePhoneChange,
  requireEmail,
  onRequireEmailChange,
  requireWebsite,
  onRequireWebsiteChange,
  minRating,
  onMinRatingChange,
  onReset,
}: LeadFiltersBarProps) {
  const seniorityId = useId();
  const hasActiveFilter =
    Boolean(leadSeniority) ||
    requirePhone ||
    requireEmail ||
    requireWebsite ||
    minRating === '4.0';

  const chipClass = (active: boolean) =>
    `inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
      active
        ? 'border-primary bg-primary/15 text-primary'
        : 'border-border bg-background text-muted-foreground hover:text-foreground hover:border-primary/40'
    }`;

  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/20 p-2.5"
      role="group"
      aria-label="Lead discovery filters"
    >
      <span className="text-xs font-medium text-muted-foreground">Filters</span>

      {showSeniority && (
        <div className="flex items-center">
          <label htmlFor={seniorityId} className="sr-only">
            Role or seniority
          </label>
          <select
            id={seniorityId}
            value={leadSeniority}
            onChange={(e) => onLeadSeniorityChange(e.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="">Any Role / Seniority</option>
            <option value="Founder CEO">Founder / CEO</option>
            <option value="Director">Director / VP</option>
            <option value="Manager">Manager</option>
            <option value="Sales">Sales / BD</option>
            <option value="Consultant">Consultant / Agent</option>
          </select>
        </div>
      )}

      <button
        type="button"
        aria-pressed={requirePhone}
        onClick={() => onRequirePhoneChange(!requirePhone)}
        className={chipClass(requirePhone)}
      >
        {requirePhone && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
        Has Phone
      </button>

      <button
        type="button"
        aria-pressed={requireEmail}
        onClick={() => onRequireEmailChange(!requireEmail)}
        className={chipClass(requireEmail)}
      >
        {requireEmail && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
        Has Email
      </button>

      <button
        type="button"
        aria-pressed={requireWebsite}
        onClick={() => onRequireWebsiteChange(!requireWebsite)}
        className={chipClass(requireWebsite)}
      >
        {requireWebsite && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
        Has Website
      </button>

      <button
        type="button"
        aria-pressed={minRating === '4.0'}
        aria-label="Minimum rating 4.0 stars"
        onClick={() => onMinRatingChange(minRating === '4.0' ? 'any' : '4.0')}
        className={chipClass(minRating === '4.0')}
      >
        <Star className="h-3.5 w-3.5" aria-hidden="true" />
        4.0+
      </button>

      {hasActiveFilter && (
        <button
          type="button"
          onClick={onReset}
          className="ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Reset
        </button>
      )}
    </div>
  );
}
