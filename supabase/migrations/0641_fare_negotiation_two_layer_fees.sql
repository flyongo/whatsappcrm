-- ============================================================
-- 064_fare_negotiation_two_layer_fees.sql
--
-- Two-layer Flight API & Fare Negotiation Rules:
--   Layer 1 (Airline Regular/Standard Fare):
--     + Platform Fees: Domestic (₹599/Adult, ₹599/Child, ₹199/Infant <2y)
--                      International (₹799/Adult, ₹799/Child, ₹799/Infant)
--   Layer 2 (Nett Fare API):
--     + Flyongo Service Fees (negotiated_markup_percent + negotiated_markup_fixed)
--     + Flexible Platform/Convenience Fees (full / percentage / custom_amount / waive)
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE travel_fare_rules
  ADD COLUMN IF NOT EXISTS route_scope TEXT NOT NULL DEFAULT 'all';

ALTER TABLE travel_fare_rules
  DROP CONSTRAINT IF EXISTS travel_fare_rules_route_scope_check;

ALTER TABLE travel_fare_rules
  ADD CONSTRAINT travel_fare_rules_route_scope_check
  CHECK (route_scope IN ('all', 'domestic', 'international'));

ALTER TABLE travel_fare_rules
  ADD COLUMN IF NOT EXISTS domestic_adult_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 599,
  ADD COLUMN IF NOT EXISTS domestic_child_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 599,
  ADD COLUMN IF NOT EXISTS domestic_infant_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 199,
  ADD COLUMN IF NOT EXISTS international_adult_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 799,
  ADD COLUMN IF NOT EXISTS international_child_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 799,
  ADD COLUMN IF NOT EXISTS international_infant_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 799,
  ADD COLUMN IF NOT EXISTS platform_fee_mode TEXT NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS platform_fee_percent NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS custom_adult_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS custom_child_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS custom_infant_platform_fee NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE travel_fare_rules
  DROP CONSTRAINT IF EXISTS travel_fare_rules_platform_fee_mode_check;

ALTER TABLE travel_fare_rules
  ADD CONSTRAINT travel_fare_rules_platform_fee_mode_check
  CHECK (platform_fee_mode IN ('full', 'percentage', 'custom_amount', 'waive'));
