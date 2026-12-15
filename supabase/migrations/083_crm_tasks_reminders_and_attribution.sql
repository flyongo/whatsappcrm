-- Migration 083: Add team attribution, 10-minute pre-due reminders, and AI auto-detection metadata to crm_tasks

ALTER TABLE public.crm_tasks
  ADD COLUMN IF NOT EXISTS completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_by_name text,
  ADD COLUMN IF NOT EXISTS created_by_name text,
  ADD COLUMN IF NOT EXISTS remind_before_minutes integer NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_detected boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS task_category text NOT NULL DEFAULT 'general';

CREATE INDEX IF NOT EXISTS idx_crm_tasks_pending_due
  ON public.crm_tasks (account_id, status, due_at)
  WHERE status NOT IN ('completed', 'cancelled');
