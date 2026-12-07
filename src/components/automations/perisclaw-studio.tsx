'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import type {
  ParsedPlainLanguagePlan,
  WhatsappMission,
  WhatsappMissionDraft,
} from '@/lib/automations/perisclaw-missions';

interface ConversationOption {
  id: string;
  contact?: {
    id?: string;
    name?: string | null;
    phone?: string | null;
  } | null;
}

const EXAMPLE_PROMPTS = [
  'Chase customer for passport & payment by Friday. Follow up every 24 hours and escalate after 2 misses.',
  'Every morning at 9 AM, summarize urgent & unread client WhatsApp chats.',
  'When someone says "approved" or "confirmed", reply with confirmation & tag VIP.',
  'When a Click-to-WhatsApp Ad lead arrives, qualify & send Flyongo deal options.',
];

interface PerisclawStudioProps {
  canWrite: boolean;
  onAutomationCreated?: () => void;
}

export function PerisclawStudio({
  canWrite,
  onAutomationCreated,
}: PerisclawStudioProps) {
  const [prompt, setPrompt] = useState('');
  const [parsing, setParsing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [plan, setPlan] = useState<ParsedPlainLanguagePlan | null>(null);
  const [selectedConvId, setSelectedConvId] = useState('');
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});

  const [missions, setMissions] = useState<WhatsappMission[]>([]);
  const [drafts, setDrafts] = useState<WhatsappMissionDraft[]>([]);
  const [conversations, setConversations] = useState<ConversationOption[]>([]);
  const [loadingMissions, setLoadingMissions] = useState(true);
  const [ticking, setTicking] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadMissions = useCallback(async () => {
    setLoadingMissions(true);
    try {
      const res = await fetch('/api/automations/missions', {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        missions?: WhatsappMission[];
        drafts?: WhatsappMissionDraft[];
        conversations?: ConversationOption[];
      };
      setMissions(data.missions ?? []);
      setDrafts(data.drafts ?? []);
      setConversations(data.conversations ?? []);
    } catch {
      // ignore if migration 065 not yet applied
    } finally {
      setLoadingMissions(false);
    }
  }, []);

  useEffect(() => {
    void loadMissions();
  }, [loadMissions]);

  const handleParse = async (textOverride?: string) => {
    const q = (textOverride ?? prompt).trim();
    if (!q) return;
    if (textOverride) setPrompt(textOverride);
    setParsing(true);
    try {
      const res = await fetch('/api/automations/ai-parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: q }),
      });
      const data = (await res.json()) as {
        plan?: ParsedPlainLanguagePlan;
        error?: string;
      };
      if (!res.ok || !data.plan) {
        throw new Error(data.error || 'Failed to parse automation');
      }
      setPlan(data.plan);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Parse failed');
    } finally {
      setParsing(false);
    }
  };

  const handleLaunchPlan = async () => {
    if (!plan) return;
    setCreating(true);
    try {
      if (plan.kind === 'mission') {
        const conv = conversations.find((c) => c.id === selectedConvId);
        const res = await fetch('/api/automations/missions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: plan.name,
            goal_prompt: plan.description,
            conversation_id: selectedConvId || null,
            contact_id: conv?.contact?.id ?? null,
            follow_up_interval_hours: plan.follow_up_interval_hours,
            max_misses: plan.max_misses,
            require_approval: plan.require_approval,
            initial_draft_text: plan.reply_text,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to launch mission');
        toast.success(
          plan.require_approval && selectedConvId
            ? 'Mission launched & initial WhatsApp draft queued for approval'
            : 'WhatsApp Mission launched',
        );
        setPlan(null);
        setPrompt('');
        await loadMissions();
      } else {
        const res = await fetch('/api/automations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: plan.name,
            description: plan.description,
            trigger_type: plan.trigger_type,
            trigger_config:
              plan.trigger_type === 'keyword_match'
                ? { keywords: plan.keywords, match_type: 'contains' }
                : {},
            is_active: !plan.require_approval,
            steps: [
              {
                step_order: 0,
                step_type: 'send_message',
                step_config: { text: plan.reply_text },
              },
            ],
          }),
        });
        const data = await res.json();
        if (!res.ok)
          throw new Error(data.error || 'Failed to create automation');
        toast.success('WhatsApp Automation created from plain language');
        setPlan(null);
        setPrompt('');
        onAutomationCreated?.();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create');
    } finally {
      setCreating(false);
    }
  };

  const handleRunTick = async () => {
    setTicking(true);
    try {
      const res = await fetch('/api/automations/missions/tick', {
        method: 'POST',
      });
      const data = (await res.json()) as {
        checked?: number;
        drafted?: number;
        autoSent?: number;
        escalated?: number;
        completed?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Tick failed');
      toast.success(
        `Checked ${data.checked ?? 0} missions · ${data.drafted ?? 0} drafted · ${data.autoSent ?? 0} sent · ${data.escalated ?? 0} escalated`,
      );
      await loadMissions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Check failed');
    } finally {
      setTicking(false);
    }
  };

  const handleDraftDecision = async (
    draft: WhatsappMissionDraft,
    action: 'approve' | 'reject',
  ) => {
    setBusyId(draft.id);
    try {
      const res = await fetch(`/api/automations/missions/${draft.mission_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft_id: draft.id,
          draft_action: action,
          draft_text: draftEdits[draft.id] ?? draft.draft_text,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      toast.success(
        action === 'approve'
          ? 'Approved & sent on WhatsApp'
          : 'Draft rejected',
      );
      await loadMissions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleMissionStatus = async (
    missionId: string,
    status: WhatsappMission['status'],
  ) => {
    setBusyId(missionId);
    try {
      const res = await fetch(`/api/automations/missions/${missionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Update failed');
      await loadMissions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteMission = async (missionId: string) => {
    setBusyId(missionId);
    try {
      const res = await fetch(`/api/automations/missions/${missionId}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      await loadMissions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <Card className="border-border bg-gradient-to-r from-indigo-500/10 via-card to-emerald-500/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                AI Plain-Language Automations &amp; Missions Studio
              </h2>
              <p className="text-xs text-muted-foreground">
                Describe any recurring WhatsApp rule or multi-day follow-up
                Mission in plain English — with approval-before-send safety.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-[11px]">
              <ShieldCheck className="mr-1 h-3 w-3 text-emerald-500" />
              Approval Guardrail
            </Badge>
            {canWrite && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={ticking}
                onClick={() => void handleRunTick()}
              >
                {ticking ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                )}
                Run Mission Check
              </Button>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleParse();
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <Input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='e.g. "Ask Ravi for passport by Friday, follow up every 24h, escalate after 2 misses"'
            className="flex-1 bg-background"
            disabled={!canWrite || parsing}
          />
          <Button
            type="submit"
            disabled={!canWrite || parsing || !prompt.trim()}
          >
            {parsing ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Bot className="mr-1.5 h-4 w-4" />
            )}
            Parse with AI
          </Button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => void handleParse(ex)}
              className="rounded-full border border-border bg-background/80 px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
            >
              {ex}
            </button>
          ))}
        </div>

        {plan && (
          <div className="rounded-lg border border-primary/30 bg-background p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge className="capitalize">
                  {plan.kind === 'mission' ? 'Multi-Step Mission' : 'Automation Rule'}
                </Badge>
                <span className="text-sm font-semibold text-foreground">
                  {plan.name}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={plan.kind}
                  onChange={(e) =>
                    setPlan((prev) =>
                      prev
                        ? {
                            ...prev,
                            kind: e.target.value as 'automation' | 'mission',
                          }
                        : prev,
                    )
                  }
                  className="rounded-md border border-border bg-muted px-2 py-1 text-xs"
                >
                  <option value="automation">Automation Rule</option>
                  <option value="mission">Multi-Step Mission</option>
                </select>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() => setPlan(null)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">
                  Draft WhatsApp Message
                </label>
                <Input
                  value={plan.reply_text}
                  onChange={(e) =>
                    setPlan((prev) =>
                      prev ? { ...prev, reply_text: e.target.value } : prev,
                    )
                  }
                  className="text-xs"
                />
              </div>
              {plan.kind === 'mission' ? (
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Target Conversation (for follow-ups)
                  </label>
                  <select
                    value={selectedConvId}
                    onChange={(e) => setSelectedConvId(e.target.value)}
                    className="w-full rounded-md border border-border bg-muted px-2 py-2 text-xs"
                  >
                    <option value="">Select a WhatsApp chat (optional)</option>
                    {conversations.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.contact?.name || c.contact?.phone || c.id.slice(0, 8)}
                        {c.contact?.phone ? ` (${c.contact.phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Detected Trigger
                  </label>
                  <Input
                    value={`${plan.trigger_type}${plan.keywords.length ? ` (${plan.keywords.join(', ')})` : ''}`}
                    readOnly
                    className="text-xs bg-muted/40"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <label className="flex items-center gap-2">
                  <Switch
                    checked={plan.require_approval}
                    onCheckedChange={(v) =>
                      setPlan((prev) =>
                        prev ? { ...prev, require_approval: v } : prev,
                      )
                    }
                  />
                  Require Approval Before Send
                </label>
                {plan.kind === 'mission' && (
                  <span>
                    Every {plan.follow_up_interval_hours}h · Max{' '}
                    {plan.max_misses} misses
                  </span>
                )}
              </div>
              <Button
                type="button"
                size="sm"
                disabled={creating}
                onClick={() => void handleLaunchPlan()}
              >
                {creating ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="mr-1.5 h-3.5 w-3.5" />
                )}
                {plan.kind === 'mission'
                  ? 'Launch Mission'
                  : 'Create Automation'}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {(drafts.length > 0 || missions.length > 0 || !loadingMissions) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">
                  Active WhatsApp Missions ({missions.length})
                </h3>
              </div>
            </div>
            {missions.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3">
                No active Missions yet. Describe a multi-step follow-up goal
                above to launch one.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {missions.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-border bg-muted/20 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-foreground truncate">
                            {m.title}
                          </span>
                          <Badge
                            variant={
                              m.status === 'escalated'
                                ? 'destructive'
                                : m.status === 'completed'
                                  ? 'secondary'
                                  : 'outline'
                            }
                            className="text-[10px] h-4 px-1.5"
                          >
                            {m.status === 'escalated' && (
                              <AlertTriangle className="mr-1 h-2.5 w-2.5" />
                            )}
                            {m.status}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Misses: {m.miss_count}/{m.max_misses} · Every{' '}
                          {m.follow_up_interval_hours}h
                          {m.last_action_summary
                            ? ` · ${m.last_action_summary}`
                            : ''}
                        </p>
                      </div>
                      {canWrite && (
                        <div className="flex items-center gap-1">
                          {m.status !== 'completed' && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              disabled={busyId === m.id}
                              title="Mark Completed"
                              onClick={() =>
                                void handleMissionStatus(m.id, 'completed')
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={busyId === m.id}
                            title="Delete Mission"
                            onClick={() => void handleDeleteMission(m.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-500" />
                <h3 className="text-sm font-semibold text-foreground">
                  Approval-Before-Send Queue ({drafts.length})
                </h3>
              </div>
            </div>
            {drafts.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3">
                No outbound WhatsApp drafts waiting for approval.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {drafts.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-2"
                  >
                    <Input
                      value={draftEdits[d.id] ?? d.draft_text}
                      onChange={(e) =>
                        setDraftEdits((prev) => ({
                          ...prev,
                          [d.id]: e.target.value,
                        }))
                      }
                      className="text-xs bg-background"
                    />
                    {canWrite && (
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === d.id}
                          onClick={() => void handleDraftDecision(d, 'reject')}
                        >
                          Reject
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyId === d.id || !d.conversation_id}
                          onClick={() => void handleDraftDecision(d, 'approve')}
                        >
                          {busyId === d.id ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          Approve &amp; Send
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}
