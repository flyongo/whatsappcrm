"use client";

import { useBrowserNotifications } from "@/hooks/use-browser-notifications";
import { TaskReminderWatcher } from "@/components/notifications/task-reminder-watcher";
import { HeadsUpNotificationCenter } from "@/components/notifications/heads-up-notification-center";

/**
 * Headless + global reminder & WhatsApp heads-up watcher. Mount ONCE per signed-in
 * dashboard tab so OS notifications, floating heads-up quick-reply banners, call
 * overlays, and 10-minute pre-due task pop-ups fire on every dashboard page.
 */
export function BrowserNotificationsListener() {
  useBrowserNotifications();
  return (
    <>
      <HeadsUpNotificationCenter />
      <TaskReminderWatcher />
    </>
  );
}
