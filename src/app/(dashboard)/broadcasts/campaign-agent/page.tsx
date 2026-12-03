'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
  Users,
  Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ContactList, ContactSegment, MessageTemplate, Tag } from '@/types';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';

const STARTER_GOALS = [
  'Re-engage dormant Kashmir & Himachal leads with a seasonal 15% INR fare discount',
  'Launch festive Diwali domestic flight & hotel combo packages',
  'Follow up on open visa & Europe tour quotes before weekend expiry',
];

export default function CampaignAgentPage() {
  const router = useRouter();
  const { accountId } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [agentName, setAgentName] = useState('Campaign Agent #1');
  const [goal, setGoal] = useState('');

  // Planning outputs
  const [planning, setPlanning] = useState(false);
  const [templates, setTemplates] = useState<
    Array<Pick<MessageTemplate, 'name' | 'category' | 'language' | 'body_text'>>
  >([]);
  const [templateName, setTemplateName] = useState('');
  const [abVariantName, setAbVariantName] = useState('');
  const [rationale, setRationale] = useState('');

  // Audience
  const [audienceMode, setAudienceMode] = useState<'all' | 'segment' | 'list' | 'tag'>('all');
  const [segments, setSegments] = useState<ContactSegment[]>([]);
  const [lists, setLists] = useState<ContactList[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [segmentId, setSegmentId] = useState('');
  const [listId, setListId] = useState('');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);

  // Journey (follow-ups + retries + schedule + MM Lite)
  const [followupEnabled, setFollowupEnabled] = useState(true);
  const [followupHours, setFollowupHours] = useState(6);
  const [followupMessage, setFollowupMessage] = useState(
    'Namaste! Checking in on our WhatsApp offer above — reply YES to speak to our travel desk or claim your deal.',
  );
  const [autoRetryEnabled, setAutoRetryEnabled] = useState(true);
  const [useMmLite, setUseMmLite] = useState(true);
  const [scheduledAt, setScheduledAt] = useState('');
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    void Promise.all([
      supabase
        .from('message_templates')
        .select('name, category, language, body_text')
        .eq('account_id', accountId)
        .eq('status', 'APPROVED'),
      fetch('/api/contacts/segments').then((r) => r.json()).catch(() => ({})),
      fetch('/api/contacts/lists').then((r) => r.json()).catch(() => ({})),
      supabase.from('tags').select('*').eq('account_id', accountId),
    ]).then(([tRes, segRes, listRes, tagRes]) => {
      const tList = (tRes.data ?? []) as Array<
        Pick<MessageTemplate, 'name' | 'category' | 'language' | 'body_text'>
      >;
      setTemplates(tList);
      if (tList[0]) setTemplateName(tList[0].name);
      if (tList[1]) setAbVariantName(tList[1].name);
      if (Array.isArray(segRes?.segments)) setSegments(segRes.segments);
      if (Array.isArray(listRes?.lists)) setLists(listRes.lists);
      if (tagRes.data) setTags(tagRes.data as Tag[]);
    });
  }, [accountId]);

  async function handlePlanWithAi() {
    if (!goal.trim()) {
      toast.error('Describe your campaign goal first');
      return;
    }
    setPlanning(true);
    try {
      const res = await fetch('/api/whatsapp/broadcast/campaign-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'plan', goal }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to plan campaign');
        return;
      }
      if (data.recommendedTemplate) setTemplateName(data.recommendedTemplate);
      if (data.abVariantTemplate) setAbVariantName(data.abVariantTemplate);
      if (data.rationale) setRationale(data.rationale);
      if (data.suggestedFollowup) setFollowupMessage(data.suggestedFollowup);
      toast.success('Campaign Agent prepared your plan');
      setStep(2);
    } catch {
      toast.error('Network error while planning campaign');
    } finally {
      setPlanning(false);
    }
  }

  async function handleLaunch() {
    if (!templateName) {
      toast.error('Select an approved WhatsApp template first');
      return;
    }
    if (audienceMode === 'segment' && !segmentId) {
      toast.error('Please select a saved segment');
      return;
    }
    if (audienceMode === 'list' && !listId) {
      toast.error('Please select a contact list');
      return;
    }
    if (audienceMode === 'tag' && selectedTagIds.length === 0) {
      toast.error('Please select at least one tag');
      return;
    }
    setLaunching(true);
    try {
      const res = await fetch('/api/whatsapp/broadcast/campaign-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'launch',
          goal,
          agentName,
          templateName,
          abVariantTemplateName: abVariantName || undefined,
          audienceMode,
          segmentId: audienceMode === 'segment' ? segmentId : undefined,
          listId: audienceMode === 'list' ? listId : undefined,
          tagIds: audienceMode === 'tag' ? selectedTagIds : undefined,
          followupEnabled,
          followupHours,
          followupMessage,
          autoRetryEnabled,
          useMmLite,
          scheduledAt: scheduledAt || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to launch AI Campaign');
        return;
      }
      toast.success('AI Campaign Agent launched!');
      router.push(`/broadcasts/${data.broadcast.id}`);
    } catch {
      toast.error('Network error while launching AI Campaign');
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/broadcasts">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="mr-1.5 size-4" />
              Back
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-foreground">AI Campaign Agent</h1>
              <Badge className="bg-violet-600/15 text-violet-400 border-violet-500/30 text-[10px]">
                NEW · AI
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Describe your goal once — Campaign Agent sends, A/B tests variants, follows up, and retries failed messages.
            </p>
          </div>
        </div>
        <Input
          value={agentName}
          onChange={(e) => setAgentName(e.target.value)}
          className="w-56 text-sm"
          aria-label="Campaign Agent Name"
        />
      </div>

      {/* 4-Step Bar */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { num: 1, label: '1. Goal' },
          { num: 2, label: '2. Audience' },
          { num: 3, label: '3. Journey & Retries' },
          { num: 4, label: '4. Review & Launch' },
        ].map((s) => (
          <button
            key={s.num}
            type="button"
            onClick={() => setStep(s.num as 1 | 2 | 3 | 4)}
            className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition ${
              step === s.num
                ? 'border-primary bg-primary/15 text-foreground'
                : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="size-4 text-primary" />
              What should this Campaign Agent achieve?
            </CardTitle>
            <CardDescription>
              Write in plain English or Hinglish. The AI selects your best approved templates and builds the outreach sequence.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Textarea
              rows={4}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g., Re-engage leads from last 30 days interested in Dubai / Bali packages with 10% early-bird INR offer and auto-retry undelivered contacts..."
            />

            <div className="flex flex-wrap gap-2">
              {STARTER_GOALS.map((g) => (
                <Button
                  key={g}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-auto whitespace-normal py-1.5 text-left text-xs"
                  onClick={() => setGoal(g)}
                >
                  <Sparkles className="mr-1.5 size-3 shrink-0 text-primary" />
                  {g}
                </Button>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setStep(2)}>
                Skip AI Plan
              </Button>
              <Button onClick={() => void handlePlanWithAi()} disabled={planning}>
                {planning ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <Wand2 className="mr-2 size-4" />
                )}
                Plan Campaign with AI
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" />
              Select Audience & Templates
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {rationale && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-foreground">
                <strong>AI Rationale:</strong> {rationale}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Primary Template (Variant A)</Label>
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                >
                  {templates.length === 0 ? (
                    <option value="">No approved templates found</option>
                  ) : (
                    templates.map((t) => (
                      <option key={`${t.name}::${t.language || 'en_US'}`} value={t.name}>
                        {t.name} ({t.category}{t.language ? ` · ${t.language}` : ''})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>A/B Challenger Template (Optional)</Label>
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={abVariantName}
                  onChange={(e) => setAbVariantName(e.target.value)}
                >
                  <option value="">None (Single Template)</option>
                  {templates.map((t) => (
                    <option key={`${t.name}::${t.language || 'en_US'}`} value={t.name}>
                      {t.name} ({t.category}{t.language ? ` · ${t.language}` : ''})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Audience Source</Label>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'all', label: 'All Opted-in Contacts' },
                    { id: 'segment', label: `Saved Segments (${segments.length})` },
                    { id: 'list', label: `Contact Lists (${lists.length})` },
                    { id: 'tag', label: `Tags (${tags.length})` },
                  ] as const
                ).map((m) => (
                  <Button
                    key={m.id}
                    type="button"
                    size="sm"
                    variant={audienceMode === m.id ? 'default' : 'outline'}
                    onClick={() => setAudienceMode(m.id)}
                  >
                    {m.label}
                  </Button>
                ))}
              </div>
            </div>

            {audienceMode === 'segment' && (
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={segmentId}
                onChange={(e) => setSegmentId(e.target.value)}
              >
                <option value="">Choose segment...</option>
                {segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}

            {audienceMode === 'list' && (
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={listId}
                onChange={(e) => setListId(e.target.value)}
              >
                <option value="">Choose contact list...</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.member_count ?? 0} contacts)
                  </option>
                ))}
              </select>
            )}

            {audienceMode === 'tag' && (
              <div className="flex flex-wrap gap-2">
                {tags.map((tag) => {
                  const active = selectedTagIds.includes(tag.id);
                  return (
                    <Badge
                      key={tag.id}
                      variant={active ? 'default' : 'outline'}
                      className="cursor-pointer"
                      onClick={() =>
                        setSelectedTagIds((p) =>
                          active ? p.filter((x) => x !== tag.id) : [...p, tag.id],
                        )
                      }
                    >
                      {tag.name}
                    </Badge>
                  );
                })}
              </div>
            )}

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button onClick={() => setStep(3)}>
                Next: Journey <ArrowRight className="ml-1.5 size-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <RotateCcw className="size-4 text-primary" />
              Follow-Ups, Auto-Retry & Delivery Timing
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
              <div>
                <p className="text-sm font-medium">Automatic Failed Message Retry (PRO)</p>
                <p className="text-xs text-muted-foreground">
                  Retries messages bounced by temporary caps or offline delivery limits.
                </p>
              </div>
              <Switch checked={autoRetryEnabled} onCheckedChange={setAutoRetryEnabled} />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
              <div>
                <p className="text-sm font-medium">Route via Meta MM Lite (v27.0)</p>
                <p className="text-xs text-muted-foreground">
                  Prioritizes higher Indian marketing open/engagement rates automatically.
                </p>
              </div>
              <Switch checked={useMmLite} onCheckedChange={setUseMmLite} />
            </div>

            <div className="space-y-2 rounded-lg border border-border p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Smart Follow-up Nudge</span>
                <Switch checked={followupEnabled} onCheckedChange={setFollowupEnabled} />
              </div>
              <div className="flex items-center gap-2">
                <Label className="text-xs text-muted-foreground">Wait hours before follow-up:</Label>
                <Input
                  type="number"
                  min={1}
                  max={72}
                  className="w-20 h-8"
                  disabled={!followupEnabled}
                  value={followupHours}
                  onChange={(e) => setFollowupHours(Number(e.target.value) || 6)}
                />
              </div>
              <Textarea
                rows={2}
                disabled={!followupEnabled}
                value={followupMessage}
                onChange={(e) => setFollowupMessage(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <CalendarClock className="size-4 text-primary" />
                Schedule Time IST (Leave blank to send immediately)
              </Label>
              <Input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="max-w-xs"
              />
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button onClick={() => setStep(4)}>
                Next: Review <ArrowRight className="ml-1.5 size-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 4 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="size-4 text-emerald-500" />
              Review & Launch AI Campaign Agent
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4 sm:grid-cols-2">
              <div>
                <span className="text-xs text-muted-foreground">Agent Name</span>
                <p className="font-medium">{agentName}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Template (Variant A / B)</span>
                <p className="font-medium">
                  {templateName || 'None'}
                  {abVariantName ? ` / ${abVariantName}` : ''}
                </p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Audience Mode</span>
                <p className="font-medium capitalize">{audienceMode}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Auto-Retry & MM Lite</span>
                <p className="font-medium">
                  {autoRetryEnabled ? 'Retry ON' : 'Retry OFF'} · {useMmLite ? 'MM Lite ON' : 'Standard Cloud API'}
                </p>
              </div>
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(3)}>
                Back
              </Button>
              <Button onClick={() => void handleLaunch()} disabled={launching || !templateName}>
                {launching ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 size-4" />
                )}
                {scheduledAt ? 'Schedule AI Campaign' : 'Launch AI Campaign Now'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
