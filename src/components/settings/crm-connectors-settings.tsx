'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  Loader2,
  Megaphone,
  PlugZap,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  Workflow,
  XCircle,
} from 'lucide-react';
import { useCan } from '@/hooks/use-can';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  CRM_CONNECTOR_CATALOG,
  type ConnectorCatalogEntry,
  type CrmConnectorCategory,
  type CrmConnectorPublic,
} from '@/lib/connectors/types';

const CATEGORY_TABS: Array<{
  id: CrmConnectorCategory | 'all';
  label: string;
  icon: typeof Database;
}> = [
  { id: 'all', label: 'All Connectors', icon: PlugZap },
  { id: 'crm', label: 'CRM & Sheets', icon: Database },
  { id: 'ecommerce', label: 'E-Commerce', icon: ShoppingBag },
  { id: 'automation', label: 'n8n / Zapier / Make', icon: Workflow },
  { id: 'search_rag', label: 'Open-Source Search / RAG', icon: Globe },
  { id: 'ad_attribution', label: 'Meta CAPI Ads', icon: Megaphone },
  { id: 'llm_fallback', label: 'Open-Source & Cloud LLMs', icon: Cpu },
];

export function CrmConnectorsSettings() {
  const t = useTranslations('ConnectorsHub');
  const canEdit = useCan('edit-settings');

  const [connectors, setConnectors] = useState<CrmConnectorPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<CrmConnectorCategory | 'all'>('all');
  const [testingId, setTestingId] = useState<string | null>(null);

  // Add Connector Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<ConnectorCatalogEntry | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [configInputs, setConfigInputs] = useState<Record<string, string>>({});
  const [secretInputs, setSecretInputs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Live Web Search RAG tester
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<{
    provider: string;
    results: Array<{ title: string; url: string; snippet: string }>;
  } | null>(null);

  const loadConnectors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/connectors');
      const data = await res.json();
      if (res.ok) setConnectors(data.connectors ?? []);
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadConnectors();
  }, [loadConnectors]);

  function openAddModal(entry: ConnectorCatalogEntry) {
    setSelectedEntry(entry);
    setNameInput(entry.label);
    const defaults: Record<string, string> = {};
    if (entry.defaultBaseUrl) defaults.base_url = entry.defaultBaseUrl;
    setConfigInputs(defaults);
    setSecretInputs({});
    setDialogOpen(true);
  }

  async function handleSaveConnector() {
    if (!selectedEntry || !nameInput.trim()) return;
    setSaving(true);
    try {
      const res = await fetch('/api/connectors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: selectedEntry.category,
          provider: selectedEntry.provider,
          name: nameInput.trim(),
          config: configInputs,
          secrets: secretInputs,
          is_active: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('saveError'));
        return;
      }
      toast.success(t('saved'));
      setDialogOpen(false);
      await loadConnectors();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(conn: CrmConnectorPublic, active: boolean) {
    const res = await fetch(`/api/connectors/${conn.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: active }),
    });
    if (res.ok) {
      setConnectors((prev) =>
        prev.map((c) => (c.id === conn.id ? { ...c, is_active: active } : c)),
      );
    }
  }

  async function handleTest(conn: CrmConnectorPublic) {
    setTestingId(conn.id);
    try {
      const res = await fetch(`/api/connectors/${conn.id}/test`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        toast.success(`${conn.name}: ${data.message}`);
      } else {
        toast.error(`${conn.name}: ${data.message}`);
      }
      await loadConnectors();
    } finally {
      setTestingId(null);
    }
  }

  async function handleDelete(conn: CrmConnectorPublic) {
    const res = await fetch(`/api/connectors/${conn.id}`, { method: 'DELETE' });
    if (res.ok) {
      toast.success(t('deleted'));
      setConnectors((prev) => prev.filter((c) => c.id !== conn.id));
    }
  }

  async function handleLiveSearchTest() {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await fetch('/api/connectors/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setSearchResults({ provider: data.provider, results: data.results ?? [] });
      } else {
        toast.error(data.error ?? 'Search failed');
      }
    } finally {
      setSearching(false);
    }
  }

  const filteredConnectors =
    activeCategory === 'all'
      ? connectors
      : connectors.filter((c) => c.category === activeCategory);

  const filteredCatalog =
    activeCategory === 'all'
      ? CRM_CONNECTOR_CATALOG
      : CRM_CONNECTOR_CATALOG.filter((e) => e.category === activeCategory);

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <PlugZap className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">{t('title')}</h2>
          </div>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeCategory === tab.id;
            return (
              <Button
                key={tab.id}
                size="sm"
                variant={active ? 'default' : 'outline'}
                onClick={() => setActiveCategory(tab.id)}
              >
                <Icon className="mr-1.5 h-3.5 w-3.5" />
                {tab.label}
              </Button>
            );
          })}
        </div>
      </Card>

      {(activeCategory === 'all' || activeCategory === 'search_rag') && (
        <Card className="p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">{t('liveSearchTitle')}</h3>
              <p className="text-xs text-muted-foreground">{t('liveSearchDesc')}</p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. Dubai visa requirements Indian passport 2026"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleLiveSearchTest();
              }}
            />
            <Button onClick={() => void handleLiveSearchTest()} disabled={searching}>
              {searching ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Search className="mr-1.5 h-4 w-4" />
              )}
              {t('testSearchBtn')}
            </Button>
          </div>
          {searchResults && (
            <div className="mt-3 space-y-2 rounded-md border bg-muted/30 p-3 text-xs">
              <p className="font-medium">
                Provider used: <Badge variant="secondary">{searchResults.provider}</Badge>
              </p>
              {searchResults.results.length === 0 ? (
                <p className="text-muted-foreground">No results returned.</p>
              ) : (
                searchResults.results.slice(0, 3).map((r, idx) => (
                  <div key={idx} className="border-t pt-2">
                    <p className="font-medium text-foreground">{r.title}</p>
                    <p className="text-muted-foreground">{r.snippet}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </Card>
      )}

      {!loading && filteredConnectors.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">
            {t('connectedHeading')} ({filteredConnectors.length})
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {filteredConnectors.map((conn) => (
              <Card key={conn.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{conn.name}</span>
                      <Badge variant="outline">{conn.provider}</Badge>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {conn.last_test_status === 'ok' && (
                        <span className="inline-flex items-center gap-1 text-emerald-500">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                        </span>
                      )}
                      {conn.last_test_status === 'error' && (
                        <span className="inline-flex items-center gap-1 text-destructive">
                          <XCircle className="h-3.5 w-3.5" />{' '}
                          {conn.last_test_error?.slice(0, 60) || 'Error'}
                        </span>
                      )}
                      {conn.has_secrets && <Badge variant="secondary">Encrypted Keys Saved</Badge>}
                    </div>
                  </div>
                  {canEdit && (
                    <Switch
                      checked={conn.is_active}
                      onCheckedChange={(v) => void handleToggle(conn, v)}
                    />
                  )}
                </div>

                {canEdit && (
                  <div className="mt-3 flex items-center justify-end gap-2 border-t pt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={testingId === conn.id}
                      onClick={() => void handleTest(conn)}
                    >
                      {testingId === conn.id && (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      )}
                      {t('testConnection')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => void handleDelete(conn)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t('catalogHeading')}</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredCatalog.map((entry) => (
            <Card key={entry.provider} className="flex flex-col justify-between p-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-medium text-foreground">{entry.label}</span>
                  {entry.openSource && (
                    <Badge variant="secondary" className="text-[10px]">
                      Open Source
                    </Badge>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">{entry.description}</p>
              </div>
              {canEdit && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3 w-full"
                  onClick={() => openAddModal(entry)}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  {t('connectBtn')}
                </Button>
              )}
            </Card>
          ))}
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{selectedEntry?.label}</DialogTitle>
            <DialogDescription>{selectedEntry?.description}</DialogDescription>
          </DialogHeader>

          {selectedEntry && (
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium">{t('connectorName')}</label>
                <Input value={nameInput} onChange={(e) => setNameInput(e.target.value)} />
              </div>

              {selectedEntry.configFields.map((field) => (
                <div key={field.key}>
                  <label className="text-xs font-medium">{field.label}</label>
                  <Input
                    value={configInputs[field.key] ?? ''}
                    placeholder={field.placeholder}
                    onChange={(e) =>
                      setConfigInputs((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                  />
                </div>
              ))}

              {selectedEntry.secretFields.map((field) => (
                <div key={field.key}>
                  <label className="text-xs font-medium">{field.label}</label>
                  <Input
                    type="password"
                    value={secretInputs[field.key] ?? ''}
                    placeholder={field.placeholder}
                    onChange={(e) =>
                      setSecretInputs((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveConnector()} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('saveConnector')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
