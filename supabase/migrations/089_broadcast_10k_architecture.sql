-- 089_broadcast_10k_architecture.sql
-- Durable, horizontally scalable, tier-aware WhatsApp broadcast architecture (10K-100K+ recipients).
-- Idempotent: safe to run multiple times.

-- 1. Account tier & throughput metadata on whatsapp_config
ALTER TABLE IF EXISTS whatsapp_config
  ADD COLUMN IF NOT EXISTS messaging_limit_tier text DEFAULT 'TIER_2K',
  ADD COLUMN IF NOT EXISTS quality_rating text DEFAULT 'GREEN',
  ADD COLUMN IF NOT EXISTS throughput_level text DEFAULT 'STANDARD',
  ADD COLUMN IF NOT EXISTS is_coexistence boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS limits_synced_at timestamptz;

-- 2. Per-campaign telemetry columns on broadcasts
ALTER TABLE IF EXISTS broadcasts
  ADD COLUMN IF NOT EXISTS target_mps numeric(6,2),
  ADD COLUMN IF NOT EXISTS effective_mps numeric(6,2),
  ADD COLUMN IF NOT EXISTS p50_latency_ms integer,
  ADD COLUMN IF NOT EXISTS p95_latency_ms integer,
  ADD COLUMN IF NOT EXISTS skipped_131049 integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS undeliverable_131026 integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS throttled_130429 integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quota_deferred_count integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS estimated_eta_sec integer;

-- 3. Chunking / idempotency / lease columns on broadcast_recipients
ALTER TABLE IF EXISTS broadcast_recipients
  ADD COLUMN IF NOT EXISTS normalized_phone text,
  ADD COLUMN IF NOT EXISTS chunk_index integer,
  ADD COLUMN IF NOT EXISTS lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS scheduled_next_window timestamptz,
  ADD COLUMN IF NOT EXISTS meta_error_code text,
  ADD COLUMN IF NOT EXISTS request_duration_ms integer;

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_chunk_status
  ON broadcast_recipients (broadcast_id, chunk_index, status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_broadcast_recipients_broadcast_phone_uniq
  ON broadcast_recipients (broadcast_id, normalized_phone)
  WHERE normalized_phone IS NOT NULL;

-- 4. Meta Media ID cache (per phone_number_id, sha256_hash, mime_type; expires in 30 days)
CREATE TABLE IF NOT EXISTS wa_media_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  phone_number_id text NOT NULL,
  sha256_hash text NOT NULL,
  mime_type text NOT NULL,
  media_id text NOT NULL,
  source_url text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (phone_number_id, sha256_hash, mime_type)
);

CREATE INDEX IF NOT EXISTS idx_wa_media_cache_expiry
  ON wa_media_cache (phone_number_id, expires_at);

-- 5. Opt-out suppression list (STOP / unsubscribe auto-captured by webhook)
CREATE TABLE IF NOT EXISTS wa_opt_outs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  normalized_phone text NOT NULL,
  reason text DEFAULT 'keyword',
  source_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, normalized_phone)
);

CREATE INDEX IF NOT EXISTS idx_wa_opt_outs_lookup
  ON wa_opt_outs (account_id, normalized_phone);

CREATE INDEX IF NOT EXISTS idx_wa_opt_outs_phone
  ON wa_opt_outs (normalized_phone);

-- 6. Forward-only monotonic status transition helper (prevents out-of-order webhook regression)
CREATE OR REPLACE FUNCTION wa_status_rank(p_status text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(coalesce(p_status, ''))
    WHEN 'queued' THEN 1
    WHEN 'pending' THEN 1
    WHEN 'sending' THEN 2
    WHEN 'accepted' THEN 3
    WHEN 'sent' THEN 4
    WHEN 'delivered' THEN 5
    WHEN 'read' THEN 6
    WHEN 'replied' THEN 7
    WHEN 'failed' THEN 3
    WHEN 'skipped_cap' THEN 3
    WHEN 'undeliverable' THEN 3
    ELSE 0
  END;
$$;
