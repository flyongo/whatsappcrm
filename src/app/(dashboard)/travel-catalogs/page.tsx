'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  History,
  Layers,
  Loader2,
  MapPin,
  Plane,
  Play,
  RefreshCw,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';

type CatalogTab =
  | 'overview'
  | 'flights'
  | 'destinations'
  | 'hotels'
  | 'storefront'
  | 'inventory'
  | 'feeds'
  | 'jobs'
  | 'diagnostics'
  | 'audit'
  | 'analytics'
  | 'settings';

interface CatalogRow {
  id: string;
  catalog_id: string;
  name: string;
  vertical: 'flights' | 'destinations' | 'hotels';
  business_id: string;
  app_id: string;
  connectivity_status: string;
  read_verified: boolean;
  write_verified: boolean;
  inventory_count: number;
  feed_count: number;
  sync_enabled: boolean;
  require_publication_approval: boolean;
  freshness_limit_hours: number;
  last_verified_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
}

interface InventoryRow {
  id: string;
  catalog_ref: string;
  vertical: 'flights' | 'destinations' | 'hotels';
  external_item_id: string;
  title: string;
  status: string;
  price_amount: number | null;
  currency: string;
  available: boolean;
  booking_url: string | null;
  validation_errors: string[];
  updated_at: string;
}

const TABS: Array<{ id: CatalogTab; label: string; icon: typeof Layers }> = [
  { id: 'overview', label: 'Overview', icon: Layers },
  { id: 'flights', label: 'Flights', icon: Plane },
  { id: 'destinations', label: 'Destinations', icon: MapPin },
  { id: 'hotels', label: 'Hotels', icon: Building2 },
  { id: 'storefront', label: 'Native WA Storefront', icon: ShoppingBag },
  { id: 'inventory', label: 'Inventory Management', icon: Database },
  { id: 'feeds', label: 'Data Sources & Feeds', icon: FileSpreadsheet },
  { id: 'jobs', label: 'Synchronization Jobs', icon: RefreshCw },
  { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
  { id: 'audit', label: 'Audit Logs', icon: History },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

const STATUS_BADGE: Record<string, string> = {
  connected: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  read_verified: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  write_verified: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  empty_inventory: 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400',
  sync_active: 'border-[#290DAD]/40 bg-[#290DAD]/10 text-[#290DAD] dark:text-indigo-300',
  permission_denied: 'border-[#ED4D35]/40 bg-[#ED4D35]/10 text-[#ED4D35]',
  config_error: 'border-[#ED4D35]/40 bg-[#ED4D35]/10 text-[#ED4D35]',
  policy_restricted: 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300',
  unknown: 'border-border bg-muted text-muted-foreground',
};

export default function MetaTravelCatalogsPage() {
  const [tab, setTab] = useState<CatalogTab>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [catalogs, setCatalogs] = useState<CatalogRow[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [feeds, setFeeds] = useState<Array<Record<string, unknown>>>([]);
  const [jobs, setJobs] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [storefrontData, setStorefrontData] = useState<{
    storefront: Record<string, unknown> | null;
    wabaLinks: Array<Record<string, unknown>>;
    legacyConflictCatalogId: string;
    legacyEscalationTemplate: string;
    liveWriteEnabled: boolean;
    proposedStorefrontConfig?: {
      catalogName: string;
      vertical: string;
      targetWabaId: string;
      targetPhoneNumberId: string;
      sections: string[];
      complianceNotes: string[];
    };
  } | null>(null);

  // Quick test-item draft form
  const [draftVertical, setDraftVertical] = useState<'flights' | 'destinations' | 'hotels'>('flights');
  const [draftId, setDraftId] = useState('FLY-DEL-DXB-001');
  const [draftTitle, setDraftTitle] = useState('DEL -> DXB');
  const [draftPrice, setDraftPrice] = useState('14500');
  const [draftCurrency] = useState('INR');
  const [draftUrl, setDraftUrl] = useState('https://flyongo.com/flights/DEL-DXB');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/travel-catalogs', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setCatalogs(data.catalogs ?? []);
        setInventory(data.inventory ?? []);
        setFeeds(data.feeds ?? []);
        setJobs(data.jobs ?? []);
        setAuditLogs(data.auditLogs ?? []);
      }
      const sfRes = await fetch('/api/travel-catalogs/storefront', { cache: 'no-store' });
      if (sfRes.ok) {
        const sfJson = await sfRes.json().catch(() => null);
        if (sfJson) setStorefrontData(sfJson);
      }
    } catch {
      toast.error('Failed to load Meta Travel Catalogs');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleVerifyStorefront = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/travel-catalogs/storefront', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Storefront verification failed');
      toast.success(`Storefront checked: ${data.result?.overall_status ?? 'verified'}`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Storefront verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedVerified = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/travel-catalogs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed_verified' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to seed catalogs');
      toast.success('Seeded 3 verified Meta Travel Catalogs (Flights, Destinations, Hotels)');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Seed failed');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAll = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/travel-catalogs/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Verification failed');
      toast.success(`Verified ${(data.results ?? []).length} catalog(s) against Meta Graph API v27.0`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDraftItem = async () => {
    const cat = catalogs.find((c) => c.vertical === draftVertical);
    if (!cat) {
      toast.error(`Seed or configure the ${draftVertical} catalog first.`);
      return;
    }
    setBusy(true);
    try {
      const item =
        draftVertical === 'flights'
          ? {
              external_item_id: draftId,
              orig_airport: 'DEL',
              dest_airport: 'DXB',
              airline_code: 'EK',
              departure_date: new Date(Date.now() + 7 * 86400_000).toISOString(),
              price_amount: Number(draftPrice),
              currency: draftCurrency,
              available: true,
              last_price_verified_at: new Date().toISOString(),
              booking_url: draftUrl,
            }
          : draftVertical === 'destinations'
            ? {
                external_item_id: draftId,
                name: draftTitle,
                country: 'UAE',
                price_amount: Number(draftPrice),
                currency: draftCurrency,
                available: true,
                last_price_verified_at: new Date().toISOString(),
                booking_url: draftUrl,
                image_url: 'https://flyongo.com/assets/dubai.jpg',
              }
            : {
                external_item_id: draftId,
                name: draftTitle,
                addr1: 'Sheikh Zayed Road',
                city: 'Dubai',
                country: 'UAE',
                price_amount: Number(draftPrice),
                currency: draftCurrency,
                available: true,
                last_price_verified_at: new Date().toISOString(),
                booking_url: draftUrl,
                image_url: 'https://flyongo.com/assets/hotel.jpg',
              };

      const res = await fetch('/api/travel-catalogs/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalog_ref: cat.id,
          vertical: draftVertical,
          title: draftTitle,
          item,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save inventory item');
      toast.success(`Saved ${draftId} (${data.item?.status}) — validated without publishing`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDryRunSync = async (catalogRowId: string) => {
    setBusy(true);
    try {
      const res = await fetch('/api/travel-catalogs/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalog_ref: catalogRowId, mode: 'dry_run' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Dry-run failed');
      toast.success(`Dry-run completed: ${data.result?.succeeded ?? 0} item(s) validated`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Dry-run failed');
    } finally {
      setBusy(false);
    }
  };

  const filteredInventory = useMemo(() => {
    if (tab === 'flights' || tab === 'destinations' || tab === 'hotels') {
      return inventory.filter((i) => i.vertical === tab);
    }
    return inventory;
  }, [inventory, tab]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#290DAD] text-white shadow-sm">
              <Layers className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Meta Travel Catalogs
              </h1>
              <p className="text-xs text-muted-foreground">
                Multi-Catalog Travel Inventory (Flights, Destinations, Hotels) · Graph API v27.0
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void handleSeedVerified()}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5 text-[#FF6045]" />
            Seed 3 Verified Catalogs
          </Button>
          <Button
            type="button"
            size="sm"
            className="bg-[#290DAD] text-white hover:bg-[#290DAD]/90"
            disabled={busy}
            onClick={() => void handleVerifyAll()}
          >
            {busy ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
            )}
            Verify Live with Meta
          </Button>
        </div>
      </div>

      {/* 11-Tab Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={active ? 'default' : 'ghost'}
              className={active ? 'bg-[#290DAD] text-white hover:bg-[#290DAD]/90' : ''}
              onClick={() => setTab(item.id)}
            >
              <Icon className="mr-1.5 h-3.5 w-3.5" />
              {item.label}
            </Button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-[#290DAD]" />
        </div>
      ) : (
        <>
          {(tab === 'overview' || tab === 'diagnostics') && (
            <div className="space-y-4">
              {catalogs.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center space-y-3">
                    <p className="text-sm font-medium text-foreground">
                      No Meta Travel Catalogs configured yet.
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Click <strong>Seed 3 Verified Catalogs</strong> to register FLYONGO
                      Flights (<code>1436591104894273</code>), Destinations (
                      <code>1159414086477789</code>), and Hotels (
                      <code>1138599052372304</code>).
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-4 md:grid-cols-3">
                  {catalogs.map((cat) => (
                    <Card key={cat.id} className="border-border bg-card">
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <CardTitle className="text-base">{cat.name}</CardTitle>
                            <CardDescription className="font-mono text-[11px]">
                              ID: {cat.catalog_id} · {cat.vertical}
                            </CardDescription>
                          </div>
                          <Badge
                            variant="outline"
                            className={STATUS_BADGE[cat.connectivity_status] ?? STATUS_BADGE.unknown}
                          >
                            {cat.connectivity_status}
                          </Badge>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3 text-xs">
                        <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/20 p-2.5">
                          <div>
                            <span className="text-muted-foreground">Meta Items:</span>{' '}
                            <strong className="text-foreground">{cat.inventory_count}</strong>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Feeds:</span>{' '}
                            <strong className="text-foreground">{cat.feed_count}</strong>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Read:</span>{' '}
                            <strong>{cat.read_verified ? 'Verified' : 'Pending'}</strong>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Write:</span>{' '}
                            <strong>{cat.write_verified ? 'Verified' : 'Dry-Run'}</strong>
                          </div>
                        </div>
                        {cat.last_error && (
                          <p className="flex items-start gap-1.5 text-[11px] text-[#ED4D35]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span>{cat.last_error}</span>
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            disabled={busy}
                            onClick={() => void handleDryRunSync(cat.id)}
                          >
                            <Play className="mr-1 h-3 w-3" />
                            Dry-Run Sync
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {(tab === 'flights' || tab === 'destinations' || tab === 'hotels' || tab === 'inventory') && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Add / Validate Travel Inventory Item (Draft — No Auto-Publish)
                  </CardTitle>
                  <CardDescription>
                    Validates freshness, HTTPS booking URL, currency, and Meta vertical
                    schema before storing.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-6">
                  <select
                    value={draftVertical}
                    onChange={(e) =>
                      setDraftVertical(e.target.value as 'flights' | 'destinations' | 'hotels')
                    }
                    className="h-9 rounded-md border border-border bg-muted px-2.5 text-base md:text-xs"
                  >
                    <option value="flights">Flights</option>
                    <option value="destinations">Destinations</option>
                    <option value="hotels">Hotels</option>
                  </select>
                  <Input
                    value={draftId}
                    onChange={(e) => setDraftId(e.target.value)}
                    placeholder="External ID"
                    className="h-9 text-base md:text-xs"
                  />
                  <Input
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="Title / Route"
                    className="h-9 text-base md:text-xs"
                  />
                  <Input
                    value={draftPrice}
                    onChange={(e) => setDraftPrice(e.target.value)}
                    placeholder="Price"
                    className="h-9 text-base md:text-xs"
                  />
                  <Input
                    value={draftUrl}
                    onChange={(e) => setDraftUrl(e.target.value)}
                    placeholder="https://..."
                    className="h-9 text-base md:text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="h-9 bg-[#FF6045] text-white hover:bg-[#ED4D35]"
                    disabled={busy}
                    onClick={() => void handleCreateDraftItem()}
                  >
                    Validate &amp; Save Draft
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Internal Inventory ({filteredInventory.length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {filteredInventory.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No inventory items yet for this view.
                    </p>
                  ) : (
                    <div className="divide-y divide-border rounded-lg border border-border">
                      {filteredInventory.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-foreground">{item.title}</p>
                            <p className="text-[11px] text-muted-foreground font-mono">
                              {item.external_item_id} · {item.vertical}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-medium">
                              {item.price_amount} {item.currency}
                            </span>
                            <Badge variant="outline">{item.status}</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {tab === 'storefront' && (
            <div className="space-y-4">
              <Card className="border-[#290DAD]/25 bg-[#FBF3E5]/40 dark:bg-card">
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base text-[#290DAD] dark:text-indigo-300">
                      <ShoppingBag className="h-4 w-4 text-[#FF6045]" />
                      Native WhatsApp Storefront &amp; WABA Linkage
                    </CardTitle>
                    <CardDescription>
                      Read-only Meta Cloud API v27.0 state for WABA 1837201667431153 &amp; Phone 1571598012695024.
                      Linkage, storefront visibility, and cart eligibility are tracked separately.
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    onClick={handleVerifyStorefront}
                    disabled={busy}
                    className="bg-[#290DAD] text-white hover:bg-[#290DAD]/90"
                  >
                    {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
                    Verify Storefront (Read-Only)
                  </Button>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-3 text-xs">
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-muted-foreground">Overall Storefront Status</p>
                    <p className="mt-1 font-semibold uppercase tracking-wide text-[#290DAD] dark:text-indigo-300">
                      {String(storefrontData?.storefront?.overall_status ?? 'not_configured')}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-muted-foreground">Storefront Visibility</p>
                    <p className="mt-1 font-semibold">
                      {storefrontData?.storefront?.storefront_active ? 'Visible (Show)' : 'Hidden / Not Linked'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-muted-foreground">Cart Eligibility</p>
                    <p className="mt-1 font-semibold">
                      {storefrontData?.storefront?.cart_active ? 'Enabled' : 'Disabled (Recommended for Travel)'}
                    </p>
                  </div>
                </CardContent>
              </Card>

              {storefrontData?.proposedStorefrontConfig && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">
                      Proposed Configuration: {storefrontData.proposedStorefrontConfig.catalogName} (Requires Owner Approval)
                    </CardTitle>
                    <CardDescription>
                      Live Meta writes are disabled. Vertical: {storefrontData.proposedStorefrontConfig.vertical} ·
                      Sections: {storefrontData.proposedStorefrontConfig.sections.join(', ')}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-1.5 text-xs text-muted-foreground">
                    {storefrontData.proposedStorefrontConfig.complianceNotes.map((note, idx) => (
                      <p key={idx}>• {note}</p>
                    ))}
                  </CardContent>
                </Card>
              )}

              <Card className="border-[#FF6045]/30">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm text-[#FF6045]">
                    <AlertTriangle className="h-4 w-4" />
                    Protected Legacy Catalog ({storefrontData?.legacyConflictCatalogId ?? '643257817184779'}) — Redacted Meta Escalation
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <pre className="max-h-56 overflow-auto rounded bg-muted p-3 text-[11px] leading-relaxed">
                    {storefrontData?.legacyEscalationTemplate ?? 'Loading escalation template...'}
                  </pre>
                </CardContent>
              </Card>
            </div>
          )}

          {tab === 'feeds' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Data Sources &amp; Feeds ({feeds.length})</CardTitle>
                <CardDescription>
                  CSV, XML, and authorized API feeds for Flights, Destinations, and Hotels.
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {feeds.length === 0
                  ? 'No external feeds configured yet. Use Inventory Management or API sync to stage items safely.'
                  : `${feeds.length} feed(s) configured.`}
              </CardContent>
            </Card>
          )}

          {tab === 'jobs' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Synchronization Jobs ({jobs.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {jobs.length === 0 ? (
                  <p className="text-muted-foreground">No sync jobs run yet.</p>
                ) : (
                  jobs.map((j, idx) => (
                    <div
                      key={String(j.id ?? idx)}
                      className="flex items-center justify-between rounded border border-border px-3 py-2"
                    >
                      <span>
                        Mode: <strong>{String(j.mode)}</strong> · {String(j.succeeded_items)}/{String(j.total_items)} succeeded
                      </span>
                      <Badge variant="outline">{String(j.status)}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {tab === 'audit' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Audit Logs ({auditLogs.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {auditLogs.map((log, idx) => (
                  <div
                    key={String(log.id ?? idx)}
                    className="flex items-center justify-between rounded border border-border px-3 py-1.5"
                  >
                    <span className="font-mono">{String(log.action)}</span>
                    <span className="text-muted-foreground">
                      {new Date(String(log.created_at)).toLocaleString()}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {(tab === 'analytics' || tab === 'settings') && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {tab === 'analytics'
                    ? 'Catalog Performance & Conversion Attribution'
                    : 'Catalog Freshness & Approval Guardrails'}
                </CardTitle>
                <CardDescription>
                  {tab === 'analytics'
                    ? 'Tracks event-to-inventory ID matching and conversion readiness without launching ad spend.'
                    : 'Legacy conflict catalog 643257817184779 is strictly isolated. Publication approval is enabled by default.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                <span>
                  Feature Flag: <code>NEXT_PUBLIC_ENABLE_META_TRAVEL_CATALOGS</code> ·{' '}
                  {catalogs.length} catalog(s) active.
                </span>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
