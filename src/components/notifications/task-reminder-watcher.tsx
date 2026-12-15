'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BellRing, CheckCircle2, Clock, MessageSquare, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { playMessageChime } from '@/lib/notifications/sound';
import type { CrmTask } from '@/types';

const CATEGORY_LABELS: Record<string, string> = {
  web_checkin: 'Web Check-In',
  boarding_pass: 'Boarding Pass',
  payment: 'Payment Follow-Up',
  tour_package: 'Tour Package',
  callback: 'Callback',
  billing: 'Invoice / Quote',
  general: 'Task Reminder',
};

async function fireTaskOsNotification(task: CrmTask, dueTimeLabel: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const url = task.conversation_id ? `/inbox?c=${task.conversation_id}` : '/tasks';
  const body = `${task.contact?.name || task.contact?.phone || 'Client'} · Due at ${dueTimeLabel}`;
  const options: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
    data?: { url?: string };
  } = {
    body,
    tag: `crm-task-${task.id}`,
    icon: '/icons/icon-any-192.png',
    badge: '/icons/icon-any-192.png',
    requireInteraction: true,
    renotify: true,
    vibrate: [220, 100, 220],
    data: { url },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(`Reminder: ${task.title}`, options);
        return;
      }
    }
    new Notification(`Reminder: ${task.title}`, options);
  } catch {
    // Non-fatal
  }
}

export function TaskReminderWatcher() {
  const router = useRouter();
  const [activeTask, setActiveTask] = useState<CrmTask | null>(null);
  const [completing, setCompleting] = useState(false);
  const triggeredIdsRef = useRef<Set<string>>(new Set());
  const snoozeUntilRef = useRef<Map<string, number>>(new Map());

  const checkTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/tasks?status=todo');
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as { tasks?: CrmTask[] };
      const tasks = data.tasks ?? [];
      const now = Date.now();

      for (const task of tasks) {
        if (!task.due_at) continue;
        if (task.status === 'completed' || task.status === 'cancelled') continue;

        const snoozeUntil = snoozeUntilRef.current.get(task.id);
        if (snoozeUntil) {
          if (now < snoozeUntil) continue;
          snoozeUntilRef.current.delete(task.id);
          triggeredIdsRef.current.delete(task.id);
        }

        if (task.reminder_sent_at || triggeredIdsRef.current.has(task.id)) continue;

        const dueMs = new Date(task.due_at).getTime();
        if (!Number.isFinite(dueMs)) continue;
        const leadMs = (task.remind_before_minutes ?? 10) * 60_000;
        if (now < dueMs - leadMs) continue;

        triggeredIdsRef.current.add(task.id);
        playMessageChime();
        const dueLabel = new Date(task.due_at).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        void fireTaskOsNotification(task, dueLabel);
        void fetch('/api/tasks', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: task.id,
            reminder_sent_at: new Date().toISOString(),
          }),
        }).catch(() => undefined);

        setActiveTask((prev) => prev ?? task);
        break;
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    const initialTimer = setTimeout(() => void checkTasks(), 3500);
    const interval = setInterval(() => void checkTasks(), 25_000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [checkTasks]);

  const handleMarkDone = async () => {
    if (!activeTask || completing) return;
    setCompleting(true);
    try {
      const res = await fetch('/api/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: activeTask.id, status: 'completed' }),
      });
      const json = (await res.json().catch(() => ({}))) as { task?: CrmTask; error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not complete task');
      const doneBy = json.task?.completed_by_name;
      toast.success(
        doneBy ? `Task marked done by ${doneBy}` : 'Task marked done',
      );
      setActiveTask(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to complete task');
    } finally {
      setCompleting(false);
    }
  };

  const handleSnooze = () => {
    if (!activeTask) return;
    snoozeUntilRef.current.set(activeTask.id, Date.now() + 5 * 60_000);
    toast.info('Reminder snoozed for 5 minutes');
    setActiveTask(null);
  };

  if (!activeTask) return null;

  const dueFormatted = activeTask.due_at
    ? new Date(activeTask.due_at).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '';
  const categoryLabel =
    CATEGORY_LABELS[activeTask.task_category || 'general'] || 'Task Reminder';

  return (
    <Dialog open={Boolean(activeTask)} onOpenChange={(open) => !open && setActiveTask(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30">
              <BellRing className="mr-1 h-3 w-3" />
              {categoryLabel}
            </Badge>
            {activeTask.auto_detected && (
              <Badge variant="secondary" className="text-[10px]">
                <Sparkles className="mr-1 h-2.5 w-2.5" />
                Auto-Detected
              </Badge>
            )}
          </div>
          <DialogTitle className="pt-1 text-base">{activeTask.title}</DialogTitle>
          <DialogDescription className="space-y-1 text-xs">
            {activeTask.contact && (
              <span className="block font-medium text-foreground">
                Client: {activeTask.contact.name || activeTask.contact.phone}
              </span>
            )}
            {dueFormatted && (
              <span className="flex items-center gap-1 text-amber-600 dark:text-amber-300 font-medium">
                <Clock className="h-3.5 w-3.5" />
                Due: {dueFormatted} ({activeTask.remind_before_minutes ?? 10} min reminder)
              </span>
            )}
            {activeTask.description && (
              <span className="block pt-1 text-muted-foreground">
                {activeTask.description}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleSnooze}>
              Snooze 5m
            </Button>
            {activeTask.conversation_id && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const cid = activeTask.conversation_id;
                  setActiveTask(null);
                  router.push(`/inbox?c=${cid}`);
                }}
              >
                <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                Open Chat
              </Button>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            disabled={completing}
            onClick={() => void handleMarkDone()}
            className="bg-emerald-600 text-white hover:bg-emerald-700"
          >
            <CheckCircle2 className="mr-1.5 h-4 w-4" />
            {completing ? 'Saving...' : 'Mark Done ✓'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
