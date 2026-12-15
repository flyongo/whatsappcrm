-- ============================================================
-- Migration 079: Per-Account Business Type, Optional Modules,
-- and Per-Business Meta App Credentials
-- Preserves existing accounts (including FLYONGO) as 'travel'
-- with all modules enabled while allowing new signups to pick
-- 'travel' or 'general' and toggle optional modules per account.
-- ============================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS business_type TEXT NOT NULL DEFAULT 'travel';

ALTER TABLE public.accounts
  DROP CONSTRAINT IF EXISTS accounts_business_type_check;

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_business_type_check
  CHECK (business_type IN ('travel', 'general'));

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS enabled_modules JSONB NOT NULL DEFAULT '{
    "travel_desk": true,
    "travel_catalogs": true,
    "commerce": true,
    "ads": true,
    "ai_concierge": true
  }'::jsonb;

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS meta_app_id TEXT,
  ADD COLUMN IF NOT EXISTS meta_app_secret TEXT;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_business_name TEXT;
  v_business_type TEXT;
  v_modules JSONB;
  v_account_id UUID;
BEGIN
  v_full_name := COALESCE(NEW.raw_user_meta_data->>'full_name', '');
  v_business_name := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'business_name'), ''), NULLIF(v_full_name, ''), NEW.email, 'My account');
  v_business_type := CASE
    WHEN LOWER(COALESCE(NEW.raw_user_meta_data->>'business_type', '')) = 'general' THEN 'general'
    ELSE 'travel'
  END;

  v_modules := CASE
    WHEN v_business_type = 'general' THEN
      '{"travel_desk": false, "travel_catalogs": false, "commerce": true, "ads": true, "ai_concierge": true}'::jsonb
    ELSE
      '{"travel_desk": true, "travel_catalogs": true, "commerce": true, "ads": true, "ai_concierge": true}'::jsonb
  END;

  INSERT INTO public.accounts (name, owner_user_id, business_type, enabled_modules)
  VALUES (v_business_name, NEW.id, v_business_type, v_modules)
  RETURNING id INTO v_account_id;

  INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
  VALUES (NEW.id, v_full_name, NEW.email, v_account_id, 'owner');

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Failed to bootstrap account/profile for user %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;
