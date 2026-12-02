-- ============================================================
-- 062_travelogy_upi_fare_rules_and_ai.sql
--
-- 1. Widen travel_connectors providers ('travelogy', 'bank_upi').
-- 2. Add travel_fare_rules for Regular Quoted Fare vs Negotiated Net Fare.
-- 3. Add UPI/bank screenshot proof + fare-breakdown columns to travel_bookings.
-- 4. Widen notifications.type, flow_nodes.node_type ('negotiate_fare'),
--    and ai_configs/ai_usage_log provider ('gemini').
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- 1. travel_connectors providers
ALTER TABLE travel_connectors
  DROP CONSTRAINT IF EXISTS travel_connectors_provider_check;

ALTER TABLE travel_connectors
  ADD CONSTRAINT travel_connectors_provider_check
  CHECK (provider IN (
    'amadeus',
    'duffel',
    'travelogy',
    'custom_rest',
    'razorpay',
    'stripe',
    'bank_upi',
    'custom_payment'
  ));

-- 2. travel_fare_rules (Regular Quoted Fare vs Negotiated Net Fare)
CREATE TABLE IF NOT EXISTS travel_fare_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 100,
  route_pattern TEXT NOT NULL DEFAULT '*',
  airline_codes TEXT[] NOT NULL DEFAULT '{}',
  quoted_markup_percent NUMERIC(6,2) NOT NULL DEFAULT 5,
  quoted_markup_fixed NUMERIC(12,2) NOT NULL DEFAULT 300,
  negotiated_markup_percent NUMERIC(6,2) NOT NULL DEFAULT 2,
  negotiated_markup_fixed NUMERIC(12,2) NOT NULL DEFAULT 150,
  min_profit_floor NUMERIC(12,2) NOT NULL DEFAULT 100,
  negotiation_mode TEXT NOT NULL DEFAULT 'lowest_net_across_apis'
    CHECK (negotiation_mode IN (
      'lowest_net_across_apis',
      'travelogy_net_only',
      'discount_from_quote'
    )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_travel_fare_rules_account_active
  ON travel_fare_rules(account_id, is_active, priority ASC);

ALTER TABLE travel_fare_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS travel_fare_rules_select ON travel_fare_rules;
CREATE POLICY travel_fare_rules_select ON travel_fare_rules FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS travel_fare_rules_insert ON travel_fare_rules;
CREATE POLICY travel_fare_rules_insert ON travel_fare_rules FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS travel_fare_rules_update ON travel_fare_rules;
CREATE POLICY travel_fare_rules_update ON travel_fare_rules FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS travel_fare_rules_delete ON travel_fare_rules;
CREATE POLICY travel_fare_rules_delete ON travel_fare_rules FOR DELETE
  USING (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON travel_fare_rules;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON travel_fare_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 3. travel_bookings: payment proof & fare-rule breakdown
ALTER TABLE travel_bookings
  DROP CONSTRAINT IF EXISTS travel_bookings_payment_status_check;

ALTER TABLE travel_bookings
  ADD CONSTRAINT travel_bookings_payment_status_check
  CHECK (payment_status IN (
    'unpaid',
    'link_sent',
    'proof_submitted',
    'paid',
    'failed',
    'refunded'
  ));

ALTER TABLE travel_bookings
  ADD COLUMN IF NOT EXISTS payment_screenshot_url TEXT,
  ADD COLUMN IF NOT EXISTS payment_proof_message_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_proof_received_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS quoted_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS net_cost_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS negotiated_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS supplier_provider TEXT,
  ADD COLUMN IF NOT EXISTS supplier_connector_id UUID REFERENCES travel_connectors(id) ON DELETE SET NULL;

-- 4. notifications.type
ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'conversation_assigned',
    'booking_paid_manual_action',
    'booking_created',
    'booking_payment_proof_received'
  ));

-- 5. flow_nodes.node_type
ALTER TABLE flow_nodes
  DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;

ALTER TABLE flow_nodes
  ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start',
    'send_buttons',
    'send_list',
    'send_message',
    'send_media',
    'collect_input',
    'condition',
    'set_tag',
    'handoff',
    'http_fetch',
    'flight_search',
    'negotiate_fare',
    'tour_catalog',
    'create_payment_booking',
    'end'
  ));

-- 6. ai_configs + ai_usage_log provider ('gemini')
ALTER TABLE ai_configs
  DROP CONSTRAINT IF EXISTS ai_configs_provider_check;

ALTER TABLE ai_configs
  ADD CONSTRAINT ai_configs_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'openai_compatible', 'gemini'));

ALTER TABLE ai_usage_log
  DROP CONSTRAINT IF EXISTS ai_usage_log_provider_check;

ALTER TABLE ai_usage_log
  ADD CONSTRAINT ai_usage_log_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'openai_compatible', 'gemini'));
