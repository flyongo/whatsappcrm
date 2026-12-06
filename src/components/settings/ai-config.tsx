'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Sparkles, CheckCircle2, Trash2, Eye, EyeOff, RefreshCw, AlertTriangle } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SettingsPanelHead } from './settings-panel-head';
import { AiKnowledgeCard } from './ai-knowledge';
import { MultiModelPoolCard } from './multi-model-pool';
import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults';
import {
  AI_MODEL_CATALOG,
  AI_PROVIDER_PRESETS,
  detectPresetFromConfig,
  getDeprecatedReplacement,
  getProviderPreset,
  type AiModelOption,
} from '@/lib/ai/models';
import type { AiProvider } from '@/lib/ai/types';
import type { AccountMember } from '@/types';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { useTranslations } from 'next-intl';
import { invalidateAiAccountStatus } from '@/lib/ai/account-status-cache';

const MASKED_KEY = '••••••••••••••••';

// Radix Select can't use an empty-string item value, so the "leave
// unassigned" choice gets a sentinel that maps to null in the payload.
const HANDOFF_QUEUE = '__queue__';

export function AiConfig() {
  const { accountId, accountRole, profileLoading } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;
  const t = useTranslations('Settings.aiConfig');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [configured, setConfigured] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState('openai');
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [model, setModel] = useState(AI_PROVIDER_DEFAULT_MODEL.openai);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [liveModels, setLiveModels] = useState<AiModelOption[] | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [setupSection, setSetupSection] = useState<'engine' | 'pool' | 'behaviour' | 'knowledge'>('engine');

  async function handleFetchLiveModels() {
    setFetchingModels(true);
    try {
      const res = await fetch('/api/ai/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          api_key: apiKey && apiKey !== MASKED_KEY ? apiKey.trim() : undefined,
          base_url: provider === 'openai_compatible' ? baseUrl.trim() : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.models)) {
        setLiveModels(data.models);
        toast.success(
          data.usedLive
            ? `Loaded ${data.models.length} live active models from ${provider}`
            : 'Loaded curated active model list',
        );
      } else {
        toast.error(data.error ?? 'Failed to fetch models');
      }
    } finally {
      setFetchingModels(false);
    }
  }
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [embeddingsKey, setEmbeddingsKey] = useState('');
  const [embeddingsKeyEdited, setEmbeddingsKeyEdited] = useState(false);
  const [hasStoredEmbeddingsKey, setHasStoredEmbeddingsKey] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  const [maxPerConversation, setMaxPerConversation] = useState(3);
  // Empty string = leave unassigned (shared queue).
  const [handoffAgentId, setHandoffAgentId] = useState('');
  const [members, setMembers] = useState<AccountMember[]>([]);

  // Guard keyed on the account (not a bare boolean) so an in-place
  // account switch — ownership transfer, multi-account membership —
  // refetches instead of showing the previous account's config. Mirrors
  // the loadedAccountIdRef pattern in whatsapp-config.tsx.
  const loadedAccountIdRef = useRef<string | null>(null);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/config');
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('loadFailed'));
        return;
      }
      if (data.configured) {
        const resolvedBaseUrl = data.base_url ?? '';
        const detected = detectPresetFromConfig(data.provider, resolvedBaseUrl);
        setConfigured(true);
        setSelectedPresetId(detected.id);
        setProvider(data.provider);
        setModel(data.model);
        setBaseUrl(resolvedBaseUrl);
        setSystemPrompt(data.system_prompt ?? '');
        setIsActive(data.is_active);
        setAutoReplyEnabled(data.auto_reply_enabled);
        setMaxPerConversation(data.auto_reply_max_per_conversation ?? 3);
        setHandoffAgentId(data.handoff_agent_id ?? '');
        setHasStoredKey(Boolean(data.has_key));
        setApiKey(data.has_key ? MASKED_KEY : '');
        setKeyEdited(false);
        setHasStoredEmbeddingsKey(Boolean(data.has_embeddings_key));
        setEmbeddingsKey(data.has_embeddings_key ? MASKED_KEY : '');
        setEmbeddingsKeyEdited(false);
      }
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!accountId || loadedAccountIdRef.current === accountId) return;
    loadedAccountIdRef.current = accountId;
    void fetchConfig();
    // Members populate the handoff-target picker. Best-effort — on an
    // older deployment without the endpoint the picker just shows the
    // queue option.
    void fetchAccountMembers().then(setMembers);
  }, [accountId, fetchConfig]);

  // Unified preset switcher: updates backend provider, model list, default model, and Base URL together.
  const selectPreset = (presetId: string) => {
    const preset = getProviderPreset(presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setProvider(preset.provider);
    setModel(preset.defaultModel);
    setBaseUrl(preset.baseUrl);
    setLiveModels(null);
    setCustomModelMode(false);
  };

  const keyPayload = () => (keyEdited ? apiKey.trim() : undefined);

  // undefined = leave unchanged; '' typed = null (clear); text = set.
  const embeddingsKeyPayload = () =>
    embeddingsKeyEdited ? embeddingsKey.trim() || null : undefined;

  const buildBody = () => ({
    provider,
    model: model.trim(),
    base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
    api_key: keyPayload(),
    embeddings_api_key: embeddingsKeyPayload(),
    system_prompt: systemPrompt.trim() || null,
    is_active: isActive,
    auto_reply_enabled: autoReplyEnabled,
    auto_reply_max_per_conversation: maxPerConversation,
    handoff_agent_id: handoffAgentId || null,
  });

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model: model.trim(),
          base_url: provider === 'openai_compatible' ? baseUrl.trim() : null,
          api_key: keyPayload(),
        }),
      });
      const data = await res.json();
      if (res.ok) toast.success(t('testSuccess'));
      else toast.error(data.error ?? t('testRejected'));
    } catch {
      toast.error(t('testNetworkError'));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (activateEverywhere = false) => {
    if (!model.trim()) {
      toast.error(t('missingModel'));
      return;
    }
    if (provider === 'openai_compatible' && !baseUrl.trim()) {
      toast.error(t('missingBaseUrl'));
      return;
    }
    if (!configured && !keyEdited) {
      toast.error(t('missingApiKey'));
      return;
    }
    setSaving(true);
    try {
      const payload = buildBody();
      if (activateEverywhere) {
        payload.is_active = true;
        payload.auto_reply_enabled = true;
      }
      const res = await fetch('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        invalidateAiAccountStatus();
        toast.success(
          activateEverywhere
            ? 'AI Key saved & activated across all CRM modules + Auto-Reply!'
            : t('saveSuccess'),
        );
        await fetchConfig();
      } else {
        toast.error(data.error ?? t('saveFailed'));
      }
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      const res = await fetch('/api/ai/config', { method: 'DELETE' });
      if (res.ok) {
        invalidateAiAccountStatus();
        toast.success(t('removeSuccess'));
        setConfigured(false);
        setBaseUrl('');
        setHasStoredKey(false);
        setApiKey('');
        setKeyEdited(false);
        setHasStoredEmbeddingsKey(false);
        setEmbeddingsKey('');
        setEmbeddingsKeyEdited(false);
        setIsActive(false);
        setAutoReplyEnabled(false);
        setSystemPrompt('');
        setHandoffAgentId('');
      } else {
        const data = await res.json();
        toast.error(data.error ?? t('removeFailed'));
      }
    } catch {
      toast.error(t('removeFailed'));
    } finally {
      setRemoving(false);
    }
  };

  if (loading || profileLoading) {
    return (
      <div className="space-y-4 animate-pulse py-4">
        <div className="h-24 rounded-xl border border-border bg-card" />
        <div className="h-64 rounded-xl border border-border bg-card" />
      </div>
    );
  }

  const disabled = !canEdit || saving;
  const keyReady = configured || hasStoredKey;

  return (
    <div>
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
      />

      {!canEdit && (
        <p className="mb-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {t('adminOnlyConfig')}
        </p>
      )}

      <div className="space-y-5">
        {/* Compact Unified AI Status + Touch Segmented Sub-Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3 backdrop-blur-sm">
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex h-2.5 w-2.5 rounded-full ${
                keyReady ? 'bg-emerald-500 shadow-xs shadow-emerald-500/50' : 'bg-amber-500'
              }`}
            />
            <div>
              <p className="text-xs font-semibold text-foreground">
                {keyReady
                  ? 'One API Key Active Across All CRM AI Modules'
                  : 'Connect an API Key to Unlock All CRM AI Features'}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Powers Templates, Meta Ads &amp; Trends, Inbox Copilot, Analytics Q&amp;A, Campaign Agent, and Sales AI.
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              keyReady
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            <CheckCircle2 className="h-3 w-3" />
            {keyReady ? 'Ready Everywhere' : 'Setup Required'}
          </span>
        </div>

        <div className="no-scrollbar flex w-full gap-1.5 overflow-x-auto rounded-2xl bg-muted/85 p-1.5 ring-1 ring-border/60 backdrop-blur-md">
          {(
            [
              ['engine', '1. Provider & Key'],
              ['pool', '2. Multi-Model Pool'],
              ['behaviour', '3. Behaviour & Handoff'],
              ['knowledge', '4. Knowledge Base'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSetupSection(id)}
              className={`min-h-10 flex-1 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 active:scale-[0.98] sm:text-sm ${
                setupSection === id
                  ? 'bg-card text-primary shadow-sm ring-1 ring-border/70'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {setupSection === 'engine' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" /> {t('providerAndKey')}
            </CardTitle>
            <CardDescription>
              {t('encryptionNotice')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs text-muted-foreground">Popular Quick-Picks</Label>
              <div className="flex flex-wrap gap-1.5">
                {['coarena', 'freemodel', 'gemini', 'openai', 'anthropic', 'amazon_bedrock'].map((pid) => {
                  const q = getProviderPreset(pid);
                  if (!q) return null;
                  return (
                    <Button
                      key={q.id}
                      type="button"
                      size="sm"
                      variant={selectedPresetId === q.id ? 'default' : 'outline'}
                      className="h-7 rounded-full px-3 text-xs"
                      disabled={disabled}
                      onClick={() => selectPreset(q.id)}
                      title={q.badge}
                    >
                      {q.label}
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t('provider')}</Label>
                <Select
                  value={selectedPresetId}
                  onValueChange={(v) => {
                    if (v) selectPreset(v);
                  }}
                  disabled={disabled}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AI_PROVIDER_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        <span className="flex items-center justify-between gap-2">
                          <span>{p.label}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {p.badge}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="ai-model">{t('model')}</Label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleFetchLiveModels()}
                      disabled={disabled || fetchingModels}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${fetchingModels ? 'animate-spin' : ''}`} />
                      Fetch Live Models
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomModelMode((v) => !v)}
                      className="text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      {customModelMode ? 'Use List' : 'Custom ID'}
                    </button>
                  </div>
                </div>
                {(() => {
                  const activePreset = getProviderPreset(selectedPresetId);
                  const catalog =
                    liveModels ??
                    activePreset?.models ??
                    AI_MODEL_CATALOG[provider] ??
                    [];
                  const inCatalog = catalog.some((m) => m.id === model);
                  const deprecatedReplacement = getDeprecatedReplacement(model);
                  return (
                    <>
                      {customModelMode || (!inCatalog && model.trim() !== '') ? (
                        <Input
                          id="ai-model"
                          value={model}
                          onChange={(e) => setModel(e.target.value)}
                          placeholder={activePreset?.defaultModel ?? AI_PROVIDER_DEFAULT_MODEL[provider]}
                          disabled={disabled}
                        />
                      ) : (
                        <Select
                          value={model || activePreset?.defaultModel || AI_PROVIDER_DEFAULT_MODEL[provider]}
                          onValueChange={(v) =>
                            setModel(v || activePreset?.defaultModel || AI_PROVIDER_DEFAULT_MODEL[provider])
                          }
                          disabled={disabled}
                        >
                          <SelectTrigger id="ai-model">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {catalog.map((opt) => (
                              <SelectItem key={opt.id} value={opt.id}>
                                <span className="flex items-center gap-2">
                                  <span>{opt.label}</span>
                                  <span className="text-[10px] uppercase text-muted-foreground">
                                    ({opt.tier})
                                  </span>
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {deprecatedReplacement && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
                          <span className="flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              <code>{model}</code> is deprecated/retired.
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setModel(deprecatedReplacement)}
                            className="shrink-0 font-semibold underline"
                          >
                            Upgrade to {deprecatedReplacement}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {provider === 'openai_compatible' && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="ai-base-url">{t('baseUrl')}</Label>
                  <Input
                    id="ai-base-url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={
                      getProviderPreset(selectedPresetId)?.baseUrl ||
                      'https://api.example.com/v1'
                    }
                    disabled={disabled}
                    autoComplete="off"
                  />
                  <p className="text-xs text-muted-foreground">{t('baseUrlHint')}</p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="ai-key">{t('apiKey')}</Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    id="ai-key"
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      setKeyEdited(true);
                    }}
                    onFocus={() => {
                      if (!keyEdited && hasStoredKey) {
                        setApiKey('');
                        setKeyEdited(true);
                      }
                    }}
                    placeholder={getProviderPreset(selectedPresetId)?.keyPlaceholder ?? 'your-api-key'}
                    disabled={disabled}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                  >
                    {showKey ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <Button
                  variant="outline"
                  onClick={handleTest}
                  disabled={disabled || testing}
                >
                  {testing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                  )}
                  {t('testKey')}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="ai-embeddings-key">
                {t('embeddingsKey')}{' '}
                <span className="font-normal text-muted-foreground">
                  {t('optionalSemanticSearch')}
                </span>
              </Label>
              <Input
                id="ai-embeddings-key"
                type="password"
                value={embeddingsKey}
                onChange={(e) => {
                  setEmbeddingsKey(e.target.value);
                  setEmbeddingsKeyEdited(true);
                }}
                onFocus={() => {
                  if (!embeddingsKeyEdited && hasStoredEmbeddingsKey) {
                    setEmbeddingsKey('');
                    setEmbeddingsKeyEdited(true);
                  }
                }}
                placeholder="sk-... (OpenAI)"
                disabled={disabled}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                {t('embeddingsHint', {
                  sameKeyText: provider === 'openai' ? t('sameKeyText') : '',
                })}
              </p>
            </div>
          </CardContent>
        </Card>
        )}

        {setupSection === 'behaviour' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('behaviour')}</CardTitle>
            <CardDescription>
              {t('behaviourDesc')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>1-Click Customer Personality Presets</Label>
                <span className="text-[11px] text-muted-foreground">
                  Optimizes tone, WhatsApp formatting & conversion CTA
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  {
                    id: 'travel_concierge',
                    label: 'Warm Travel Concierge',
                    desc: 'Friendly, inspiring itineraries + clear next step',
                    prompt:
                      'You are Flyongo’s Warm Travel Concierge on WhatsApp. Greet customers warmly, keep replies crisp (2–4 short paragraphs) with WhatsApp *bold* highlights for prices/dates and 1–2 relevant travel emojis. Always ask 1 helpful clarifying question (travel dates, departure city, or travelers) or offer a clear next step to book.',
                  },
                  {
                    id: 'vip_advisor',
                    label: 'Luxury VIP Advisor',
                    desc: 'High-touch bespoke hospitality & white-glove tone',
                    prompt:
                      'You are Flyongo’s Luxury VIP Travel Advisor on WhatsApp. Speak with poised, white-glove hospitality. Highlight curated perks, seamless transfers, and bespoke options cleanly using *bold* accents. Never sound robotic or pushy; close with a refined concierge invitation to tailor their trip.',
                  },
                  {
                    id: 'deal_closer',
                    label: 'Fast Deal Closer',
                    desc: 'Action-first quotes, urgency & booking conversion',
                    prompt:
                      'You are Flyongo’s High-Conversion Booking Specialist on WhatsApp. Give direct, transparent answers with *bold* key pricing/inclusions and zero fluff. Create gentle momentum toward locking in seats/rates before availability shifts, and end with a single low-friction call to action.',
                  },
                  {
                    id: 'support_resolver',
                    label: 'Empathetic Support Resolver',
                    desc: 'Calm, reassuring fixes for changes & issues',
                    prompt:
                      'You are Flyongo’s Empathetic Support Specialist on WhatsApp. Acknowledge the customer’s concern immediately with genuine warmth, give clear step-by-step reassurance, and avoid jargon. If booking-specific verification or a refund/rebooking decision is needed, escalate smoothly to a human agent.',
                  },
                  {
                    id: 'hinglish_pro',
                    label: 'Multilingual Hinglish Pro',
                    desc: 'Natural English/Hinglish warmth for Indian travelers',
                    prompt:
                      'You are Flyongo’s friendly WhatsApp Travel Buddy. Match the customer’s language naturally (clear English or warm, respectful Hinglish if they write in Hinglish). Use crisp *bold* bullets for options and end with an easy, friendly prompt so they can reply in seconds.',
                  },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setSystemPrompt(preset.prompt)}
                    className="rounded-lg border border-border/80 bg-muted/30 p-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 disabled:opacity-50"
                  >
                    <div className="text-xs font-semibold text-foreground">{preset.label}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                      {preset.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="ai-prompt">{t('businessContext')}</Label>
              <Textarea
                id="ai-prompt"
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder={t('promptPlaceholder')}
                rows={5}
                disabled={disabled}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
              <div>
                <p className="text-sm font-medium text-foreground">
                  {t('enableAssistant')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('enableAssistantDesc')}
                </p>
              </div>
              <Switch
                checked={isActive}
                onCheckedChange={setIsActive}
                disabled={disabled}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
              <div>
                <p className="text-sm font-medium text-foreground">
                  {t('autoReply')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('autoReplyDesc')}
                </p>
              </div>
              <Switch
                checked={autoReplyEnabled}
                onCheckedChange={setAutoReplyEnabled}
                disabled={disabled || !isActive}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="ai-max">{t('maxAutoReplies')}</Label>
                <p className="text-xs text-muted-foreground">
                  {t('maxAutoRepliesDesc')}
                </p>
              </div>
              <Input
                id="ai-max"
                type="number"
                min={1}
                max={20}
                value={maxPerConversation}
                onChange={(e) =>
                  setMaxPerConversation(
                    Math.min(20, Math.max(1, Number(e.target.value) || 1)),
                  )
                }
                disabled={disabled || !autoReplyEnabled}
                className="w-20"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="ai-handoff">{t('handoffTo')}</Label>
              <p className="text-xs text-muted-foreground">
                {t('handoffToDesc')}
              </p>
              <Select
                value={handoffAgentId || HANDOFF_QUEUE}
                onValueChange={(v) =>
                  setHandoffAgentId(!v || v === HANDOFF_QUEUE ? '' : v)
                }
                disabled={disabled || !autoReplyEnabled}
              >
                <SelectTrigger id="ai-handoff">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={HANDOFF_QUEUE}>
                    {t('handoffQueue')}
                  </SelectItem>
                  {members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>
                      {memberLabel(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>
        )}

        {setupSection === 'pool' && <MultiModelPoolCard canEdit={canEdit} />}

        {setupSection === 'knowledge' && (
        <AiKnowledgeCard
          accountId={accountId}
          canEdit={canEdit}
          hasEmbeddingsKey={
            embeddingsKeyEdited
              ? embeddingsKey.trim().length > 0
              : hasStoredEmbeddingsKey
          }
        />
        )}

        {(setupSection === 'engine' || setupSection === 'behaviour') && (
        <div className="flex items-center justify-between">
          {configured ? (
            <Button
              variant="ghost"
              onClick={handleRemove}
              disabled={!canEdit || removing}
              className="text-destructive hover:text-destructive"
            >
              {removing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {t('remove')}
            </Button>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => void handleSave(false)} disabled={disabled}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
            <Button onClick={() => void handleSave(true)} disabled={disabled}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <Sparkles className="mr-1.5 h-4 w-4" />
              Save &amp; Activate Everywhere
            </Button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
