'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { toast } from 'sonner';
import { MessageTemplate } from '@/types';
import type { AudienceConfig, RetargetSegment } from '@/lib/broadcast-audience';
import { Step1ChooseTemplate } from '@/components/broadcasts/step1-choose-template';
import { Step2SelectAudience } from '@/components/broadcasts/step2-select-audience';
import { Step3Personalize } from '@/components/broadcasts/step3-personalize';
import { Step4ScheduleSend } from '@/components/broadcasts/step4-schedule-send';
import { useBroadcastSending } from '@/hooks/use-broadcast-sending';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { estimateBroadcastCostInr, formatEta } from '@/lib/broadcast-preflight';

const steps = [
  { label: 'template', key: 'template' },
  { label: 'audience', key: 'audience' },
  { label: 'personalize', key: 'personalize' },
  { label: 'send', key: 'send' },
] as const;

export default function NewBroadcastPage() {
  return (
    <Suspense>
      <NewBroadcastInner />
    </Suspense>
  );
}

function NewBroadcastInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('Broadcasts.new');
  const { accountId } = useAuth();
  const { createAndSendBroadcast, isProcessing, progress } = useBroadcastSending();

  const retargetBroadcastParam =
    searchParams.get('retarget_broadcast') || searchParams.get('retarget');
  const retargetSegmentParam = searchParams.get('segment') as RetargetSegment | null;
  const [inrRate, setInrRate] = useState(0.8631);
  const [showRetargetBanner, setShowRetargetBanner] = useState(Boolean(retargetBroadcastParam));

  const [currentStep, setCurrentStep] = useState(0);
  const stepPanel = useRef<HTMLDivElement>(null);
  const previousStep = useRef(currentStep);
  useEffect(() => {
    if (previousStep.current === currentStep) return;
    previousStep.current = currentStep;
    stepPanel.current?.focus({ preventScroll: true });
    stepPanel.current?.scrollIntoView({ block: 'start' });
  }, [currentStep]);
  const [template, setTemplate] = useState<MessageTemplate | null>(null);
  const [audience, setAudience] = useState<AudienceConfig>(() =>
    retargetBroadcastParam
      ? {
          type: 'retarget',
          skipOptedOut: true,
          retarget: {
            broadcastId: retargetBroadcastParam,
            segment:
              retargetSegmentParam === 'read' ||
              retargetSegmentParam === 'not_read' ||
              retargetSegmentParam === 'failed'
                ? retargetSegmentParam
                : 'delivered_not_replied',
          },
        }
      : {
          type: 'all',
          skipOptedOut: true,
        },
  );
  const [variables, setVariables] = useState<
    Record<string, { type: 'static' | 'field' | 'custom_field'; value: string }>
  >({});
  const [headerMediaUrl, setHeaderMediaUrl] = useState('');
  const [name, setName] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [estimatedReach, setEstimatedReach] = useState(0);
  const [scheduleLater, setScheduleLater] = useState(false);

  function enterSchedule() {
    if (!template) return;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    if (!nameEdited) setName(`${template.name} ${date} ${time}`);
    setCurrentStep(3);
  }

  const [targetMps, setTargetMps] = useState(65);
  const [triggerMode, setTriggerMode] = useState<'one_time' | 'ongoing'>('one_time');
  const [triggerEventKey, setTriggerEventKey] = useState('');
  const [postReplyAction, setPostReplyAction] = useState<'none' | 'opt_out' | 'send_products' | 'send_interaktive_list' | 'send_custom_reply' | 'trigger_workflow'>('none');
  const [fallbackRcs, setFallbackRcs] = useState(false);
  const [fallbackSms, setFallbackSms] = useState(false);
  const [utmCampaign, setUtmCampaign] = useState('');

  async function handleSend() {
    if (!template) return;

    const scheduledIso = scheduledAt.trim()
      ? new Date(scheduledAt).toISOString()
      : null;

    try {
      const { broadcastId, interruption } = await createAndSendBroadcast({
        name,
        template,
        audience,
        variables,
        headerMediaUrl,
        scheduledAt: scheduledIso,
        sendSettings: {
          throttle_ms: 0,
          target_mps: targetMps,
          skip_opted_out: audience.skipOptedOut !== false,
          skip_recent_hours: audience.skipRecentHours ?? 0,
        },
        serverDispatch: true,
      });
      if (interruption === 'lease_lost') toast.warning(t('toastSendTakenOver'));
      if (interruption === 'lease_error') toast.error(t('toastSendInterrupted'));
      // Persist Interakt Advanced Campaign Settings on the broadcast record
      if (broadcastId) {
        await createClient()
          .from('broadcasts')
          .update({
            trigger_mode: triggerMode,
            trigger_event_key: triggerMode === 'ongoing' ? triggerEventKey.trim() || null : null,
            post_reply_action: postReplyAction,
            fallback_rcs_enabled: fallbackRcs,
            fallback_sms_enabled: fallbackSms,
            utm_campaign: utmCampaign.trim() || null,
          })
          .eq('id', broadcastId);
      }
      router.push(`/broadcasts/${broadcastId}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : t('broadcastFailed');
      console.error('Broadcast failed:', err);
      toast.error(message);
    }
  }

  /**
   * Writes a draft broadcast row — no recipients, no sending. The user
   * can revisit it via the list page to finish the flow later. We
   * don't persist the in-progress audience/variable config here
   * because the current schema doesn't carry it past `audience_filter`
   * and `template_variables`; those are enough for the user to
   * recognize the draft but not to exactly round-trip into the wizard.
   * A full resume-draft UX is a future polish.
   */
  async function handleSaveDraft() {
    if (!template || !name.trim()) {
      toast.error(t('toastGiveName'));
      return;
    }
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      toast.error(t('toastNotSignedIn'));
      return;
    }
    if (!accountId) {
      toast.error(t('toastNotLinked'));
      return;
    }

    const { error } = await supabase.from('broadcasts').insert({
      user_id: user.id,
      account_id: accountId,
      name: name.trim(),
      template_name: template.name,
      template_language: template.language ?? 'en_US',
      template_variables: variables,
      media_header_url: headerMediaUrl.trim() || template.header_media_url || null,
      send_settings: {
        throttle_ms: 0,
        target_mps: targetMps,
        skip_opted_out: audience.skipOptedOut !== false,
        skip_recent_hours: audience.skipRecentHours ?? 0,
      },
      retarget_from_broadcast_id: audience.retarget?.broadcastId ?? null,
      retarget_segment: audience.retarget?.segment ?? null,
      scheduled_at: scheduledAt.trim() ? new Date(scheduledAt).toISOString() : null,
      audience_filter: {
        type: audience.type,
        tagIds: audience.tagIds,
        customField: audience.customField,
        excludeTagIds: audience.excludeTagIds,
        skipOptedOut: audience.skipOptedOut !== false,
        skipRecentHours: audience.skipRecentHours,
        retarget: audience.retarget,
      },
      status: 'draft',
      total_recipients: 0,
      sent_count: 0,
      delivered_count: 0,
      read_count: 0,
      replied_count: 0,
      failed_count: 0,
    });

    if (error) {
      toast.error(t('toastFailedDraft', { error: error.message }));
      return;
    }
    toast.success(t('toastDraftSaved'));
    router.push('/broadcasts');
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-4xl space-y-5 sm:space-y-7">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('subtitle')}
        </p>
      </div>

      <nav aria-label={t('title')}>
        <ol className="grid grid-cols-4 gap-1 rounded-2xl border bg-card p-1 shadow-sm sm:p-2">
          {steps.map((step, index) => {
            const active = index === currentStep;
            const completed = index < currentStep;
            return (
              <li key={step.key}>
                <button
                  type="button"
                  disabled={!completed || isProcessing}
                  aria-current={active ? 'step' : undefined}
                  onClick={() => setCurrentStep(index)}
                  className={`flex min-h-12 w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:gap-2 sm:text-sm ${
                    active ? 'bg-primary text-primary-foreground' : completed ? 'text-primary hover:bg-primary/10' : 'text-muted-foreground'
                  }`}
                >
                  <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full border border-current text-xs">
                    {completed ? <Check className="size-4" /> : index + 1}
                  </span>
                  <span className="max-w-full [overflow-wrap:anywhere]">{t(`steps.${step.label}`)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="relative min-h-[400px]">
        <div
          key={currentStep}
          ref={stepPanel}
          role="region"
          tabIndex={-1}
          aria-label={t(`steps.${steps[currentStep].label}`)}
          aria-busy={isProcessing}
          className="scroll-mt-32 rounded-xl outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200 [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-ring"
        >
          {currentStep === 0 && (
            <Step1ChooseTemplate
              selectedTemplate={template}
              initialTemplateId={searchParams.get('template')}
              onSelect={setTemplate}
              onNext={() => setCurrentStep(1)}
              onBack={() => router.push('/broadcasts')}
            />
          )}
          {currentStep === 1 && (
            <Step2SelectAudience
              audience={audience}
              onUpdate={setAudience}
              onNext={(count) => {
                setEstimatedReach(count);
                setCurrentStep(2);
              }}
              onBack={() => setCurrentStep(0)}
            />
          )}
          {showRetargetBanner && retargetBroadcastParam && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-xs">
              <span>
                Retargeting segment <strong>{retargetSegmentParam || 'delivered_not_replied'}</strong> from broadcast{' '}
                <code className="rounded bg-muted px-1 py-0.5">{retargetBroadcastParam.slice(0, 8)}</code>
                {' '}— opt-outs &amp; permanent failures auto-excluded.
              </span>
              <button
                type="button"
                onClick={() => setShowRetargetBanner(false)}
                className="shrink-0 font-semibold text-primary hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}
          {currentStep === 2 && template && (
            <Step3Personalize
              template={template}
              variables={variables}
              onUpdate={setVariables}
              headerMediaUrl={headerMediaUrl}
              onHeaderMediaUrlChange={setHeaderMediaUrl}
              onNext={enterSchedule}
              onBack={() => setCurrentStep(1)}
            />
          )}
          {currentStep === 3 && template && (
            <fieldset disabled={isProcessing} className="min-w-0 space-y-6">
              <details className="space-y-4 rounded-xl border bg-card p-4">
                <summary className="cursor-pointer text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring">Advanced campaign options</summary>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="campaign-mode" className="mb-1 block text-xs text-muted-foreground">Campaign Mode</label>
                    <select id="campaign-mode"
                      className="h-11 w-full rounded-md border border-input bg-background px-2 text-xs"
                      value={triggerMode}
                      onChange={(e) => setTriggerMode(e.target.value as 'one_time' | 'ongoing')}
                    >
                      <option value="one_time">One-Time Broadcast</option>
                      <option value="ongoing">Ongoing Event-Triggered Campaign</option>
                    </select>
                  </div>
                  {triggerMode === 'ongoing' && (
                    <div>
                      <label htmlFor="campaign-event" className="mb-1 block text-xs text-muted-foreground">Trigger Event Key</label>
                      <input id="campaign-event"
                        className="h-11 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                        placeholder="e.g. cart_abandoned"
                        value={triggerEventKey}
                        onChange={(e) => setTriggerEventKey(e.target.value)}
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="campaign-reply" className="mb-1 block text-xs text-muted-foreground">Post-Campaign Reply Action</label>
                    <select id="campaign-reply"
                      className="h-11 w-full rounded-md border border-input bg-background px-2 text-xs"
                      value={postReplyAction}
                      onChange={(e) => setPostReplyAction(e.target.value as typeof postReplyAction)}
                    >
                      <option value="none">None</option>
                      <option value="opt_out">Opt-out Customer</option>
                      <option value="send_products">Send Catalog Products</option>
                      <option value="send_interaktive_list">Send Interaktive FAQ List</option>
                      <option value="send_custom_reply">Send Custom Reply</option>
                      <option value="trigger_workflow">Trigger Workflow</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="campaign-utm" className="mb-1 block text-xs text-muted-foreground">UTM Campaign Tag (Conversion Tracking)</label>
                    <input id="campaign-utm"
                      className="h-11 w-full rounded-md border border-input bg-background px-2 text-xs"
                      placeholder="e.g. diwali_sale_2026"
                      value={utmCampaign}
                      onChange={(e) => setUtmCampaign(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="campaign-inr-rate" className="mb-1 block text-xs text-muted-foreground">INR Base Rate (excl. 18% GST)</label>
                    <input
                      id="campaign-inr-rate"
                      type="number"
                      step="0.0001"
                      min="0"
                      className="h-11 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                      value={inrRate}
                      onChange={(e) => setInrRate(Number(e.target.value) || 0)}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs">
                  <span>
                    Est. Rate: <strong>₹{estimateBroadcastCostInr(1, inrRate).totalInr.toFixed(4)}</strong> / msg (incl. 18% GST)
                  </span>
                  <span className="text-muted-foreground">
                    300 msgs {formatEta(Math.ceil(300 / 65))} · 2K msgs {formatEta(Math.ceil(2000 / 65))} @ 65 MPS
                  </span>
                </div>
                <div className="flex flex-wrap gap-4 pt-1 text-xs">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={fallbackRcs}
                      onChange={(e) => setFallbackRcs(e.target.checked)}
                    />
                    1st Fallback: RCS
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={fallbackSms}
                      onChange={(e) => setFallbackSms(e.target.checked)}
                    />
                    2nd Fallback: SMS (DLT)
                  </label>
                </div>
              </details>

              <Step4ScheduleSend
                name={name}
                onNameChange={(value) => {
                  setNameEdited(true);
                  setName(value);
                }}
                template={template}
                audience={audience}
                scheduledAt={scheduledAt}
                estimatedReach={estimatedReach}
                isScheduled={scheduleLater}
                onScheduleChange={(later) => {
                  setScheduleLater(later);
                  if (!later) setScheduledAt('');
                }}
                onScheduledAtChange={setScheduledAt}
                targetMps={targetMps}
                onTargetMpsChange={setTargetMps}
                onSend={handleSend}
                onSaveDraft={handleSaveDraft}
                onBack={() => setCurrentStep(2)}
                isProcessing={isProcessing}
                progress={progress}
              />
            </fieldset>
          )}
        </div>
      </div>
    </div>
  );
}
