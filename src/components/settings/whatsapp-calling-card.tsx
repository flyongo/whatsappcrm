'use client';

import { useCallback, useEffect, useState } from 'react';
import { PhoneCall, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import type { WhatsAppCallingSettings } from '@/lib/whatsapp/calling-api';

const WEEKDAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;

export function WhatsAppCallingCard({
  isConnected,
  canEdit,
}: {
  isConnected: boolean;
  canEdit: boolean;
}) {
  const t = useTranslations('Settings.whatsapp');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [showCallIcon, setShowCallIcon] = useState(true);
  const [hoursEnabled, setHoursEnabled] = useState(true);
  const [openTime, setOpenTime] = useState('0930');
  const [closeTime, setCloseTime] = useState('2030');

  const loadSettings = useCallback(async () => {
    if (!isConnected || !canEdit) return;
    setLoading(true);
    try {
      const res = await fetch('/api/whatsapp/calls/settings');
      if (!res.ok) return;
      const data = (await res.json()) as { calling?: WhatsAppCallingSettings };
      const c = data.calling;
      if (c) {
        setEnabled(c.status === 'ENABLED');
        setShowCallIcon(c.call_icon_visibility !== 'DISABLE_ALL');
        setHoursEnabled(c.call_hours?.status === 'ENABLED');
        const firstDay = c.call_hours?.weekly_operating_hours?.[0];
        if (firstDay?.open_time) setOpenTime(firstDay.open_time);
        if (firstDay?.close_time) setCloseTime(firstDay.close_time);
      }
    } catch {
      // Non-fatal if Calling API is not yet provisioned on the WABA.
    } finally {
      setLoading(false);
    }
  }, [isConnected, canEdit]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const calling: WhatsAppCallingSettings = {
        status: enabled ? 'ENABLED' : 'DISABLED',
        call_icon_visibility: showCallIcon ? 'DEFAULT' : 'DISABLE_ALL',
        callback_permission_status: enabled ? 'ENABLED' : 'DISABLED',
        call_hours: {
          status: hoursEnabled ? 'ENABLED' : 'DISABLED',
          timezone_id: 'Asia/Kolkata',
          weekly_operating_hours: hoursEnabled
            ? WEEKDAYS.map((day) => ({
                day_of_week: day,
                open_time: openTime.replace(/\D/g, '').padStart(4, '0').slice(0, 4),
                close_time: closeTime.replace(/\D/g, '').padStart(4, '0').slice(0, 4),
              }))
            : [],
        },
      };
      const res = await fetch('/api/whatsapp/calls/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calling }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update Calling API settings');
      toast.success(t('callingSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update Calling API');
    } finally {
      setSaving(false);
    }
  };

  if (!isConnected) return null;

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base text-foreground">
          <PhoneCall className="size-4 text-emerald-400" />
          {t('callingTitle')}
        </CardTitle>
        <CardDescription>{t('callingDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {t('callingLoading')}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <Label className="text-sm text-foreground">{t('callingEnableLabel')}</Label>
              <Switch
                checked={enabled}
                onCheckedChange={setEnabled}
                disabled={!canEdit}
              />
            </div>

            <div className="flex items-center justify-between">
              <Label className="text-sm text-foreground">{t('callingIconLabel')}</Label>
              <Switch
                checked={showCallIcon}
                onCheckedChange={setShowCallIcon}
                disabled={!canEdit || !enabled}
              />
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm text-foreground">{t('callingHoursLabel')}</Label>
                <Switch
                  checked={hoursEnabled}
                  onCheckedChange={setHoursEnabled}
                  disabled={!canEdit || !enabled}
                />
              </div>
              {hoursEnabled && enabled && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <Label className="text-xs text-muted-foreground">{t('callingOpenTime')}</Label>
                    <Input
                      value={openTime}
                      onChange={(e) => setOpenTime(e.target.value)}
                      placeholder="0930"
                      disabled={!canEdit}
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">{t('callingCloseTime')}</Label>
                    <Input
                      value={closeTime}
                      onChange={(e) => setCloseTime(e.target.value)}
                      placeholder="2030"
                      disabled={!canEdit}
                    />
                  </div>
                </div>
              )}
            </div>

            {canEdit && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleSave()}
                >
                  {saving ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <Save className="mr-1.5 size-3.5" />
                  )}
                  {t('callingSave')}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
