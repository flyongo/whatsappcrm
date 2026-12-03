'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Bot,
  CheckCircle2,
  Loader2,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Wrench,
  Edit3,
} from 'lucide-react';
import { useCan } from '@/hooks/use-can';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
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
import type {
  AiSalesAgentRole,
  AiSalesAgentRow,
  AiSalesAgentTone,
  QualificationFieldSpec,
} from '@/lib/connectors/types';

const AVAILABLE_TOOLS = [
  { id: 'qualify_lead', label: 'Lead Qualification & Scoring' },
  { id: 'flight_search', label: 'Live Quoted Flight Search' },
  { id: 'negotiate_fare', label: 'Lowest Net Fare Negotiation' },
  { id: 'tour_catalog', label: 'Tour Packages Lookup' },
  { id: 'search_web', label: 'Live Open-Source Web / Visa RAG' },
  { id: 'create_booking', label: 'Create Booking + Payment Link' },
] as const;

interface AgentTemplate {
  name: string;
  role_type: AiSalesAgentRole;
  tone: AiSalesAgentTone;
  goal_prompt: string;
  qualification_fields: QualificationFieldSpec[];
  allowed_tools: string[];
  hot_lead_threshold: number;
  auto_sync_crm: boolean;
  auto_create_deal: boolean;
}

const STARTER_TEMPLATES: AgentTemplate[] = [
  {
    name: 'Travel Concierge & Flight Closer',
    role_type: 'travel_concierge',
    tone: 'multilingual_indian',
    goal_prompt:
      'Greet every inbound WhatsApp traveler warmly in their language (English, Hindi, or Hinglish), collect route, travel date, and passenger count, quote live fares or tour options, negotiate net fare if they compare OTA rates, and share an instant booking payment link once confirmed.',
    qualification_fields: [
      { key: 'origin', label: 'Origin City / Airport', required: true },
      { key: 'destination', label: 'Destination', required: true },
      { key: 'travel_date', label: 'Travel Date', required: true },
      { key: 'passengers', label: 'Passengers', required: true },
      { key: 'budget', label: 'Budget', required: false },
    ],
    allowed_tools: [
      'qualify_lead',
      'flight_search',
      'negotiate_fare',
      'tour_catalog',
      'search_web',
      'create_booking',
    ],
    hot_lead_threshold: 70,
    auto_sync_crm: true,
    auto_create_deal: true,
  },
  {
    name: 'B2B / OTA Price-Match Negotiator',
    role_type: 'sales_qualifier',
    tone: 'professional',
    goal_prompt:
      'When customers share an online OTA price or screenshot, acknowledge it confidently, extract flight route/date/quoted fare, run net fare negotiation across partner consolidators, and present a better confidential rate or human Travel Desk escalation.',
    qualification_fields: [
      { key: 'origin', label: 'Origin IATA', required: true },
      { key: 'destination', label: 'Destination IATA', required: true },
      { key: 'travel_date', label: 'Departure Date', required: true },
      { key: 'ota_quoted_fare', label: 'OTA Quoted Fare', required: true },
    ],
    allowed_tools: ['qualify_lead', 'flight_search', 'negotiate_fare', 'create_booking'],
    hot_lead_threshold: 65,
    auto_sync_crm: true,
    auto_create_deal: true,
  },
  {
    name: 'Visa, Package & Holiday Advisor',
    role_type: 'travel_concierge',
    tone: 'luxury_concierge',
    goal_prompt:
      'Recommend curated international and domestic tour packages, answer visa & baggage rules accurately using live web search, qualify family size and budget, and notify an executive when the lead score passes threshold.',
    qualification_fields: [
      { key: 'destination', label: 'Destination', required: true },
      { key: 'travel_month', label: 'Travel Month / Date', required: true },
      { key: 'travelers', label: 'Adults & Children', required: true },
      { key: 'hotel_preference', label: 'Hotel Category', required: false },
    ],
    allowed_tools: ['qualify_lead', 'tour_catalog', 'search_web', 'create_booking'],
    hot_lead_threshold: 70,
    auto_sync_crm: true,
    auto_create_deal: false,
  },
  {
    name: 'Booking & Payment Recovery Specialist',
    role_type: 'cart_booking_recovery',
    tone: 'friendly',
    goal_prompt:
      'Assist customers who have open quotes or pending UPI/payment confirmations, clarify fare validity, answer cancellation/refund policies, and encourage sharing payment confirmation screenshots.',
    qualification_fields: [
      { key: 'booking_intent', label: 'Selected Route / Tour', required: true },
      { key: 'payment_mode', label: 'Preferred Payment Mode', required: false },
    ],
    allowed_tools: ['qualify_lead', 'negotiate_fare', 'tour_catalog', 'create_booking'],
    hot_lead_threshold: 75,
    auto_sync_crm: true,
    auto_create_deal: true,
  },
];

export function AiSalesAgents() {
  const t = useTranslations('SalesAgents');
  const canEdit = useCan('edit-settings');

  const [agents, setAgents] = useState<AiSalesAgentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [roleType, setRoleType] = useState<AiSalesAgentRole>('travel_concierge');
  const [tone, setTone] = useState<AiSalesAgentTone>('multilingual_indian');
  const [goalPrompt, setGoalPrompt] = useState('');
  const [qualKeysText, setQualKeysText] = useState('origin, destination, travel_date, passengers, budget');
  const [allowedTools, setAllowedTools] = useState<string[]>([
    'qualify_lead',
    'flight_search',
    'negotiate_fare',
    'tour_catalog',
    'search_web',
  ]);
  const [hotThreshold, setHotThreshold] = useState(70);
  const [autoSyncCrm, setAutoSyncCrm] = useState(true);

  // 1-Click Quick Launch Employee Agent
  const [quickBrand, setQuickBrand] = useState('FLYONGO Travel');
  const [quickScope, setQuickScope] = useState('International flights, holiday packages, visas & OTA price match');
  const [quickTone, setQuickTone] = useState<AiSalesAgentTone>('multilingual_indian');
  const [quickLaunching, setQuickLaunching] = useState(false);

  async function handleQuickLaunch() {
    if (!quickBrand.trim() || !quickScope.trim()) {
      toast.error('Enter your business name and what the agent handles');
      return;
    }
    setQuickLaunching(true);
    try {
      const res = await fetch('/api/ai/sales-agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${quickBrand.trim()} AI Concierge`,
          role_type: 'travel_concierge',
          tone: quickTone,
          goal_prompt: `You are the official AI Concierge for ${quickBrand.trim()}. Help customers with ${quickScope.trim()}. Qualify their requirements, quote best options, and escalate hot leads to a human specialist when ready.`,
          qualification_fields: [
            { key: 'origin', label: 'Origin', required: true },
            { key: 'destination', label: 'Destination', required: true },
            { key: 'travel_date', label: 'Travel Date', required: true },
            { key: 'passengers', label: 'Passengers', required: true },
          ],
          allowed_tools: ['qualify_lead', 'flight_search', 'negotiate_fare', 'tour_catalog', 'search_web', 'create_booking'],
          hot_lead_threshold: 70,
          auto_sync_crm: true,
          auto_create_deal: true,
          is_active: true,
          is_default: agents.length === 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to launch AI agent');
        return;
      }
      toast.success('AI Employee Agent launched & active!');
      await loadAgents();
    } finally {
      setQuickLaunching(false);
    }
  }
  const [autoCreateDeal, setAutoCreateDeal] = useState(true);
  const [isDefault, setIsDefault] = useState(false);

  const loadAgents = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/sales-agents');
      const data = await res.json();
      if (res.ok) setAgents(data.agents ?? []);
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  function openCreateDialog(tpl?: AgentTemplate) {
    setEditingId(null);
    if (tpl) {
      setName(tpl.name);
      setRoleType(tpl.role_type);
      setTone(tpl.tone);
      setGoalPrompt(tpl.goal_prompt);
      setQualKeysText(tpl.qualification_fields.map((f) => f.key).join(', '));
      setAllowedTools(tpl.allowed_tools);
      setHotThreshold(tpl.hot_lead_threshold);
      setAutoSyncCrm(tpl.auto_sync_crm);
      setAutoCreateDeal(tpl.auto_create_deal);
      setIsDefault(agents.length === 0);
    } else {
      setName('');
      setRoleType('sales_qualifier');
      setTone('multilingual_indian');
      setGoalPrompt('');
      setQualKeysText('origin, destination, travel_date, passengers, budget');
      setAllowedTools(['qualify_lead', 'flight_search', 'negotiate_fare', 'tour_catalog', 'search_web']);
      setHotThreshold(70);
      setAutoSyncCrm(true);
      setAutoCreateDeal(false);
      setIsDefault(agents.length === 0);
    }
    setDialogOpen(true);
  }

  function openEditDialog(agent: AiSalesAgentRow) {
    setEditingId(agent.id);
    setName(agent.name);
    setRoleType(agent.role_type);
    setTone(agent.tone);
    setGoalPrompt(agent.goal_prompt);
    setQualKeysText((agent.qualification_fields ?? []).map((f) => f.key).join(', '));
    setAllowedTools(agent.allowed_tools ?? []);
    setHotThreshold(agent.hot_lead_threshold);
    setAutoSyncCrm(agent.auto_sync_crm);
    setAutoCreateDeal(agent.auto_create_deal);
    setIsDefault(agent.is_default);
    setDialogOpen(true);
  }

  function toggleTool(toolId: string) {
    setAllowedTools((prev) =>
      prev.includes(toolId) ? prev.filter((id) => id !== toolId) : [...prev, toolId],
    );
  }

  async function handleSave() {
    if (!name.trim()) {
      toast.error(t('nameRequired'));
      return;
    }
    setSaving(true);
    try {
      const qualification_fields: QualificationFieldSpec[] = qualKeysText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((key) => ({
          key: key.toLowerCase().replace(/\s+/g, '_'),
          label: key.replace(/_/g, ' '),
          required: true,
        }));

      const payload = {
        name: name.trim(),
        role_type: roleType,
        tone,
        goal_prompt: goalPrompt.trim(),
        qualification_fields,
        allowed_tools: allowedTools,
        hot_lead_threshold: Number(hotThreshold) || 70,
        auto_sync_crm: autoSyncCrm,
        auto_create_deal: autoCreateDeal,
        is_default: isDefault,
      };

      const url = editingId ? `/api/ai/sales-agents/${editingId}` : '/api/ai/sales-agents';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('saveError'));
        return;
      }
      toast.success(editingId ? t('updated') : t('created'));
      setDialogOpen(false);
      await loadAgents();
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(agent: AiSalesAgentRow, active: boolean) {
    const res = await fetch(`/api/ai/sales-agents/${agent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: active }),
    });
    if (res.ok) {
      setAgents((prev) =>
        prev.map((a) => (a.id === agent.id ? { ...a, is_active: active } : a)),
      );
    }
  }

  async function makeDefault(agent: AiSalesAgentRow) {
    const res = await fetch(`/api/ai/sales-agents/${agent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_default: true, is_active: true }),
    });
    if (res.ok) {
      toast.success(t('updated'));
      await loadAgents();
    }
  }

  async function removeAgent(agent: AiSalesAgentRow) {
    const res = await fetch(`/api/ai/sales-agents/${agent.id}`, { method: 'DELETE' });
    if (res.ok) {
      toast.success(t('deleted'));
      setAgents((prev) => prev.filter((a) => a.id !== agent.id));
    }
  }

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              <h2 className="text-lg font-semibold">{t('title')}</h2>
              <Badge variant="secondary">Jio Haptik / Interakt Mode</Badge>
            </div>
            <p className="max-w-2xl text-sm text-muted-foreground">{t('subtitle')}</p>
          </div>
          {canEdit && (
            <Button onClick={() => openCreateDialog()}>
              <Plus className="mr-1.5 h-4 w-4" />
              {t('newAgent')}
            </Button>
          )}
        </div>

        {canEdit && (
          <div className="mt-4 rounded-xl border border-primary/25 bg-primary/5 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">
                Quick Launch AI Employee (Enter details &amp; start immediately)
              </p>
              <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                Plug &amp; Play
              </Badge>
            </div>
            <div className="grid gap-2.5 md:grid-cols-4">
              <Input
                placeholder="Business / Brand Name"
                value={quickBrand}
                onChange={(e) => setQuickBrand(e.target.value)}
                className="bg-background"
              />
              <Input
                placeholder="What should this AI handle?"
                value={quickScope}
                onChange={(e) => setQuickScope(e.target.value)}
                className="bg-background md:col-span-2"
              />
              <div className="flex gap-2">
                <select
                  value={quickTone}
                  onChange={(e) => setQuickTone(e.target.value as AiSalesAgentTone)}
                  className="h-9 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="multilingual_indian">Multilingual (EN/HI)</option>
                  <option value="professional">Professional</option>
                  <option value="friendly">Friendly</option>
                  <option value="luxury_concierge">Luxury Concierge</option>
                </select>
                <Button size="sm" onClick={() => void handleQuickLaunch()} disabled={quickLaunching}>
                  {quickLaunching && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  Launch
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="mt-5">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {t('templatesHeading')}
          </p>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {STARTER_TEMPLATES.map((tpl) => (
              <div
                key={tpl.name}
                className="flex flex-col justify-between rounded-lg border bg-card/50 p-3 text-sm"
              >
                <div>
                  <p className="font-medium text-foreground">{tpl.name}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {tpl.goal_prompt}
                  </p>
                </div>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3 w-full"
                    onClick={() => openCreateDialog(tpl)}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" />
                    {t('useTemplate')}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      </Card>

      {loading ? (
        <Card className="flex items-center justify-center p-10 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          Loading...
        </Card>
      ) : agents.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          <Bot className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
          {t('empty')}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {agents.map((agent) => (
            <Card key={agent.id} className="flex flex-col justify-between p-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-foreground">{agent.name}</h3>
                      {agent.is_default && (
                        <Badge variant="default" className="gap-1">
                          <Star className="h-3 w-3" /> {t('defaultBadge')}
                        </Badge>
                      )}
                      <Badge variant="outline">{agent.role_type}</Badge>
                      <Badge variant="secondary">{agent.tone}</Badge>
                    </div>
                    <p className="mt-2 line-clamp-3 text-xs text-muted-foreground">
                      {agent.goal_prompt}
                    </p>
                  </div>
                  {canEdit && (
                    <Switch
                      checked={agent.is_active}
                      onCheckedChange={(v) => void toggleActive(agent, v)}
                    />
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Wrench className="h-3 w-3" /> Tools:
                  </span>
                  {(agent.allowed_tools ?? []).map((tool) => (
                    <Badge key={tool} variant="outline" className="text-[11px]">
                      {tool}
                    </Badge>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    Hot Lead &ge; {agent.hot_lead_threshold}
                  </span>
                  {agent.auto_sync_crm && <Badge variant="secondary">CRM / Sheet Sync</Badge>}
                  {agent.auto_create_deal && <Badge variant="secondary">Auto Deal</Badge>}
                </div>
              </div>

              {canEdit && (
                <div className="mt-4 flex items-center justify-end gap-2 border-t pt-3">
                  {!agent.is_default && (
                    <Button size="sm" variant="ghost" onClick={() => void makeDefault(agent)}>
                      {t('setDefault')}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => openEditDialog(agent)}>
                    <Edit3 className="mr-1 h-3.5 w-3.5" />
                    {t('edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => void removeAgent(agent)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? t('editAgent') : t('newAgent')}</DialogTitle>
            <DialogDescription>{t('subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium">{t('fieldName')}</label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Flyongo AI Travel Closer"
                />
              </div>
              <div>
                <label className="text-xs font-medium">{t('fieldRole')}</label>
                <select
                  className="flex h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={roleType}
                  onChange={(e) => setRoleType(e.target.value as AiSalesAgentRole)}
                >
                  <option value="travel_concierge">Travel Concierge</option>
                  <option value="sales_qualifier">Sales Qualifier</option>
                  <option value="support_resolver">Support Resolver</option>
                  <option value="cart_booking_recovery">Cart / Quote Recovery</option>
                  <option value="appointment_scheduler">Appointment Scheduler</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium">{t('fieldTone')}</label>
                <select
                  className="flex h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={tone}
                  onChange={(e) => setTone(e.target.value as AiSalesAgentTone)}
                >
                  <option value="multilingual_indian">Multilingual Indian (EN/HI/Hinglish)</option>
                  <option value="professional">Corporate / Executive</option>
                  <option value="friendly">Warm &amp; Friendly</option>
                  <option value="luxury_concierge">Luxury Travel Concierge</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium">{t('fieldThreshold')}</label>
                <Input
                  type="number"
                  min={10}
                  max={100}
                  value={hotThreshold}
                  onChange={(e) => setHotThreshold(Number(e.target.value))}
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium">{t('fieldGoal')}</label>
              <Textarea
                rows={4}
                value={goalPrompt}
                onChange={(e) => setGoalPrompt(e.target.value)}
                placeholder="Instructions for how this AI Sales Agent qualifies leads, answers pricing questions, and closes deals..."
              />
            </div>

            <div>
              <label className="text-xs font-medium">{t('fieldQualFields')}</label>
              <Input
                value={qualKeysText}
                onChange={(e) => setQualKeysText(e.target.value)}
                placeholder="origin, destination, travel_date, passengers, budget"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium">{t('fieldTools')}</label>
              <div className="grid gap-2 sm:grid-cols-2">
                {AVAILABLE_TOOLS.map((tool) => {
                  const active = allowedTools.includes(tool.id);
                  return (
                    <button
                      type="button"
                      key={tool.id}
                      onClick={() => toggleTool(tool.id)}
                      className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition ${
                        active
                          ? 'border-primary bg-primary/10 font-medium text-foreground'
                          : 'border-border text-muted-foreground hover:bg-accent'
                      }`}
                    >
                      <span>{tool.label}</span>
                      <Badge variant={active ? 'default' : 'outline'}>
                        {active ? 'ON' : 'OFF'}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs">
                <Switch checked={autoSyncCrm} onCheckedChange={setAutoSyncCrm} />
                {t('fieldAutoSync')}
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Switch checked={autoCreateDeal} onCheckedChange={setAutoCreateDeal} />
                {t('fieldAutoDeal')}
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Switch checked={isDefault} onCheckedChange={setIsDefault} />
                {t('fieldDefault')}
              </label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
