-- ============================================================
-- 065: India-first defaults (INR + IST Asia/Kolkata) &
--      Meta Graph API v26.0 capabilities (MM Lite, Calling
--      Quality Rating, Template AI Review Score & v26 fields)
-- ============================================================

-- 1. Account & CRM currency/timezone defaults -> INR + Asia/Kolkata (IST)
ALTER TABLE public.accounts
  ALTER COLUMN default_currency SET DEFAULT 'INR';

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS default_timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata';

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS default_country_code TEXT NOT NULL DEFAULT '91';

-- Upgrade existing accounts currently defaulting to USD -> INR per user confirmation
UPDATE public.accounts
  SET default_currency = 'INR'
  WHERE default_currency = 'USD' OR default_currency IS NULL;

-- 2. Default currency on deals, travel bookings, and tour packages -> INR
ALTER TABLE public.deals
  ALTER COLUMN currency SET DEFAULT 'INR';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'travel_bookings'
  ) THEN
    ALTER TABLE public.travel_bookings ALTER COLUMN currency SET DEFAULT 'INR';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tour_packages'
  ) THEN
    ALTER TABLE public.tour_packages ALTER COLUMN currency SET DEFAULT 'INR';
  END IF;
END $$;

-- 3. Meta v26.0 WhatsApp config & Calling Quality + MM Lite opt-in
ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS calling_quality_rating TEXT;

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS calling_quality_updated_at TIMESTAMPTZ;

ALTER TABLE public.whatsapp_config
  ADD COLUMN IF NOT EXISTS use_mm_lite_api BOOLEAN NOT NULL DEFAULT false;

-- 4. Broadcast MM Lite routing, TTL & frequency cap telemetry
ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS use_mm_lite_api BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS ttl_seconds INTEGER;

ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS frequency_cap_skipped_count INTEGER NOT NULL DEFAULT 0;

-- 5. Template AI score, category audit & named parameter format
ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS parameter_format TEXT NOT NULL DEFAULT 'POSITIONAL';

ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS ai_review_score INTEGER;

ALTER TABLE public.message_templates
  ADD COLUMN IF NOT EXISTS ai_review_report JSONB;
