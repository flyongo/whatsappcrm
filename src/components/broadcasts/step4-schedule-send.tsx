'use client';

import { useEffect, useState } from 'react';
import { countAudience, type AudienceConfig } from '@/lib/broadcast-audience';
import { createClient } from '@/lib/supabase/client';
import { MessageTemplate } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ArrowLeft, Send, Loader2, Users, Save, CalendarClock, Gauge } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface Step4Props {
  name: string;
  onNameChange: (name: string) => void;
  template: MessageTemplate;
  audience: AudienceConfig;
  scheduledAt?: string;
  onScheduledAtChange?: (isoLocal: string) => void;
  throttleMs?: number;
  onThrottleMsChange?: (ms: number) => void;
  onSend: () => void;
  onSaveDraft?: () => void;
  onBack: () => void;
  isProcessing: boolean;
  progress: number;
}

export function Step4ScheduleSend({
  name,
  onNameChange,
  template,
  audience,
  scheduledAt = '',
  onScheduledAtChange,
  throttleMs = 150,
  onThrottleMsChange,
  onSend,
  onSaveDraft,
  onBack,
  isProcessing,
  progress,
}: Step4Props) {
  const t = useTranslations('Broadcasts.wizard');
  const [showConfirm, setShowConfirm] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [estimatedReach, setEstimatedReach] = useState<number>(0);
  const [loadingReach, setLoadingReach] = useState(true);

  useEffect(() => {
    async function calculateReach() {
      setLoadingReach(true);
      try {
        setEstimatedReach((await countAudience(createClient(), audience)) ?? 0);
      } catch {
        setEstimatedReach(0);
      } finally {
        setLoadingReach(false);
      }
    }

    calculateReach();
  }, [audience]);

  const isScheduled = Boolean(scheduledAt.trim());
  const canReview = !!name.trim() && !loadingReach && !isProcessing;
  const audienceLabel =
    audience.type === 'all'
      ? t('scheduleSend.audienceAll')
      : audience.type === 'tags'
        ? t('scheduleSend.audienceTags')
        : audience.type === 'csv'
          ? t('scheduleSend.audienceCsv')
          : audience.type === 'retarget'
            ? t('scheduleSend.audienceRetarget')
            : t('scheduleSend.audienceField');

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t('scheduleSend.title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('scheduleSend.subtitle')}
        </p>
      </div>

      {/* Broadcast Name */}
      <div>
        <label htmlFor="broadcast-name" className="mb-1.5 block text-sm font-medium text-foreground">{t('scheduleSend.broadcastName')}</label>
        <Input
          id="broadcast-name" value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={t('scheduleSend.broadcastNamePlaceholder')}
          className="border-border bg-muted text-foreground placeholder:text-muted-foreground"
        />
      </div>

      {/* Summary Card */}
      <div className="rounded-xl border border-border bg-card/50 p-4 space-y-3">
        <p className="text-sm font-medium text-foreground">{t('scheduleSend.summary')}</p>
        <div className="grid grid-cols-2 gap-4 text-sm [overflow-wrap:anywhere] sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.template')}</p>
            <p className="text-foreground">{template.name}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.audience')}</p>
            <p className="text-foreground">{audienceLabel}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.estimatedReach')}</p>
            <div className="flex items-center gap-1.5">
              {loadingReach ? (
                <Loader2 className="h-3 w-3 animate-spin text-primary" />
              ) : (
                <>
                  <Users className="h-3.5 w-3.5 text-primary" />
                  <p className="font-medium text-foreground">{estimatedReach.toLocaleString()}</p>
                </>
              )}
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.language')}</p>
            <p className="text-foreground">{template.language ?? 'en_US'}</p>
          </div>
        </div>
      </div>

      {/* Scheduling & Delivery Pacing */}
      <div className="rounded-xl border border-border bg-card/50 p-4 space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="broadcast-time" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
              <CalendarClock className="h-3.5 w-3.5 text-primary" />
              {t('scheduleSend.scheduleTimeLabel')}
            </label>
            <Input
              id="broadcast-time" type="datetime-local"
              value={scheduledAt}
              onChange={(e) => onScheduledAtChange?.(e.target.value)}
              className="border-border bg-muted text-foreground"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t('scheduleSend.scheduleTimeHint')}
            </p>
          </div>
          <div>
            <label htmlFor="broadcast-pace" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Gauge className="h-3.5 w-3.5 text-primary" />
              {t('scheduleSend.throttleLabel')}
            </label>
            <select
              id="broadcast-pace" value={String(throttleMs)}
              onChange={(e) => onThrottleMsChange?.(Number(e.target.value) || 150)}
              className="w-full rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
            >
              <option value="150">{t('scheduleSend.throttleFast')}</option>
              <option value="500">{t('scheduleSend.throttleBalanced')}</option>
              <option value="1500">{t('scheduleSend.throttleSafe')}</option>
              <option value="2000">{t('scheduleSend.throttleUltraSafe')}</option>
            </select>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t('scheduleSend.throttleHint')}
            </p>
          </div>
        </div>
      </div>

      {/* Processing overlay */}
      {isProcessing && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <p className="text-sm font-medium text-foreground">{t('scheduleSend.sending')}</p>
            </div>
            <span className="text-xs font-medium text-primary">{progress}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-muted">
            <div
              className="h-1.5 rounded-full bg-primary transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      <div className="sticky bottom-0 z-10 grid grid-cols-2 gap-2 border-t bg-background/95 py-3 backdrop-blur sm:flex sm:items-center [&_button]:min-h-11">
        <Button
          variant="outline"
          onClick={onBack}
          disabled={isProcessing}
          className="border-border text-muted-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('back')}
        </Button>

        <div className="contents sm:ml-auto sm:flex sm:gap-2">
          {onSaveDraft && (
            <Button
              variant="outline"
              onClick={onSaveDraft}
              disabled={!name.trim() || isProcessing}
              className="border-border text-muted-foreground hover:bg-muted disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {t('scheduleSend.saveDraft')}
            </Button>
          )}

          <Dialog open={showConfirm} onOpenChange={(open) => {
            setReviewed(false);
            setShowConfirm(open);
          }}>
          <DialogTrigger
            render={
              <Button
                disabled={!canReview}
                className="col-span-2 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              />
            }
          >
            <Send className="h-4 w-4" />
            {t('scheduleSend.title')}
          </DialogTrigger>
          <DialogContent className="max-h-[90dvh] overflow-y-auto border-border bg-popover [overflow-wrap:anywhere] sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">{t('scheduleSend.confirmTitle')}</DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t.rich('scheduleSend.confirmDesc', {
                  count: estimatedReach,
                  template: template.name,
                  b: (chunks) => (
                    <span className="font-medium text-popover-foreground">{chunks}</span>
                  ),
                })}
              </DialogDescription>
            </DialogHeader>
            <dl className="space-y-3 rounded-xl border bg-muted/50 p-4 text-sm">
              {[
                [t('scheduleSend.broadcastName'), name],
                [t('scheduleSend.audience'), audienceLabel],
                [t('scheduleSend.throttleLabel'), throttleMs + ' ms'],
                [t('scheduleSend.title'), isScheduled
                  ? new Date(scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' })
                  : t('scheduleSend.sendNow')],
              ].map(([label, value]) => (
                <div key={label} className="grid gap-1 sm:grid-cols-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium sm:text-right">{value}</dd>
                </div>
              ))}
            </dl>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
              <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={reviewed}
                onChange={(event) => setReviewed(event.target.checked)} />
              I reviewed the audience, template and delivery time.
            </label>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setShowConfirm(false)}
                className="border-border text-muted-foreground"
              >
                {t('cancel')}
              </Button>
              <Button
                disabled={!reviewed || !canReview}
                onClick={() => {
                  if (!reviewed || !canReview) return;
                  setReviewed(false);
                  setShowConfirm(false);
                  onSend();
                }}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Send className="h-4 w-4" />
                {isScheduled ? t('scheduleSend.scheduleButton') : t('scheduleSend.sendNow')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        </div>
      </div>
    </div>
  );
}
