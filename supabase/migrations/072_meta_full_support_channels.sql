-- ============================================================
-- Migration 072: Add 'meta_ads' to meta_channels.channel CHECK
-- ============================================================

ALTER TABLE public.meta_channels
  DROP CONSTRAINT IF EXISTS meta_channels_channel_check;

ALTER TABLE public.meta_channels
  ADD CONSTRAINT meta_channels_channel_check
  CHECK (channel IN ('messenger', 'instagram', 'meta_lead_ads', 'meta_ads', 'webchat'));
