-- ============================================================
-- Migration 080: Per-Account Brand Logo URL
-- Synced automatically when a business uploads or fetches its
-- WhatsApp Business profile photo, or falls back to neutral
-- upload placeholder for non-FLYONGO accounts.
-- ============================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS logo_url TEXT;

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS display_phone_number TEXT;
