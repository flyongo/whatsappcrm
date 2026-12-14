-- ============================================================
-- Migration 078: Explicit Narrowly Scoped Grants (Local/CI Parity)
-- Grants only the explicit table privileges required by the CRM,
-- authentication, WhatsApp config, and webhook paths for
-- authenticated and service_role without blanket public-schema
-- CRUD loops or any anon privileges.
-- Migrations 073-075 and 077 grant access to their own tables.
-- ============================================================

GRANT SELECT, UPDATE ON TABLE public.profiles, public.accounts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.whatsapp_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.account_invitations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.contacts, public.conversations, public.messages TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.accounts,
  public.whatsapp_config,
  public.account_invitations,
  public.contacts,
  public.conversations,
  public.messages
TO service_role;
