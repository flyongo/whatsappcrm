-- ============================================================
-- 066: Meta Graph API v27.0 Subscribed Webhooks & Template Formats
--      - WABA v27.0 health/alert event stream & display name status
--      - Template format types (DEFAULT, CATALOG, CALL_PERMISSION_REQUEST, CAROUSEL)
--      - Template category reclassification audit (`previous_category`)
-- ============================================================

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS display_name_status TEXT;

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS waba_health_events JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS last_v27_webhook_at TIMESTAMPTZ;

ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS template_format TEXT NOT NULL DEFAULT 'DEFAULT';

ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS catalog_id TEXT;

ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS previous_category TEXT;
