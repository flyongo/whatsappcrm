-- ============================================================
-- Migration 073: FLYONGO CRM V3 Decision & Fulfillment Ledger
-- Supports Quote Recovery, Trip Radar, and Money-to-Ticket
-- reconciliation with separate payment vs ticket states and
-- idempotency-key deduplication.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.v3_decision_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  workflow_type TEXT NOT NULL CHECK (workflow_type IN ('quote_recovery', 'trip_radar', 'money_to_ticket')),
  state TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (state IN ('DRAFT', 'APPROVED', 'DISPATCHING', 'PENDING_UNKNOWN', 'VERIFIED', 'DENIED', 'CANCELLED')),
  payment_state TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_state IN ('unpaid', 'captured', 'settled', 'refunded')),
  ticket_state TEXT NOT NULL DEFAULT 'unissued'
    CHECK (ticket_state IN ('unissued', 'pending_unknown', 'ticketed', 'failed')),
  idempotency_key TEXT NOT NULL,
  quote_hash TEXT,
  route_code TEXT,
  airport_origin TEXT,
  airport_destination TEXT,
  amount_inr NUMERIC(12, 2),
  currency TEXT NOT NULL DEFAULT 'INR',
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_v3_decision_cases_acct_wf
  ON public.v3_decision_cases(account_id, workflow_type, state);

ALTER TABLE public.v3_decision_cases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS v3_decision_cases_select ON public.v3_decision_cases;
CREATE POLICY v3_decision_cases_select ON public.v3_decision_cases FOR SELECT
  USING (account_id IN (SELECT account_id FROM public.account_members WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS v3_decision_cases_write ON public.v3_decision_cases;
CREATE POLICY v3_decision_cases_write ON public.v3_decision_cases FOR ALL
  USING (account_id IN (SELECT account_id FROM public.account_members WHERE user_id = auth.uid()))
  WITH CHECK (account_id IN (SELECT account_id FROM public.account_members WHERE user_id = auth.uid()));
