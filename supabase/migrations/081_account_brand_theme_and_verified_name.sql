-- ============================================================
-- Migration 081: WhatsApp Verified Business Name & Account Brand Theme
-- 1. Caches Meta Graph API `verified_name` on whatsapp_config so the
--    sidebar and browser title display the verified company name.
-- 2. Stores per-account `brand_theme` JSONB on accounts so new
--    non-FLYONGO businesses default to WhatsApp Green and can pick
--    or match their own brand color for all teammates.
-- ============================================================

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS verified_name TEXT;

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS brand_theme JSONB DEFAULT NULL;
