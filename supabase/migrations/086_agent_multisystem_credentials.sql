-- ============================================================
-- Migration 086: Employee User ID / Code & Multi-System Controls
-- ============================================================
-- Adds employee_code, multi_device_enabled, and force_password_change
-- to profiles and account_invitations. Idempotent.
-- ============================================================

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS employee_code TEXT,
  ADD COLUMN IF NOT EXISTS multi_device_enabled BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS force_password_change BOOLEAN DEFAULT false;

ALTER TABLE account_invitations
  ADD COLUMN IF NOT EXISTS employee_code TEXT,
  ADD COLUMN IF NOT EXISTS multi_device_enabled BOOLEAN DEFAULT true;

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
      employee_code = COALESCE(NULLIF(NEW.employee_code, ''), employee_code),
      multi_device_enabled = COALESCE(NEW.multi_device_enabled, multi_device_enabled),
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
