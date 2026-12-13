-- ============================================================================
-- Migration 077: Meta WhatsApp Native Storefront & WABA Catalog Linking
-- Additive migration.
-- Adds:
--   1. meta_waba_catalog_links  — records which catalog is linked to each WABA
--                                 and the current native storefront / cart state.
--   2. meta_whatsapp_storefront — per-account intended storefront configuration
--                                 and eligibility verdict (read from Meta API).
-- Does NOT touch existing meta_travel_catalogs tables.
-- Does NOT auto-link or auto-enable anything.
-- All live Meta writes require explicit owner approval.
-- ============================================================================

-- 1. WABA ↔ Catalog link records (read-only reflection of Meta state + local intent)
CREATE TABLE IF NOT EXISTS public.meta_waba_catalog_links (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id              uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  waba_id                 text NOT NULL,
  catalog_id              text NOT NULL,
  -- Meta-side state (populated by verify_storefront API call)
  meta_link_confirmed     boolean NOT NULL DEFAULT false,
  storefront_enabled      boolean NOT NULL DEFAULT false,
  cart_enabled            boolean NOT NULL DEFAULT false,
  catalog_visibility      text NOT NULL DEFAULT 'unknown'
                            CHECK (catalog_visibility IN ('show', 'hide', 'unknown')),
  -- Eligibility verdict from Meta commerce settings endpoint
  eligibility_status      text NOT NULL DEFAULT 'unknown'
                            CHECK (eligibility_status IN (
                              'eligible',
                              'not_linked',
                              'permission_denied',
                              'unsupported_catalog_type',
                              'existing_conflict',
                              'unsupported_smb_operation',
                              'unknown'
                            )),
  -- Human-readable notes from Meta error or our assessment
  eligibility_note        text,
  -- Timestamps
  last_verified_at        timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, waba_id)
);

-- 2. Per-account storefront intent and Graph API verification results
CREATE TABLE IF NOT EXISTS public.meta_whatsapp_storefront (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id              uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- Which catalog is intended/confirmed as the native storefront catalog
  intended_catalog_id     text,
  intended_catalog_name   text,
  -- Whether we have owner approval to attempt linking
  link_approved           boolean NOT NULL DEFAULT false,
  link_approved_by        uuid REFERENCES auth.users(id),
  link_approved_at        timestamptz,
  -- Meta's authoritative state (from commerce settings API)
  meta_catalog_id         text,
  storefront_active       boolean NOT NULL DEFAULT false,
  cart_active             boolean NOT NULL DEFAULT false,
  -- Legacy conflict guard
  legacy_conflict_noted   boolean NOT NULL DEFAULT false,
  -- Overall assessment
  overall_status          text NOT NULL DEFAULT 'not_configured'
                            CHECK (overall_status IN (
                              'not_configured',
                              'pending_approval',
                              'link_approved',
                              'connected',
                              'access_verified',
                              'empty_inventory',
                              'not_linked_to_whatsapp',
                              'insufficient_permissions',
                              'unsupported_catalog_type',
                              'existing_catalog_conflict',
                              'unsupported_smb_operation',
                              'sync_failed',
                              'unknown'
                            )),
  last_error              text,
  last_verified_at        timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id)
);

-- 3. Indexes
CREATE INDEX IF NOT EXISTS idx_meta_waba_catalog_links_account
  ON public.meta_waba_catalog_links(account_id);

CREATE INDEX IF NOT EXISTS idx_meta_whatsapp_storefront_account
  ON public.meta_whatsapp_storefront(account_id);

-- 4. RLS
ALTER TABLE public.meta_waba_catalog_links    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_whatsapp_storefront   ENABLE ROW LEVEL SECURITY;

-- meta_waba_catalog_links policies
CREATE POLICY "meta_waba_catalog_links_select_policy"
  ON public.meta_waba_catalog_links FOR SELECT
  USING (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));
CREATE POLICY "meta_waba_catalog_links_insert_policy"
  ON public.meta_waba_catalog_links FOR INSERT
  WITH CHECK (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));
CREATE POLICY "meta_waba_catalog_links_update_policy"
  ON public.meta_waba_catalog_links FOR UPDATE
  USING (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ))
  WITH CHECK (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));
CREATE POLICY "meta_waba_catalog_links_delete_policy"
  ON public.meta_waba_catalog_links FOR DELETE
  USING (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));

-- meta_whatsapp_storefront policies
CREATE POLICY "meta_whatsapp_storefront_select_policy"
  ON public.meta_whatsapp_storefront FOR SELECT
  USING (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));
CREATE POLICY "meta_whatsapp_storefront_insert_policy"
  ON public.meta_whatsapp_storefront FOR INSERT
  WITH CHECK (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));
CREATE POLICY "meta_whatsapp_storefront_update_policy"
  ON public.meta_whatsapp_storefront FOR UPDATE
  USING (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ))
  WITH CHECK (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));
CREATE POLICY "meta_whatsapp_storefront_delete_policy"
  ON public.meta_whatsapp_storefront FOR DELETE
  USING (account_id IN (
    SELECT account_id FROM account_members WHERE user_id = auth.uid()
  ));


-- 5. Keep redeem_invitation guard in sync with new storefront tables
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config_secrets WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_docs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhooks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM travel_connectors WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tour_packages WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM travel_bookings WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM travel_payment_events WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM travel_fare_rules WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_calls WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM travel_scheduler_settings WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_sales_agents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM crm_connectors WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_missions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_mission_drafts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM opt_consent_events WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_segments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_lists WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM template_ai_prompts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tracked_links WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tracked_link_clicks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ads_campaigns WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversation_credit_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM commerce_settings WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM commerce_products WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM commerce_orders WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM wa_forms WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM wa_form_submissions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM interaktive_lists WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM crm_tasks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM workspace_teams WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversation_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_events WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_event_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_intent_rules WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM voice_ai_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_channels WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_lead_submissions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM v3_decision_cases WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_travel_catalogs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_travel_inventory WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_travel_feeds WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_travel_sync_jobs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_travel_audit_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_travel_publication_approvals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_waba_catalog_links WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM meta_whatsapp_storefront WHERE account_id = v_old_account_id
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your current account contains existing business data; export or delete it before joining another account'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts
  WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;
