-- ============================================================
-- Migration 085: Ultra-Modern Agent Management & Email Invites
-- ============================================================
-- Adds rich employee/agent metadata, workload capacity,
-- granular permission overrides, suspension control, and
-- email/department fields on account_invitations.
-- Idempotent — safe to run multiple times.
-- ============================================================

-- 1. Enrich profiles with agent/employee management fields
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS job_title TEXT,
  ADD COLUMN IF NOT EXISTS skills TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS max_concurrent_chats INTEGER DEFAULT 15,
  ADD COLUMN IF NOT EXISTS auto_assign_enabled BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS custom_permissions JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS shift_hours TEXT,
  ADD COLUMN IF NOT EXISTS daily_reply_target INTEGER DEFAULT 40;

-- 2. Enrich account_invitations with email & onboarding metadata
ALTER TABLE account_invitations
  ADD COLUMN IF NOT EXISTS invited_email TEXT,
  ADD COLUMN IF NOT EXISTS invited_name TEXT,
  ADD COLUMN IF NOT EXISTS invited_phone TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS job_title TEXT,
  ADD COLUMN IF NOT EXISTS skills TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS max_concurrent_chats INTEGER DEFAULT 15,
  ADD COLUMN IF NOT EXISTS invite_mode TEXT DEFAULT 'link',
  ADD COLUMN IF NOT EXISTS email_dispatched_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_account_invitations_email
  ON account_invitations(account_id, invited_email)
  WHERE invited_email IS NOT NULL;

-- 3. Trigger: when an invitation is redeemed, copy onboarding metadata
--    onto the accepting user's profile without altering existing redeem RPCs.
CREATE OR REPLACE FUNCTION apply_invitation_metadata_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.accepted_at IS NOT NULL AND OLD.accepted_at IS NULL AND NEW.accepted_by_user_id IS NOT NULL THEN
    UPDATE profiles
    SET
      phone = COALESCE(NULLIF(NEW.invited_phone, ''), phone),
      department = COALESCE(NULLIF(NEW.department, ''), department),
      job_title = COALESCE(NULLIF(NEW.job_title, ''), job_title),
      skills = CASE
        WHEN NEW.skills IS NOT NULL AND array_length(NEW.skills, 1) > 0 THEN NEW.skills
        ELSE skills
      END,
      max_concurrent_chats = COALESCE(NEW.max_concurrent_chats, max_concurrent_chats),
      updated_at = NOW()
    WHERE user_id = NEW.accepted_by_user_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_apply_invitation_metadata ON account_invitations;
CREATE TRIGGER trg_apply_invitation_metadata
  AFTER UPDATE OF accepted_at ON account_invitations
  FOR EACH ROW
  EXECUTE FUNCTION apply_invitation_metadata_to_profile();
