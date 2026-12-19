'use client';

import { LinkifyText } from '@/lib/inbox/linkify-text';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { MessageTemplate } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { TemplateWhatsappPreview } from '@/components/settings/template-whatsapp-preview';

const categoryColors: Record<string, string> = {
  Marketing: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
  Utility: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  Authentication: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
};

const categoryDotColors: Record<string, string> = {
  Marketing: 'bg-purple-400',
  Utility: 'bg-blue-400',
  Authentication: 'bg-orange-400',
};

interface Step1Props {
  selectedTemplate: MessageTemplate | null;
  initialTemplateId?: string | null;
  onSelect: (template: MessageTemplate) => void;
  onNext: () => void;
  onBack: () => void;
}

export function Step1ChooseTemplate({
  selectedTemplate,
  initialTemplateId,
  onSelect,
  onNext,
  onBack,
}: Step1Props) {
  const t = useTranslations('Broadcasts.wizard');
  const { accountId } = useAuth();
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [draftCount, setDraftCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    'ALL' | 'Marketing' | 'Utility' | 'Authentication'
  >('ALL');

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      let q = supabase
        .from('message_templates')
        .select('*')
        .order('created_at', { ascending: false });
      if (accountId) q = q.eq('account_id', accountId);

      const { data, error: fetchError } = await q;
      if (fetchError) throw fetchError;

      const all = (data ?? []) as MessageTemplate[];
      const approved = all.filter((tpl) => tpl.status === 'APPROVED');
      const drafts = all.filter((tpl) => !tpl.status || tpl.status === 'DRAFT');

      setTemplates(approved);
      setDraftCount(drafts.length);

      if (initialTemplateId && !selectedTemplate) {
        const match = approved.find((tpl) => tpl.id === initialTemplateId);
        if (match) onSelect(match);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('chooseTemplate.errorLoad'));
    } finally {
      setLoading(false);
    }
  }, [accountId, initialTemplateId, onSelect, selectedTemplate, t]);

  useEffect(() => {
    void fetchTemplates();
  }, [fetchTemplates]);

  async function handleSyncFromMeta() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await fetch('/api/whatsapp/templates/sync', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not sync templates from Meta');
        return;
      }
      toast.success(`Synced ${data.total ?? 0} templates from Meta`);
      await fetchTemplates();
    } finally {
      setSyncing(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((tpl) => {
      if (categoryFilter !== 'ALL' && tpl.category !== categoryFilter) return false;
      if (!q) return true;
      return `${tpl.name} ${tpl.body_text} ${tpl.language || ''}`.toLowerCase().includes(q);
    });
  }, [templates, search, categoryFilter]);

  if (loading) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Loading approved templates…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-center">
        <p className="text-sm font-medium text-red-400">{error}</p>
        <Button size="sm" variant="outline" onClick={() => void fetchTemplates()}>
          <RefreshCw className="mr-1.5 size-3.5" />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">{t('chooseTemplate.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('chooseTemplate.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {draftCount > 0 && (
            <Link
              href="/templates"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20"
            >
              <Sparkles className="size-3.5" />
              {draftCount} Saved {draftCount === 1 ? 'Draft' : 'Drafts'}
            </Link>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleSyncFromMeta}
            disabled={syncing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing…' : 'Sync Meta'}
          </Button>
          <Link
            href="/templates"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="size-3.5" />
            Template Studio
          </Link>
        </div>
      </div>

      {/* Search & Category Filter */}
      {templates.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, message or language…"
              className="bg-background pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'Marketing', 'Utility', 'Authentication'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-all ${
                  categoryFilter === cat
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border bg-muted text-muted-foreground hover:border-primary/20 hover:text-foreground'
                }`}
              >
                {cat !== 'ALL' && (
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${categoryDotColors[cat] ?? 'bg-muted-foreground'}`}
                  />
                )}
                {cat === 'ALL' ? 'All' : cat}
              </button>
            ))}
          </div>
        </div>
      )}

      {templates.length === 0 ? (
        /* Empty state */
        <div className="flex h-56 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card/40 p-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
            <FileText className="h-6 w-6 text-muted-foreground" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">{t('chooseTemplate.noTemplates')}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('chooseTemplate.createFirst')}</p>
          </div>
          <Link
            href="/templates"
            className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="size-3.5" />
            Open Template Studio
          </Link>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          {/* Template Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filtered.length === 0 ? (
              <div className="col-span-full flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card/40 p-8 text-center">
                <Search className="h-5 w-5 text-muted-foreground opacity-50" />
                <p className="text-xs text-muted-foreground">
                  No approved templates match &ldquo;{search}&rdquo;.
                </p>
              </div>
            ) : (
              filtered.map((template) => {
                const isSelected = selectedTemplate?.id === template.id;
                const catColor = categoryColors[template.category] ?? categoryColors.Utility;

                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => onSelect(template)}
                    className={`group relative flex cursor-pointer flex-col gap-2.5 rounded-xl border p-4 text-left transition-all duration-150 ${
                      isSelected
                        ? 'border-primary bg-primary/8 shadow-sm ring-1 ring-primary/40'
                        : 'border-border bg-card/60 hover:border-primary/30 hover:bg-card hover:shadow-sm'
                    }`}
                  >
                    {/* Selected checkmark */}
                    {isSelected && (
                      <span className="absolute right-3 top-3">
                        <CheckCircle2 className="h-4 w-4 text-primary" />
                      </span>
                    )}

                    <div className="flex items-start justify-between gap-2 pr-5">
                      <h3 className="truncate text-sm font-semibold text-foreground">
                        {template.name}
                      </h3>
                      <Badge variant="outline" className={catColor}>{template.category}</Badge>
                    </div>

                    <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                      <LinkifyText text={template.body_text} isAgent={false} />
                    </p>

                    <div className="mt-auto flex flex-wrap items-center gap-2 pt-1 text-[10px] text-muted-foreground">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono uppercase">
                        {template.language ?? 'en_US'}
                      </span>
                      {template.header_type && (
                        <Badge variant="outline" className="h-4 px-1.5 text-[9px] uppercase">
                          {template.header_type}
                        </Badge>
                      )}
                      {template.buttons && template.buttons.length > 0 && (
                        <Badge variant="secondary" className="h-4 px-1.5 text-[9px]">
                          {template.buttons.length} {template.buttons.length === 1 ? 'button' : 'buttons'}
                        </Badge>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Live WhatsApp Preview Panel */}
          <div className="space-y-2 lg:sticky lg:top-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Live Template Preview
            </p>
            {selectedTemplate ? (
              <TemplateWhatsappPreview
                name={selectedTemplate.name}
                headerType={selectedTemplate.header_type ?? 'none'}
                headerText={selectedTemplate.header_content}
                headerMediaUrl={selectedTemplate.header_media_url}
                bodyText={selectedTemplate.body_text}
                bodySamples={selectedTemplate.sample_values?.body ?? []}
                footerText={selectedTemplate.footer_text}
                buttons={selectedTemplate.buttons}
                templateFormat={selectedTemplate.template_format}
                carouselCards={selectedTemplate.carousel_cards}
              />
            ) : (
              <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/40 p-6 text-center text-xs text-muted-foreground">
                <FileText className="mb-1 size-7 opacity-40" />
                <p>Select any approved template on the left to preview the exact WhatsApp message bubble.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex items-center justify-between border-t border-border pt-5">
        <Button variant="outline" onClick={onBack} className="border-border text-muted-foreground">
          {t('back')}
        </Button>
        <Button
          onClick={onNext}
          disabled={!selectedTemplate}
          className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {t('next')}
          <ArrowRight className="ml-1.5 h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
