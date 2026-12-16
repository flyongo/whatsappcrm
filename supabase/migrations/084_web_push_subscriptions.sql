-- Migration 084: Web Push VAPID keys & per-device PushSubscription storage
-- Enables true background OS notifications + sound on Desktop, Android, and iOS 16.4+ PWAs even when the browser/app is closed.

CREATE TABLE IF NOT EXISTS public.web_push_vapid_keys (
  id text PRIMARY KEY DEFAULT 'default',
  public_key text NOT NULL,
  private_key text NOT NULL,
  subject text NOT NULL DEFAULT 'mailto:support@flyongo.travel',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.web_push_vapid_keys ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.web_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  sound_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_account
  ON public.web_push_subscriptions (account_id);

CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_user
  ON public.web_push_subscriptions (user_id);

ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "web_push_subscriptions_own_select" ON public.web_push_subscriptions;
CREATE POLICY "web_push_subscriptions_own_select"
  ON public.web_push_subscriptions
  FOR SELECT
  USING (user_id = auth.uid() AND public.is_account_member(account_id));

DROP POLICY IF EXISTS "web_push_subscriptions_own_insert" ON public.web_push_subscriptions;
CREATE POLICY "web_push_subscriptions_own_insert"
  ON public.web_push_subscriptions
  FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.is_account_member(account_id));

DROP POLICY IF EXISTS "web_push_subscriptions_own_update" ON public.web_push_subscriptions;
CREATE POLICY "web_push_subscriptions_own_update"
  ON public.web_push_subscriptions
  FOR UPDATE
  USING (user_id = auth.uid() AND public.is_account_member(account_id));

DROP POLICY IF EXISTS "web_push_subscriptions_own_delete" ON public.web_push_subscriptions;
CREATE POLICY "web_push_subscriptions_own_delete"
  ON public.web_push_subscriptions
  FOR DELETE
  USING (user_id = auth.uid() AND public.is_account_member(account_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.web_push_subscriptions TO authenticated;
