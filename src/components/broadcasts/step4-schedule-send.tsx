'use client';

import { useEffect, useState } from 'react';
import { type AudienceConfig } from '@/lib/broadcast-audience';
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
  estimatedReach: number;
  isScheduled: boolean;
  onScheduleChange: (later: boolean) => void;
  scheduledAt?: string;
  onScheduledAtChange?: (isoLocal: string) => void;
  targetMps?: number;
  onTargetMpsChange?: (ms: number) => void;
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
  estimatedReach,
  isScheduled,
  onScheduleChange,
  scheduledAt = '',
  onScheduledAtChange,
  targetMps = 65,
  onTargetMpsChange,
  onSend,
  onSaveDraft,
  onBack,
  isProcessing,
  progress,
}: Step4Props) {
  const t = useTranslations('Broadcasts.wizard');
  const [showConfirm, setShowConfirm] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isScheduled) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isScheduled]);
  const validTime = !isScheduled || Date.parse(scheduledAt) > now;
  const canReview = !!name.trim() && estimatedReach > 0 && validTime && !isProcessing;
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
              <Users className="h-3.5 w-3.5 text-primary" />
              <p className="font-medium text-foreground">{estimatedReach.toLocaleString()}</p>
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
            <fieldset className="mb-3 flex flex-wrap gap-4 text-sm">
              <legend className="sr-only">Delivery time</legend>
              <label><input type="radio" name="delivery" checked={!isScheduled} onChange={() => onScheduleChange(false)} /> Send Now</label>
              <label><input type="radio" name="delivery" checked={isScheduled} onChange={() => onScheduleChange(true)} /> Schedule Later</label>
            </fieldset>
            {isScheduled && <>
            <label htmlFor="broadcast-time" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
              <CalendarClock className="h-3.5 w-3.5 text-primary" />
              {t('scheduleSend.scheduleTimeLabel')}
            </label>
            <Input
              id="broadcast-time" type="datetime-local"
              value={scheduledAt} required aria-invalid={!validTime}
              onChange={(e) => onScheduledAtChange?.(e.target.value)}
              className="border-border bg-muted text-foreground"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Local time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
            </p>
            {!validTime && <p role="alert" className="text-xs text-destructive">Choose a future delivery time.</p>}
            </>}
          </div>
          <div>
            <label htmlFor="broadcast-pace" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Gauge className="h-3.5 w-3.5 text-primary" />
              {t('scheduleSend.throttleLabel')}
            </label>
            <select
              id="broadcast-pace" value={String(targetMps)}
              onChange={(e) => onTargetMpsChange?.(Number(e.target.value) || 65)}
              className="w-full rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
            >
              <option value="65">Standard (65 MPS)</option>
              <option value="40">Balanced (40 MPS)</option>
              <option value="16">Coexistence (16 MPS)</option>
            </select>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Target messages per second. Server limits may reduce this rate.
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
              disabled={!canReview}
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
                [t('scheduleSend.throttleLabel'), targetMps + ' MPS'],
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
                  if (isScheduled && !(Date.parse(scheduledAt) > Date.now())) {
                    setNow(Date.now());
                    setShowConfirm(false);
                    return;
                  }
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
