'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  countAudience,
  type AudienceConfig,
  type AudienceType,
  type CustomFieldFilter,
  type CustomFieldOperator,
  type RetargetSegment,
} from '@/lib/broadcast-audience';
import { parseContactFile } from '@/lib/contacts/parse-contact-file';
import { CustomField, Tag } from '@/types';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import {
  Users,
  Tags,
  Filter,
  Upload,
  FileText,
  Loader2,
  ArrowRight,
  ArrowLeft,
  X,
  Repeat,
  ShieldBan,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

interface BroadcastSummaryOption {
  id: string;
  name: string;
  sent_count: number;
}

interface Step2Props {
  audience: AudienceConfig;
  onUpdate: (audience: AudienceConfig) => void;
  onNext: (count: number) => void;
  onBack: () => void;
}

export function Step2SelectAudience({
  audience,
  onUpdate,
  onNext,
  onBack,
}: Step2Props) {
  const t = useTranslations('Broadcasts.wizard');

  const OPERATOR_OPTIONS = useMemo<{ value: CustomFieldOperator; label: string }[]>(() => [
    { value: 'is', label: t('selectAudience.operatorIs') },
    { value: 'is_not', label: t('selectAudience.operatorIsNot') },
    { value: 'contains', label: t('selectAudience.operatorContains') },
  ], [t]);

  const audienceOptions = useMemo<{
    type: AudienceType;
    label: string;
    description: string;
    icon: typeof Users;
  }[]>(() => [
    {
      type: 'all',
      label: t('selectAudience.method.all'),
      description: t('selectAudience.allDescLoading'),
      icon: Users,
    },
    {
      type: 'tags',
      label: t('selectAudience.method.tags'),
      description: t('selectAudience.tagDesc'),
      icon: Tags,
    },
    {
      type: 'list',
      label: 'Contact Lists',
      description: 'Send to saved Contact Lists & bulk import groups.',
      icon: Users,
    },
    {
      type: 'custom_field',
      label: t('selectAudience.method.customField'),
      description: t('selectAudience.customFieldDesc'),
      icon: Filter,
    },
    {
      type: 'csv',
      label: 'Upload Bulk Contact',
      description: t('selectAudience.csvDesc'),
      icon: Upload,
    },
    {
      type: 'retarget',
      label: t('selectAudience.method.retarget'),
      description: t('selectAudience.retargetDesc'),
      icon: Repeat,
    },
  ], [t]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [contactLists, setContactLists] = useState<Array<{ id: string; name: string; member_count?: number; created_at?: string }>>([]);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [pastBroadcasts, setPastBroadcasts] = useState<BroadcastSummaryOption[]>([]);
  const [loadingTags, setLoadingTags] = useState(true);
  const [loadingFields, setLoadingFields] = useState(false);
  const [estimatedCount, setEstimatedCount] = useState<number | null>(null);
  const [loadingCount, setLoadingCount] = useState(false);
  // The picked file's name, shown back to the user. The parsed rows
  // themselves live on `audience.csvContacts` (owned by the wizard) so
  // they survive stepping forward and back.
  const [pickedCsvName, setPickedCsvName] = useState<string | null>(null);
  const [csvSearch, setCsvSearch] = useState('');
  const csvInputRef = useRef<HTMLInputElement>(null);

  const csvCount = audience.csvContacts?.length ?? 0;
  // Only meaningful while the rows it produced are still in play —
  // picking another audience type wipes `csvContacts`.
  const csvFileName = csvCount > 0 ? pickedCsvName : null;

  const [attempt, setAttempt] = useState(0);
  const [tagError, setTagError] = useState(false);
  const [listError, setListError] = useState(false);
  const [loadingLists, setLoadingLists] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const supabase = createClient();
    async function loadTags() {
      setLoadingTags(true);
      setTagError(false);
      try {
        const rows: Tag[] = [];
        const size = 500;
        while (!signal.aborted) {
          const { data, error } = await supabase.from('tags').select('*')
            .order('name').order('id').range(rows.length, rows.length + size - 1).abortSignal(signal);
          if (error) throw error;
          rows.push(...data);
          if (data.length < size) break;
        }
        if (!signal.aborted) setTags(rows);
      } catch {
        if (!signal.aborted) setTagError(true);
      } finally {
        if (!signal.aborted) setLoadingTags(false);
      }
    }
    async function loadLists() {
      setLoadingLists(true);
      setListError(false);
      try {
        const response = await fetch('/api/contacts/lists', { signal });
        if (!response.ok) throw new Error('List request failed');
        const { lists } = await response.json();
        if (!Array.isArray(lists)) throw new Error('Invalid lists');
        if (!signal.aborted) setContactLists(lists);
      } catch {
        if (!signal.aborted) setListError(true);
      } finally {
        if (!signal.aborted) setLoadingLists(false);
      }
    }
    void loadTags();
    void loadLists();
    void supabase.from('broadcasts').select('id, name, sent_count')
      .in('status', ['sent', 'sending', 'failed']).order('created_at', { ascending: false })
      .limit(30).abortSignal(signal).then(({ data }) => {
        if (!signal.aborted) setPastBroadcasts((data as BroadcastSummaryOption[] | null) ?? []);
      });
    return () => controller.abort();
  }, [attempt]);

  // Lazy-load custom fields only when that audience type is active.
  useEffect(() => {
    if (audience.type !== 'custom_field') return;
    async function fetchFields() {
      setLoadingFields(true);
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from('custom_fields')
          .select('*')
          .order('field_name');
        setCustomFields(data ?? []);
      } finally {
        setLoadingFields(false);
      }
    }
    fetchFields();
  }, [audience.type]);

  const estimateSeq = useRef(0);
  const fetchEstimatedCount = useCallback(async () => {
    const seq = ++estimateSeq.current;
    setLoadingCount(true);
    let count: number | null;
    try {
      count = await countAudience(createClient(), audience);
    } catch {
      count = null;
    }
    if (seq !== estimateSeq.current) return;
    setEstimatedCount(count);
    setLoadingCount(false);
  }, [audience]);

  useEffect(() => {
    fetchEstimatedCount();
  }, [fetchEstimatedCount]);

  async function handleCsvChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const parsed = await parseContactFile(selected);
    const contacts = parsed.uniqueRows.map(({ phone, name }) =>
      name ? { phone, name } : { phone },
    );

    if (contacts.length === 0) {
      toast.error(t('selectAudience.errorCsvParse'));
      e.target.value = '';
      setPickedCsvName(null);
      onUpdate({ ...audience, csvContacts: undefined });
      return;
    }

    if (parsed.invalid > 0) {
      toast.warning(
        t('selectAudience.csvInvalidPhones', { count: parsed.invalid }),
      );
    }

    setPickedCsvName(selected.name);
    onUpdate({
      ...audience,
      csvContacts: contacts,
      saveCsvToContacts: audience.saveCsvToContacts ?? true,
      csvGroupName: audience.csvGroupName || `Broadcast ${new Date().toISOString().slice(0, 10)}`,
    });
  }

  function toggleTag(tagId: string) {
    const current = audience.tagIds ?? [];
    // Radio-style: single selection within tags mode
    const updated = current.includes(tagId) ? [] : [tagId];
    onUpdate({ ...audience, tagIds: updated });
  }

  function toggleExcludeTag(tagId: string) {
    const current = audience.excludeTagIds ?? [];
    const updated = current.includes(tagId)
      ? current.filter((id) => id !== tagId)
      : [...current, tagId];
    onUpdate({ ...audience, excludeTagIds: updated });
  }

  function updateCustomField(patch: Partial<CustomFieldFilter>) {
    const prev = audience.customField ?? {
      fieldId: '',
      operator: 'is' as CustomFieldOperator,
      value: '',
    };
    onUpdate({ ...audience, customField: { ...prev, ...patch } });
  }

  const isValid =
    audience.type === 'all' ||
    (audience.type === 'tags' && audience.tagIds && audience.tagIds.length > 0) ||
    (audience.type === 'list' && audience.listIds && audience.listIds.length > 0) ||
    (audience.type === 'custom_field' &&
      !!audience.customField?.fieldId &&
      audience.customField.value.length > 0) ||
    (audience.type === 'csv' &&
      audience.csvContacts &&
      audience.csvContacts.length > 0) ||
    (audience.type === 'retarget' && Boolean(audience.retarget?.broadcastId));

  const [tagQuery, setTagQuery] = useState('');
  const [listQuery, setListQuery] = useState('');
  const matches = (query: string) => ({ name }: { name: string }) =>
    query.toLowerCase().trim().split(/\s+/).every(term => name.toLowerCase().includes(term));
  const tagMatches = tags.filter(matches(tagQuery));
  const listMatches = contactLists.filter(matches(listQuery));
  const selectedTag = tags.find(tag => audience.tagIds?.includes(tag.id));
  const selectedList = contactLists.find(list => audience.listIds?.includes(list.id));
  const retryButton = <button type="button" className="underline" onClick={() => setAttempt(n => n + 1)}>Retry</button>;
  const tagStatus = loadingTags ? <p role="status">Loading tags...</p> : (
    <p role="alert">Could not load tags. {retryButton}</p>
  );
  const todaysLists = useMemo(() => {
    const today = new Date().toDateString();
    return contactLists.filter(
      (list) => list.created_at && new Date(list.created_at).toDateString() === today
    );
  }, [contactLists]);

  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere] sm:space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t('selectAudience.title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('selectAudience.subtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {audienceOptions.map((option: { type: AudienceType; label: string; description: string; icon: typeof Users }) => {
          const isSelected = audience.type === option.type;
          const Icon = option.icon;
          return (
            <button
              key={option.type}
              aria-pressed={isSelected}
              onClick={() =>
                onUpdate({
                  ...audience,
                  type: option.type,
                  // Wipe shape fields from other types to avoid stale
                  // config leaking across selections.
                  tagIds: option.type === 'tags' ? audience.tagIds : undefined,
                  listIds: option.type === 'list' ? audience.listIds : undefined,
                  customField:
                    option.type === 'custom_field'
                      ? audience.customField
                      : undefined,
                  csvContacts:
                    option.type === 'csv' ? audience.csvContacts : undefined,
                  retarget:
                    option.type === 'retarget'
                      ? audience.retarget ?? {
                          broadcastId: pastBroadcasts[0]?.id ?? '',
                          segment: 'delivered_not_replied',
                        }
                      : undefined,
                })
              }
              className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-all ${
                isSelected
                  ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                  : 'border-border bg-card/50 hover:border-border'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  isSelected
                    ? 'bg-primary/10 text-primary'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">{option.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {option.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {audience.type === 'tags' && (
        <div className="rounded-xl border border-border bg-card/50 p-4">
          <p className="mb-3 text-sm font-medium text-foreground">{t('selectAudience.selectTags')}</p>
          {loadingTags || tagError ? tagStatus
          : tags.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('selectAudience.noTagsFound')}
            </p>
          ) : (
            <>
              <input type="search" aria-label="Search tags" placeholder="Search tags by name, e.g. OJPL"
                value={tagQuery} onChange={(event) => setTagQuery(event.target.value)}
                className="mb-2 w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm" />
              <p role="status" className="mb-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {tagMatches.length} of {tags.length} tags
                {selectedTag && <> · Selected: {selectedTag.name}</>}
                {!tagMatches.length && ' · Try another name or check Contact Lists.'}
              </p>
              <div className="flex max-h-64 flex-wrap gap-2 overflow-y-auto p-1">
              {tagMatches.map((tag) => {
                const isSelected = audience.tagIds?.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    aria-pressed={!!isSelected}
                    onClick={() => toggleTag(tag.id)}
                    className={`inline-flex max-w-full min-h-10 [overflow-wrap:anywhere] items-center rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                      isSelected
                        ? 'border-primary/30 bg-primary/10 text-primary'
                        : 'border-border bg-muted text-muted-foreground hover:border-border'
                    }`}
                  >
                    <span
                      className="mr-1.5 h-2 w-2 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    {tag.name}
                  </button>
                );
              })}
            </div>
            </>
          )}
        </div>
      )}

      {audience.type === 'custom_field' && (
        <div className="space-y-3 rounded-xl border border-border bg-card/50 p-4">
          <p className="text-sm font-medium text-foreground">{t('selectAudience.method.customField')}</p>
          {loadingFields ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : customFields.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('selectAudience.errorLoadFields')}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_140px_minmax(0,1fr)]">
              <select aria-label={t('selectAudience.field')}
                value={audience.customField?.fieldId ?? ''}
                onChange={(e) => updateCustomField({ fieldId: e.target.value })}
                className="h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              >
                <option value="">{t('selectAudience.selectField')}</option>
                {customFields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.field_name}
                  </option>
                ))}
              </select>
              <select aria-label={t('selectAudience.operator')}
                value={audience.customField?.operator ?? 'is'}
                onChange={(e) =>
                  updateCustomField({
                    operator: e.target.value as CustomFieldOperator,
                  })
                }
                className="h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              >
                {OPERATOR_OPTIONS.map((op: { value: CustomFieldOperator; label: string }) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
              <input aria-label={t('selectAudience.value')}
                type="text"
                value={audience.customField?.value ?? ''}
                onChange={(e) => updateCustomField({ value: e.target.value })}
                placeholder={t('selectAudience.valuePlaceholder')}
                className="h-9 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
              />
            </div>
          )}
        </div>
      )}

      {audience.type === 'csv' && (
        <div className="space-y-3 rounded-xl border border-border bg-card/50 p-4">
          <div>
            <p className="text-sm font-medium text-foreground">
              {t('selectAudience.uploadCsv')}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Supports Excel (.xlsx, .xls), CSV, TSV, or Text (.txt). 10-digit numbers auto-prefix +91.
            </p>
          </div>

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="group flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-6 text-center transition-colors hover:border-primary/40 hover:bg-muted/70"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:text-foreground">
              {csvFileName ? (
                <FileText className="h-5 w-5" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <p className="text-sm text-foreground">
              {csvFileName ?? 'Click to browse files'}
            </p>
            {csvCount > 0 && (
              <p className="text-xs text-primary">
                {t('selectAudience.csvContactsFound', { count: csvCount })}
              </p>
            )}
          </button>

          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={handleCsvChange}
            className="hidden"
          />

          {csvCount > 0 && (
            <div className="mt-4 space-y-3 border-t border-border/70 pt-4">
              {/* Save to Contacts vs Broadcast Only */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 p-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">
                    Save uploaded numbers to Contacts
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {audience.saveCsvToContacts !== false
                      ? 'Numbers will be saved under the group/tag below so you can filter or delete them anytime.'
                      : 'Numbers will be used for this broadcast only (no group tag added).'}
                  </p>
                </div>
                <Switch
                  checked={audience.saveCsvToContacts !== false}
                  onCheckedChange={(v) => onUpdate({ ...audience, saveCsvToContacts: v })}
                />
              </div>

              {audience.saveCsvToContacts !== false && (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground">
                    Contacts Group / Tag Name
                  </label>
                  <input
                    type="text"
                    value={audience.csvGroupName ?? `Broadcast ${new Date().toISOString().slice(0, 10)}`}
                    onChange={(e) => onUpdate({ ...audience, csvGroupName: e.target.value })}
                    placeholder="e.g. Broadcast 2026-12-18 or Diwali Offer"
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-xs"
                  />
                </div>
              )}

              {/* Full Uploaded Numbers Preview */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    Uploaded Recipients ({csvCount})
                  </p>
                  <input
                    type="text"
                    value={csvSearch}
                    onChange={(e) => setCsvSearch(e.target.value)}
                    placeholder="Search number or name..."
                    className="h-8 w-52 rounded-lg border border-input bg-background px-2.5 text-xs"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-border bg-background/70">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-muted/80 text-[11px] text-muted-foreground backdrop-blur-xs">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">#</th>
                        <th className="px-3 py-1.5 font-medium">Name</th>
                        <th className="px-3 py-1.5 font-medium">WhatsApp Number</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {(audience.csvContacts ?? [])
                        .filter((c) => {
                          const q = csvSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            c.phone.toLowerCase().includes(q) ||
                            (c.name?.toLowerCase().includes(q) ?? false)
                          );
                        })
                        .map((c, idx) => (
                          <tr key={`${c.phone}-${idx}`} className="hover:bg-muted/30">
                            <td className="px-3 py-1.5 text-muted-foreground tabular-nums">{idx + 1}</td>
                            <td className="px-3 py-1.5 text-foreground">{c.name || '—'}</td>
                            <td className="px-3 py-1.5 font-mono text-foreground">{c.phone}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Contact Lists selector */}
      {audience.type === 'list' && (
        <div className="rounded-xl border border-border bg-card/50 p-4 space-y-3">
          <p className="text-xs font-medium text-foreground">Select Contact Lists</p>
          {loadingLists ? <p role="status">Loading lists...</p> : listError ? (
            <p role="alert">Could not load lists. {retryButton}</p>
          ) : contactLists.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No Contact Lists found. Create or import a list under Contacts → Segments &amp; Lists.
            </p>
          ) : (
            <>
              <input type="search" aria-label="Search lists" placeholder="Search lists by name, e.g. OJPL"
                value={listQuery} onChange={(event) => setListQuery(event.target.value)}
                className="mb-2 w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm" />
              <p role="status" className="mb-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {listMatches.length} of {contactLists.length} lists
                {selectedList && <> · Selected: {selectedList.name}</>}
                {!listMatches.length && ' · Try another name or check Tags.'}
              </p>
              <div className="flex max-h-64 flex-wrap gap-2 overflow-y-auto p-1">
              {listMatches.map((list) => {
                const selected = (audience.listIds ?? []).includes(list.id);
                return (
                  <button
                    key={list.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onUpdate({ type: 'list', listIds: selected ? [] : [list.id], excludeTagIds: audience.excludeTagIds })}
                    className={`inline-flex max-w-full min-h-10 [overflow-wrap:anywhere] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                    }`}
                  >
                    <span>{list.name}</span>
                    {todaysLists.includes(list) && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-300">
                        Today
                      </span>
                    )}
                    {typeof list.member_count === 'number' && (
                      <span className="opacity-75">({list.member_count})</span>
                    )}
                  </button>
                );
              })}
            </div>
            </>
          )}
        </div>
      )}

      {/* Retarget previous campaign UI */}
      {audience.type === 'retarget' && (
        <div className="rounded-xl border border-border bg-card/50 p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs text-muted-foreground">
                {t('selectAudience.retargetCampaignLabel')}
              </label>
              <select aria-label={t('selectAudience.retargetCampaignLabel')}
                value={audience.retarget?.broadcastId ?? ''}
                onChange={(e) =>
                  onUpdate({
                    ...audience,
                    retarget: {
                      broadcastId: e.target.value,
                      segment: audience.retarget?.segment ?? 'delivered_not_replied',
                    },
                  })
                }
                className="w-full rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
              >
                <option value="">{t('selectAudience.retargetSelectCampaign')}</option>
                {pastBroadcasts.map((bc) => (
                  <option key={bc.id} value={bc.id}>
                    {bc.name} ({bc.sent_count})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs text-muted-foreground">
                {t('selectAudience.retargetSegmentLabel')}
              </label>
              <select aria-label={t('selectAudience.retargetSegmentLabel')}
                value={audience.retarget?.segment ?? 'delivered_not_replied'}
                onChange={(e) =>
                  onUpdate({
                    ...audience,
                    retarget: {
                      broadcastId: audience.retarget?.broadcastId ?? '',
                      segment: e.target.value as RetargetSegment,
                    },
                  })
                }
                className="w-full rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
              >
                <option value="delivered_not_replied">{t('selectAudience.segmentDeliveredNotReplied')}</option>
                <option value="not_read">{t('selectAudience.segmentNotRead')}</option>
                <option value="read">{t('selectAudience.segmentRead')}</option>
                <option value="failed">{t('selectAudience.segmentFailed')}</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Exclude list — applies regardless of audience type */}
      <div className="rounded-xl border border-border bg-card/50 p-4">
        <div className="mb-3 flex items-center gap-2">
          <X className="h-4 w-4 text-red-400" />
          <p className="text-sm font-medium text-foreground">
            {t('selectAudience.excludeTags')}
          </p>
        </div>
        {tagError || loadingTags ? tagStatus : tags.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('selectAudience.noTagsFound')}</p>
        ) : (
          <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto p-1">
            {tags.map((tag) => {
              const isExcluded = audience.excludeTagIds?.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  aria-pressed={!!isExcluded}
                  onClick={() => toggleExcludeTag(tag.id)}
                  className={`inline-flex max-w-full min-h-10 [overflow-wrap:anywhere] items-center rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                    isExcluded
                      ? 'border-red-500/30 bg-red-500/10 text-red-300'
                      : 'border-border bg-muted text-muted-foreground hover:border-border'
                  }`}
                >
                  <span
                    className="mr-1.5 h-2 w-2 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  {tag.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Compliance: Opt-out suppression & frequency capping */}
      <div className="rounded-xl border border-border bg-card/50 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldBan className="h-4 w-4 text-emerald-400" />
            <div>
              <p className="text-sm font-medium text-foreground">
                {t('selectAudience.skipOptedOutTitle')}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('selectAudience.skipOptedOutDesc')}
              </p>
            </div>
          </div>
          <Switch
            aria-label={t('selectAudience.skipOptedOutTitle')}
            checked={audience.skipOptedOut !== false}
            onCheckedChange={(checked) =>
              onUpdate({ ...audience, skipOptedOut: checked })
            }
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <div>
            <p className="text-sm font-medium text-foreground">
              {t('selectAudience.frequencyCapTitle')}
            </p>
            <p className="text-xs text-muted-foreground">
              {t('selectAudience.frequencyCapDesc')}
            </p>
          </div>
          <select aria-label={t('selectAudience.frequencyCapTitle')}
            value={String(audience.skipRecentHours ?? 0)}
            onChange={(e) =>
              onUpdate({ ...audience, skipRecentHours: Number(e.target.value) || 0 })
            }
            className="rounded-md border border-border bg-muted px-3 py-1.5 text-xs text-foreground"
          >
            <option value="0">{t('selectAudience.freqCapNone')}</option>
            <option value="24">{t('selectAudience.freqCap24h')}</option>
            <option value="72">{t('selectAudience.freqCap72h')}</option>
            <option value="168">{t('selectAudience.freqCap7d')}</option>
          </select>
        </div>
      </div>

      {/* Audience Summary */}
      <div className="rounded-xl border border-border bg-card/50 p-4">
        <p className="mb-2 text-sm font-medium text-foreground">{t('selectAudience.audienceSummary')}</p>
        {loadingCount ? (
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span className="text-xs text-muted-foreground">{t('selectAudience.calculating')}</span>
          </div>
        ) : estimatedCount !== null ? (
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <span className="text-sm text-foreground">
              {estimatedCount.toLocaleString()}
            </span>
            <span className="text-xs text-muted-foreground">{t('selectAudience.estimatedRecipients')}</span>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('selectAudience.selectTypeForEstimate')}
          </p>
        )}
      </div>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t bg-background/95 py-3 backdrop-blur [&_button]:min-h-11 [&_button]:flex-1 sm:[&_button]:flex-none">
        <Button
          variant="outline"
          onClick={onBack}
          className="border-border text-muted-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('back')}
        </Button>
        <Button
          onClick={() => estimatedCount !== null && onNext(estimatedCount)}
          disabled={!isValid || loadingCount || !estimatedCount}
          className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {t('next')}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
