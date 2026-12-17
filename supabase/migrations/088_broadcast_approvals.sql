-- ============================================================================
-- Migration 088: Dual-Approval Workflow for Broadcasts
-- ============================================================================
-- Requires every new broadcast to pass:
--   1. External review via an expiring hashed opaque token (/review/broadcast)
--   2. Internal approval by a different signed-in team member (admin/owner)
-- before dispatch, resume, or scheduled cron execution can release it.

CREATE TABLE IF NOT EXISTS public.broadcast_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id UUID NOT NULL REFERENCES public.broadcasts(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending_external'
    CHECK (status IN ('pending_external', 'pending_internal', 'approved', 'rejected')),
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  token_hash TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  payload_digest TEXT NOT NULL,
  external_name TEXT,
  external_comment TEXT,
  external_decided_at TIMESTAMPTZ,
  internal_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  internal_comment TEXT,
  internal_decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (broadcast_id)
);

CREATE INDEX IF NOT EXISTS idx_broadcast_approvals_token_hash
  ON public.broadcast_approvals (token_hash)
  WHERE token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_broadcast_approvals_account_status
  ON public.broadcast_approvals (account_id, status);

ALTER TABLE public.broadcast_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Account members can read broadcast approvals" ON public.broadcast_approvals;
CREATE POLICY "Account members can read broadcast approvals"
  ON public.broadcast_approvals
  FOR SELECT
  USING (public.is_account_member(account_id, 'viewer'));

DROP POLICY IF EXISTS "Admins can manage broadcast approvals" ON public.broadcast_approvals;
CREATE POLICY "Admins can manage broadcast approvals"
  ON public.broadcast_approvals
  FOR ALL
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));
