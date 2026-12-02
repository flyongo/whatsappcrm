-- ============================================================
-- 061_travel_connectors_and_bookings.sql
--
-- Travel & tourism connectors, tour package catalog, unified
-- flight/tour bookings queue (offline + live API + payment ->
-- manual ticketing), idempotent payment webhook log, and widened
-- flow/notification constraints.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- ============================================================
-- 1. travel_connectors (Flight APIs & Payment Gateways)
-- ============================================================
CREATE TABLE IF NOT EXISTS travel_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('flight_api', 'payment_gateway')),
  provider TEXT NOT NULL CHECK (provider IN (
    'amadeus',
    'duffel',
    'custom_rest',
    'razorpay',
    'stripe',
    'custom_payment'
  )),
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  secrets_encrypted TEXT,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT,
  last_test_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_travel_connectors_account_cat
  ON travel_connectors(account_id, category, is_active);

CREATE UNIQUE INDEX IF NOT EXISTS idx_travel_connectors_default
  ON travel_connectors(account_id, category)
  WHERE is_default = TRUE AND is_active = TRUE;

ALTER TABLE travel_connectors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS travel_connectors_select ON travel_connectors;
CREATE POLICY travel_connectors_select ON travel_connectors FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS travel_connectors_insert ON travel_connectors;
CREATE POLICY travel_connectors_insert ON travel_connectors FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS travel_connectors_update ON travel_connectors;
CREATE POLICY travel_connectors_update ON travel_connectors FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS travel_connectors_delete ON travel_connectors;
CREATE POLICY travel_connectors_delete ON travel_connectors FOR DELETE
  USING (is_account_member(account_id, 'admin'));

DROP TRIGGER IF EXISTS set_updated_at ON travel_connectors;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON travel_connectors
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- 2. tour_packages
-- ============================================================
CREATE TABLE IF NOT EXISTS tour_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  destination TEXT NOT NULL,
  duration_days INTEGER NOT NULL DEFAULT 1 CHECK (duration_days > 0),
  duration_nights INTEGER NOT NULL DEFAULT 0 CHECK (duration_nights >= 0),
  price_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  short_description TEXT,
  inclusions TEXT,
  itinerary JSONB NOT NULL DEFAULT '[]'::jsonb,
  highlights TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_tour_packages_account_active
  ON tour_packages(account_id, is_active, created_at DESC);

ALTER TABLE tour_packages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tour_packages_select ON tour_packages;
CREATE POLICY tour_packages_select ON tour_packages FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS tour_packages_insert ON tour_packages;
CREATE POLICY tour_packages_insert ON tour_packages FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS tour_packages_update ON tour_packages;
CREATE POLICY tour_packages_update ON tour_packages FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS tour_packages_delete ON tour_packages;
CREATE POLICY tour_packages_delete ON tour_packages FOR DELETE
  USING (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON tour_packages;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON tour_packages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- 3. travel_bookings (Flight + Tour bookings & manual ticketing queue)
-- ============================================================
CREATE TABLE IF NOT EXISTS travel_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  booking_ref TEXT NOT NULL,
  booking_type TEXT NOT NULL CHECK (booking_type IN ('flight', 'tour')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'live_api', 'whatsapp_flow')),
  status TEXT NOT NULL DEFAULT 'inquiry' CHECK (status IN (
    'inquiry',
    'quoted',
    'awaiting_payment',
    'paid_pending_booking',
    'ticketed',
    'cancelled',
    'refunded'
  )),
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  assigned_agent_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES deals(id) ON DELETE SET NULL,
  tour_package_id UUID REFERENCES tour_packages(id) ON DELETE SET NULL,
  customer_name TEXT,
  customer_phone TEXT,
  customer_email TEXT,
  -- Flight booking fields
  origin TEXT,
  destination TEXT,
  departure_date DATE,
  return_date DATE,
  trip_type TEXT DEFAULT 'one_way' CHECK (trip_type IN ('one_way', 'round_trip', 'multi_city')),
  passengers_count INTEGER NOT NULL DEFAULT 1 CHECK (passengers_count > 0),
  cabin_class TEXT DEFAULT 'economy',
  flight_offer JSONB,
  -- Tour package fields
  travel_start_date DATE,
  travelers_count INTEGER NOT NULL DEFAULT 1 CHECK (travelers_count > 0),
  tour_snapshot JSONB,
  -- Pricing & payment
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN (
    'unpaid',
    'link_sent',
    'paid',
    'failed',
    'refunded'
  )),
  payment_provider TEXT,
  payment_connector_id UUID REFERENCES travel_connectors(id) ON DELETE SET NULL,
  payment_link_id TEXT,
  payment_link_url TEXT,
  payment_reference TEXT,
  paid_at TIMESTAMPTZ,
  -- Manual ticketing / fulfillment after payment
  pnr TEXT,
  ticket_number TEXT,
  supplier_ref TEXT,
  voucher_url TEXT,
  ticketed_at TIMESTAMPTZ,
  ticketed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  agent_notes TEXT,
  passenger_details JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, booking_ref)
);

CREATE INDEX IF NOT EXISTS idx_travel_bookings_account_status
  ON travel_bookings(account_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_travel_bookings_contact
  ON travel_bookings(account_id, contact_id);

CREATE INDEX IF NOT EXISTS idx_travel_bookings_payment_link
  ON travel_bookings(payment_link_id)
  WHERE payment_link_id IS NOT NULL;

ALTER TABLE travel_bookings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS travel_bookings_select ON travel_bookings;
CREATE POLICY travel_bookings_select ON travel_bookings FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS travel_bookings_insert ON travel_bookings;
CREATE POLICY travel_bookings_insert ON travel_bookings FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS travel_bookings_update ON travel_bookings;
CREATE POLICY travel_bookings_update ON travel_bookings FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS travel_bookings_delete ON travel_bookings;
CREATE POLICY travel_bookings_delete ON travel_bookings FOR DELETE
  USING (is_account_member(account_id, 'agent'));

DROP TRIGGER IF EXISTS set_updated_at ON travel_bookings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON travel_bookings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'travel_bookings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE travel_bookings;
  END IF;
END $$;

-- ============================================================
-- 4. travel_payment_events (idempotent payment webhook log)
-- ============================================================
CREATE TABLE IF NOT EXISTS travel_payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES travel_bookings(id) ON DELETE SET NULL,
  connector_id UUID REFERENCES travel_connectors(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processed',
  amount NUMERIC(12,2),
  currency TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, provider, external_event_id)
);

CREATE INDEX IF NOT EXISTS idx_travel_payment_events_booking
  ON travel_payment_events(booking_id, created_at DESC);

ALTER TABLE travel_payment_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS travel_payment_events_select ON travel_payment_events;
CREATE POLICY travel_payment_events_select ON travel_payment_events FOR SELECT
  USING (is_account_member(account_id));

-- ============================================================
-- 5. Widen notifications.type & flow_nodes.node_type
-- ============================================================
ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'conversation_assigned',
    'booking_paid_manual_action',
    'booking_created'
  ));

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
    'tour_catalog',
    'create_payment_booking',
    'end'
  ));
