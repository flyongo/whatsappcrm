'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Layers, Loader2, Plus, Trash2, CheckCircle2, PauseCircle, FlaskConical, Eye, EyeOff, RefreshCw, Sparkles, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AI_PROVIDER_PRESETS, getProviderPreset, type AiModelOption } from '@/lib/ai/models';

interface PoolConnector {
  id: string;
  name: string;
  provider: string;
  category: string;
  is_active: boolean;
  config?: {
    model?: string;
    base_url?: string;
  };
}

export function MultiModelPoolCard({ canEdit }: { canEdit: boolean }) {
  const [pool, setPool] = useState<PoolConnector[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [testingNewKey, setTestingNewKey] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);

  const [presetId, setPresetId] = useState('amazon_bedrock');
  const [modelId, setModelId] = useState('amazon.ergo-1.0');
  const [baseUrl, setBaseUrl] = useState('https://bedrock-mantle.us-east-1.api.aws/v1');
  const [apiKey, setApiKey] = useState('');
  const [customModelMode, setCustomModelMode] = useState(false);
  const [liveModels, setLiveModels] = useState<AiModelOption[] | null>(null);
  const [fetchingLive, setFetchingLive] = useState(false);

  const loadPool = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/connectors', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      const list = Array.isArray(data.connectors) ? (data.connectors as PoolConnector[]) : [];
      setPool(list.filter((c) => c.category === 'llm_fallback'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPool();
  }, [loadPool]);

  // Handle OpenRouter OAuth PKCE callback (?code=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const verifier = window.sessionStorage.getItem('openrouter_pkce_verifier');
    if (!code || !verifier) return;
    window.sessionStorage.removeItem('openrouter_pkce_verifier');
    params.delete('code');
    const cleanSearch = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`,
    );

    void (async () => {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            code_verifier: verifier,
            code_challenge_method: 'S256',
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { key?: string };
        if (!res.ok || !data.key) {
          toast.error('OpenRouter OAuth login did not return a key');
          return;
        }
        selectPreset('openrouter');
        setApiKey(data.key);
        toast.success('Connected with OpenRouter! Click "Fetch Live" or "Auto-Save" to activate models.');
      } catch {
        toast.error('Failed to complete OpenRouter OAuth exchange');
      }
    })();
  }, []);

  async function startOpenRouterOAuth() {
    try {
      const bytes = new Uint8Array(32);
      window.crypto.getRandomValues(bytes);
      const verifier = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const digest = await window.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(verifier),
      );
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      window.sessionStorage.setItem('openrouter_pkce_verifier', verifier);
      const callbackUrl = `${window.location.origin}/agents`;
      window.location.href = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`;
    } catch {
      toast.error('Unable to start OpenRouter browser login');
    }
  }

  function selectPreset(id: string) {
    const found = AI_PROVIDER_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPresetId(found.id);
    setModelId(found.defaultModel);
    setBaseUrl(found.baseUrl);
    setLiveModels(null);
  }

  async function handleFetchLiveModels(autoSave = false) {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (!apiKey.trim() && preset.id !== 'ollama') {
      toast.error('Paste the API key first to fetch live models');
      return;
    }
    setFetchingLive(true);
    try {
      const res = await fetch('/api/ai/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: preset.provider,
          api_key: apiKey.trim() || undefined,
          base_url: preset.provider === 'openai_compatible' ? baseUrl.trim() : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.models) || data.models.length === 0) {
        toast.error(data.error ?? 'Could not fetch live models from provider');
        return;
      }
      const fetched = data.models as AiModelOption[];
      setLiveModels(fetched);
      setCustomModelMode(false);
      setModelId(fetched[0].id);

      if (autoSave) {
        const existingKeys = new Set(
          pool.map((p) => `${p.provider}|${p.config?.model ?? ''}|${p.config?.base_url ?? ''}`),
        );
        const picks: AiModelOption[] = [];
        const flagship = fetched.find((m) => m.tier === 'flagship') ?? fetched[0];
        const fast = fetched.find((m) => m.tier === 'fast' && m.id !== flagship?.id);
        if (flagship) picks.push(flagship);
        if (fast) picks.push(fast);
        let savedCount = 0;
        for (const m of picks) {
          const dupKey = `${preset.connectorProvider}|${m.id}|${baseUrl.trim()}`;
          if (existingKeys.has(dupKey)) continue;
          const addRes = await fetch('/api/connectors', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              category: 'llm_fallback',
              provider: preset.connectorProvider,
              name: `${preset.label} · ${m.id}`,
              is_active: true,
              config: {
                model: m.id,
                ...(baseUrl.trim() ? { base_url: baseUrl.trim() } : {}),
              },
              secrets: { api_key: apiKey.trim() || 'ollama' },
            }),
          });
          if (addRes.ok) savedCount += 1;
        }
        if (savedCount > 0) {
          await loadPool();
          toast.success(`Fetched ${fetched.length} live models & auto-saved ${savedCount} to active pool!`);
        } else {
          toast.info(`Loaded ${fetched.length} live models (top models already in pool)`);
        }
      } else {
        toast.success(
          data.usedLive
            ? `Loaded ${fetched.length} live models from ${preset.label}`
            : `Loaded ${fetched.length} active models`,
        );
      }
    } finally {
      setFetchingLive(false);
    }
  }

  async function handleTestNewKey() {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (!modelId.trim()) {
      toast.error('Select or enter a model ID first');
      return;
    }
    if (!apiKey.trim() && preset.id !== 'ollama') {
      toast.error('Paste the API key to test');
      return;
    }
    if (preset.provider === 'openai_compatible' && !baseUrl.trim()) {
      toast.error('Base URL is required for OpenAI-compatible providers');
      return;
    }

    setTestingNewKey(true);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: preset.provider,
          model: modelId.trim(),
          api_key: apiKey.trim() || 'ollama',
          ...(preset.provider === 'openai_compatible' ? { base_url: baseUrl.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? `API key test failed for ${preset.label}`);
        return;
      }
      toast.success(`${preset.label} (${modelId.trim()}) API key verified!`);
    } finally {
      setTestingNewKey(false);
    }
  }

  async function handleTestAllPool() {
    if (pool.length === 0) return;
    setTestingAll(true);
    let passed = 0;
    let failed = 0;
    try {
      for (const item of pool) {
        setTestingId(item.id);
        const res = await fetch(`/api/connectors/${item.id}/test`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          passed += 1;
        } else {
          failed += 1;
          toast.error(data.error || `Test failed for ${item.name}`);
        }
      }
      if (passed > 0 && failed === 0) {
        toast.success(`All ${passed} pool ${passed === 1 ? 'model' : 'models'} verified live!`);
      } else if (passed > 0) {
        toast.warning(`${passed} passed, ${failed} failed in pool check`);
      }
    } finally {
      setTestingId(null);
      setTestingAll(false);
    }
  }

  async function handleAddModel() {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (!modelId.trim()) {
      toast.error('Enter a model ID');
      return;
    }
    if (!apiKey.trim() && preset.id !== 'ollama') {
      toast.error('Paste the API key for this provider');
      return;
    }
    setAdding(true);
    try {
      const res = await fetch('/api/connectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'llm_fallback',
          provider: preset.connectorProvider,
          name: `${preset.label} · ${modelId.trim()}`,
          is_active: true,
          config: {
            model: modelId.trim(),
            ...(baseUrl.trim() ? { base_url: baseUrl.trim() } : {}),
          },
          secrets: {
            api_key: apiKey.trim() || 'ollama',
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to add model to pool');
        return;
      }
      toast.success(`Added ${modelId.trim()} to Multi-Model Ensemble Pool`);
      setApiKey('');
      await loadPool();
    } finally {
      setAdding(false);
    }
  }

  async function toggleActive(item: PoolConnector, nextActive: boolean) {
    const res = await fetch(`/api/connectors/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: nextActive }),
    });
    if (res.ok) {
      setPool((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, is_active: nextActive } : p)),
      );
      toast.success(nextActive ? `${item.name} activated` : `${item.name} paused`);
    }
  }

  async function removeEntry(id: string) {
    const res = await fetch(`/api/connectors/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setPool((prev) => prev.filter((p) => p.id !== id));
      toast.success('Removed model from ensemble pool');
    }
  }

  async function testEntry(item: PoolConnector) {
    setTestingId(item.id);
    try {
      const res = await fetch(`/api/connectors/${item.id}/test`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        toast.success(data.detail || `${item.name} is ready`);
      } else {
        toast.error(data.error || `Test failed for ${item.name}`);
      }
    } finally {
      setTestingId(null);
    }
  }

  const activeCount = pool.filter((p) => p.is_active).length;

  return (
    <Card className="border-indigo-500/30 bg-indigo-500/5">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="h-4 w-4 text-indigo-400" />
            Multi-Model Active Pool &amp; Best-Answer Ensemble
          </CardTitle>
          <div className="flex items-center gap-2">
            {canEdit && pool.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-[11px]"
                disabled={testingAll || testingId !== null}
                onClick={() => void handleTestAllPool()}
              >
                {testingAll ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <FlaskConical className="mr-1 h-3 w-3" />
                )}
                Test All Pool
              </Button>
            )}
            <Badge variant="outline" className="border-indigo-400/40 bg-indigo-500/10 text-xs text-indigo-300">
              {activeCount} Pool {activeCount === 1 ? 'Model' : 'Models'} Active
            </Badge>
          </div>
        </div>
        <CardDescription className="text-xs">
          Attach multiple providers &amp; models (Amazon Bedrock Ergo/Nova, Gemini 4, GPT-6, Claude 5.5, Grok 4.7, DeepSeek V4, Mistral, Cohere, Kimi, OpenRouter, Groq, Fireworks, Perplexity, Ollama). When 2+ models are active, the CRM runs them in parallel, provides automatic failover, and selects the single best answer &amp; suggestion.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading active model pool...
          </div>
        ) : pool.length > 0 ? (
          <div className="space-y-2">
            {pool.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card/80 px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    {item.is_active ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <PauseCircle className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate font-semibold text-foreground">{item.name}</span>
                    <Badge variant="secondary" className="text-[10px]">
                      {item.provider}
                    </Badge>
                  </div>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    Model: {item.config?.model || 'default'}
                    {item.config?.base_url ? ` · ${item.config.base_url}` : ''}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[11px]"
                      disabled={testingId === item.id}
                      onClick={() => void testEntry(item)}
                    >
                      {testingId === item.id ? (
                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                      ) : (
                        <FlaskConical className="mr-1 h-3 w-3" />
                      )}
                      Test
                    </Button>
                    <Switch
                      checked={item.is_active}
                      onCheckedChange={(v) => void toggleActive(item, v)}
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => void removeEntry(item.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
            No extra pool models added yet. Add a second provider below to enable parallel Best-Answer Ensemble &amp; automatic failover.
          </p>
        )}

        {canEdit && (
          <div className="space-y-3 rounded-xl border border-border/70 bg-background/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs font-semibold">Add Active Model to Ensemble Pool</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-[11px]"
                onClick={() => void startOpenRouterOAuth()}
              >
                <KeyRound className="mr-1.5 h-3 w-3 text-primary" />
                1-Click Login with OpenRouter (GPT / Claude / Gemini)
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Use <strong>1-Click Login with OpenRouter</strong> for browser OAuth access to GPT, Claude, Gemini, Grok &amp; DeepSeek without copying keys, or paste any provider API key below. <em>(Direct consumer chatgpt.com / gemini.google.com logins do not offer third-party API OAuth.)</em>
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[11px]">Provider</Label>
                <Select
                  value={presetId}
                  onValueChange={(v) => {
                    if (v) selectPreset(v);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AI_PROVIDER_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        <span className="flex items-center justify-between gap-2">
                          <span>{p.label}</span>
                          <span className="text-[10px] text-muted-foreground">{p.badge}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-[11px]">Model ID</Label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={fetchingLive}
                      onClick={() => void handleFetchLiveModels(false)}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {fetchingLive ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-2.5 w-2.5" />
                      )}
                      Fetch Live
                    </button>
                    <button
                      type="button"
                      disabled={fetchingLive}
                      onClick={() => void handleFetchLiveModels(true)}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline disabled:opacity-50"
                      title="Fetch live models and automatically save top flagship + fast models to the active pool"
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      Auto-Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomModelMode((v) => !v)}
                      className="text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      {customModelMode ? 'Use List' : 'Custom'}
                    </button>
                  </div>
                </div>
                {(() => {
                  const activePreset = getProviderPreset(presetId);
                  const models = liveModels && liveModels.length > 0 ? liveModels : (activePreset?.models ?? []);
                  const inList = models.some((m) => m.id === modelId);
                  if (customModelMode || (!inList && modelId.trim() !== '')) {
                    return (
                      <Input
                        value={modelId}
                        onChange={(e) => setModelId(e.target.value)}
                        placeholder={activePreset?.defaultModel || 'model-id'}
                      />
                    );
                  }
                  return (
                    <Select
                      value={modelId || activePreset?.defaultModel || ''}
                      onValueChange={(v) => setModelId(v || activePreset?.defaultModel || '')}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {models.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  );
                })()}
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px]">API Key</Label>
                <div className="relative">
                  <Input
                    type={showApiKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={getProviderPreset(presetId)?.keyPlaceholder ?? 'Paste API key...'}
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                  >
                    {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px]">Base URL (optional / OpenAI-compat)</Label>
                <Input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={getProviderPreset(presetId)?.baseUrl || 'https://...'}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleTestNewKey()}
                disabled={testingNewKey || adding}
              >
                {testingNewKey ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="mr-1.5 h-3.5 w-3.5" />
                )}
                Test API Key
              </Button>
              <Button type="button" size="sm" onClick={() => void handleAddModel()} disabled={adding || testingNewKey}>
                {adding ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                )}
                Add Active Model to Pool
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
