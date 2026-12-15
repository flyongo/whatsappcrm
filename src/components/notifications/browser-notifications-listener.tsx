"use client";

import { useBrowserNotifications } from "@/hooks/use-browser-notifications";
import { TaskReminderWatcher } from "@/components/notifications/task-reminder-watcher";

/**
 * Headless + global reminder watcher. Mount ONCE per signed-in dashboard
 * tab so desktop notifications and 10-minute pre-due task pop-ups fire on
 * every dashboard page, not just the inbox.
 */
export function BrowserNotificationsListener() {
  useBrowserNotifications();
  return <TaskReminderWatcher />;
}
