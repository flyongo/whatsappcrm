'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Clock,
  EyeOff,
  Loader2,
  MessageSquareHeart,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { parseReplyTarget } from '@/lib/settings/reply-target';
import {
  DEFAULT_CHAT_SETTINGS,
  normalizeChatSettings,
} from '@/lib/settings/workspace-settings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';
import { GovernanceRoutingCard } from './governance-panel';
import type { DayKey, WorkspaceChatSettings } from '@/types';

const DAYS: Array<{ key: DayKey; label: string }> = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];

export function InboxSettings() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations('Settings.inbox');
  const [saved, setSaved] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const [chatSettings, setChatSettings] = useState<WorkspaceChatSettings>(
    DEFAULT_CHAT_SETTINGS,
  );
  const [chatLoading, setChatLoading] = useState(true);
  const [savingChat, setSavingChat] = useState(false);

  const loadWorkspaceSettings = useCallback(async () => {
    setChatLoading(true);
    try {
      const res = await fetch('/api/account/workspace-settings', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.chat_settings) {
        setChatSettings(normalizeChatSettings(data.chat_settings));
      }
    } finally {
      setChatLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from('accounts')
      .select('reply_target_minutes')
      .eq('id', accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t('loadFailed'));
          return;
        }
        setSaved(data.reply_target_minutes);
        setDraft(String(data.reply_target_minutes));
      });
    void loadWorkspaceSettings();
    return () => {
      cancelled = true;
    };
  }, [accountId, t, loadWorkspaceSettings]);

  const parsed = parseReplyTarget(draft);
  const dirty = parsed !== null && parsed !== saved;

  async function handleSave() {
    if (!accountId || parsed === null || !dirty) return;
    setSaving(true);
    const { error } = await createClient()
      .from('accounts')
      .update({ reply_target_minutes: parsed })
      .eq('id', accountId);
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      return;
    }
    setSaved(parsed);
    toast.success(t('saveSuccess'));
  }

  async function handleSaveChatSettings() {
    setSavingChat(true);
    try {
      const res = await fetch('/api/account/workspace-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_settings: chatSettings }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? 'Failed to save live chat settings');
        return;
      }
      setChatSettings(normalizeChatSettings(data.chat_settings));
      toast.success('Live Chat & Working Hours settings saved');
    } finally {
      setSavingChat(false);
    }
  }

  const disabled = !canEditSettings || profileLoading || saved === null;

  return (
    <section className="max-w-3xl space-y-6 animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />

      {/* Reply target */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Timer className="size-4 text-primary" />
            {t('replyTarget')}
          </CardTitle>
          <CardDescription className="text-muted-foreground">
            {t('replyTargetDesc')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:max-w-xs">
            <Label htmlFor="reply-target" className="text-muted-foreground">
              {t('minutesLabel')}
            </Label>
            <Input
              id="reply-target"
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              step={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={disabled}
              aria-invalid={draft !== '' && parsed === null}
              aria-describedby="reply-target-hint"
            />
            <p id="reply-target-hint" className="text-xs text-muted-foreground">
              {draft !== '' && parsed === null
                ? t('invalid')
                : canEditSettings
                  ? t('hint')
                  : t('adminOnlyHint')}
            </p>
          </div>

          {canEditSettings && (
            <Button onClick={handleSave} disabled={saving || !dirty}>
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('saving')}
                </>
              ) : (
                t('save')
              )}
            </Button>
          )}
        </CardContent>
      </Card>

      {/* AiSensy PRO / PREMIUM Live Chat Controls */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <ShieldCheck className="size-4 text-primary" />
            Live Chat Controls & Agent Privacy
          </CardTitle>
          <CardDescription>
            Read receipts, live typing indicators, auto-resolve window, and agent number masking.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {chatLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading live chat settings...
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                      Manage Read Receipts
                    </span>
                    <Badge variant="secondary" className="gap-1 text-[10px]">
                      <Sparkles className="size-3" /> PRO
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Automatically send WhatsApp read receipts (blue ticks) when messages arrive or AI processes a chat.
                  </p>
                </div>
                <Switch
                  checked={chatSettings.manage_read_receipts}
                  disabled={!canEditSettings}
                  onCheckedChange={(val) =>
                    setChatSettings((prev) => ({
                      ...prev,
                      manage_read_receipts: val,
                      show_typing_indicators: val ? prev.show_typing_indicators : false,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                      Show Typing Indicators
                    </span>
                    <Badge variant="secondary" className="gap-1 text-[10px]">
                      <Sparkles className="size-3" /> PRO
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Display &ldquo;typing…&rdquo; on the customer&rsquo;s WhatsApp while AI Agent prepares a response (requires Read Receipts).
                  </p>
                </div>
                <Switch
                  checked={chatSettings.show_typing_indicators}
                  disabled={!canEditSettings || !chatSettings.manage_read_receipts}
                  onCheckedChange={(val) =>
                    setChatSettings((prev) => ({ ...prev, show_typing_indicators: val }))
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <EyeOff className="size-3.5 text-amber-500" />
                      Number Masking for Agents
                    </span>
                    <Badge className="bg-violet-600/15 text-violet-400 border-violet-500/30 text-[10px]">
                      PREMIUM
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Hide full customer phone numbers from agents and viewers (shows only last 4 digits like +91 ••••••8507). Owners & admins see full numbers.
                  </p>
                </div>
                <Switch
                  checked={chatSettings.number_masking_for_agents}
                  disabled={!canEditSettings}
                  onCheckedChange={(val) =>
                    setChatSettings((prev) => ({ ...prev, number_masking_for_agents: val }))
                  }
                />
              </div>

              <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <ShieldAlert className="size-4 text-emerald-500" />
                        Scam Alert
                      </span>
                      <Badge className="border-emerald-500/30 bg-emerald-500/15 text-[10px] text-emerald-600 dark:text-emerald-300">
                        DEFAULT ON
                      </Badge>
                      <a
                        href="https://faq.whatsapp.com/812297148601315?locale=en_US"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                      >
                        Learn more
                      </a>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Get warnings if new messages from someone you don&rsquo;t know may be a scam. Runs locally without changing end-to-end encryption, and senders cannot see you are using Scam Alert.
                    </p>
                  </div>
                  <Switch
                    checked={chatSettings.scam_alert_enabled !== false}
                    disabled={!canEditSettings}
                    onCheckedChange={(val) =>
                      setChatSettings((prev) => ({ ...prev, scam_alert_enabled: val }))
                    }
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-3.5">
                <div className="max-w-lg">
                  <span className="text-sm font-medium text-foreground">
                    Auto-Resolve Idle Chats
                  </span>
                  <p className="text-xs text-muted-foreground">
                    Automatically close inactive non-intervened chats after the configured hour window.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Input
                    type="number"
                    min={1}
                    max={720}
                    className="w-20"
                    disabled={!canEditSettings || !chatSettings.auto_resolve_enabled}
                    value={chatSettings.auto_resolve_hours}
                    onChange={(e) =>
                      setChatSettings((prev) => ({
                        ...prev,
                        auto_resolve_hours: Math.max(1, Number(e.target.value) || 24),
                      }))
                    }
                  />
                  <span className="text-xs text-muted-foreground">hrs</span>
                  <Switch
                    checked={chatSettings.auto_resolve_enabled}
                    disabled={!canEditSettings}
                    onCheckedChange={(val) =>
                      setChatSettings((prev) => ({ ...prev, auto_resolve_enabled: val }))
                    }
                  />
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Welcome & Off-Hours Auto Messages */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <MessageSquareHeart className="size-4 text-primary" />
            Welcome & Off-Hours Messages
          </CardTitle>
          <CardDescription>
            Automatically greet new inbound chats during working hours or send an away notice outside business hours.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2 rounded-lg border border-border p-3.5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">Welcome Message</p>
                <p className="text-xs text-muted-foreground">Sent on first query received during working hours (if no Flow/AI replies).</p>
              </div>
              <Switch
                checked={chatSettings.welcome_message_enabled}
                disabled={!canEditSettings}
                onCheckedChange={(val) =>
                  setChatSettings((prev) => ({ ...prev, welcome_message_enabled: val }))
                }
              />
            </div>
            <Textarea
              rows={2}
              disabled={!canEditSettings || !chatSettings.welcome_message_enabled}
              value={chatSettings.welcome_message_text}
              onChange={(e) =>
                setChatSettings((prev) => ({ ...prev, welcome_message_text: e.target.value }))
              }
            />
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3.5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">Off Hours Message</p>
                <p className="text-xs text-muted-foreground">Sent when a new customer messages outside your working hours.</p>
              </div>
              <Switch
                checked={chatSettings.off_hours_message_enabled}
                disabled={!canEditSettings}
                onCheckedChange={(val) =>
                  setChatSettings((prev) => ({ ...prev, off_hours_message_enabled: val }))
                }
              />
            </div>
            <Textarea
              rows={2}
              disabled={!canEditSettings || !chatSettings.off_hours_message_enabled}
              value={chatSettings.off_hours_message_text}
              onChange={(e) =>
                setChatSettings((prev) => ({ ...prev, off_hours_message_text: e.target.value }))
              }
            />
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3.5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">Delayed Response Message</p>
                <p className="text-xs text-muted-foreground">Auto-reply if no human agent responds within N minutes.</p>
              </div>
              <Switch
                checked={Boolean(chatSettings.delayed_response_enabled)}
                disabled={!canEditSettings}
                onCheckedChange={(val) =>
                  setChatSettings((prev) => ({ ...prev, delayed_response_enabled: val }))
                }
              />
            </div>
            <div className="flex items-center gap-2">
              <Label className="text-xs">Trigger after (minutes):</Label>
              <Input
                type="number"
                className="w-24"
                min={1}
                max={1440}
                disabled={!canEditSettings || !chatSettings.delayed_response_enabled}
                value={chatSettings.delayed_response_minutes ?? 10}
                onChange={(e) =>
                  setChatSettings((prev) => ({
                    ...prev,
                    delayed_response_minutes: Math.max(1, Number(e.target.value) || 10),
                  }))
                }
              />
            </div>
            <Textarea
              rows={2}
              disabled={!canEditSettings || !chatSettings.delayed_response_enabled}
              value={chatSettings.delayed_response_text ?? ''}
              onChange={(e) =>
                setChatSettings((prev) => ({ ...prev, delayed_response_text: e.target.value }))
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* Working Hours IST */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Clock className="size-4 text-primary" />
            Working Hours ({chatSettings.working_hours.timezone})
          </CardTitle>
          <CardDescription>
            Day-by-day IST support schedule driving Welcome vs Off-Hours auto-responses.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:max-w-xs">
            <Label>Timezone</Label>
            <Input
              value={chatSettings.working_hours.timezone}
              disabled={!canEditSettings}
              onChange={(e) =>
                setChatSettings((prev) => ({
                  ...prev,
                  working_hours: { ...prev.working_hours, timezone: e.target.value },
                }))
              }
              placeholder="Asia/Kolkata"
            />
          </div>

          <div className="divide-y divide-border rounded-lg border border-border">
            {DAYS.map(({ key, label }) => {
              const row = chatSettings.working_hours[key];
              return (
                <div
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-3 min-w-[140px]">
                    <Switch
                      checked={row.open}
                      disabled={!canEditSettings}
                      onCheckedChange={(open) =>
                        setChatSettings((prev) => ({
                          ...prev,
                          working_hours: {
                            ...prev.working_hours,
                            [key]: { ...prev.working_hours[key], open },
                          },
                        }))
                      }
                    />
                    <span className="text-sm font-medium text-foreground">{label}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="time"
                      className="w-32"
                      disabled={!canEditSettings || !row.open}
                      value={row.start}
                      onChange={(e) =>
                        setChatSettings((prev) => ({
                          ...prev,
                          working_hours: {
                            ...prev.working_hours,
                            [key]: { ...prev.working_hours[key], start: e.target.value },
                          },
                        }))
                      }
                    />
                    <span className="text-xs text-muted-foreground">to</span>
                    <Input
                      type="time"
                      className="w-32"
                      disabled={!canEditSettings || !row.open}
                      value={row.end}
                      onChange={(e) =>
                        setChatSettings((prev) => ({
                          ...prev,
                          working_hours: {
                            ...prev.working_hours,
                            [key]: { ...prev.working_hours[key], end: e.target.value },
                          },
                        }))
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {canEditSettings && (
            <Button onClick={handleSaveChatSettings} disabled={savingChat}>
              {savingChat ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" /> Saving...
                </>
              ) : (
                'Save Live Chat & Working Hours'
              )}
            </Button>
          )}
        </CardContent>
      </Card>

      <GovernanceRoutingCard />
    </section>
  );
}
