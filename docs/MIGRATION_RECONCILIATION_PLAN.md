# FLYONGO CRM — Database Migration Reconciliation & Upgrade Plan

**Branch**: `rc-meta-whatsapp-catalog-integration`  
**Canonical Membership Model**: `017_account_sharing.sql` (`public.profiles(account_id, account_role)` one-account-per-user + `SECURITY DEFINER` helper `public.is_account_member(target_account_id uuid, min_role account_role_enum)`).

---

## 1. Inventory of Pre-Existing Upstream Migration Issues (`001`–`076`)

| Migration File(s) | Issue Observed on Clean Replay (`supabase@2.113.0`) | Canonical Equivalent |
|---|---|---|
| `064_ai_sales_agent_and_universal_connectors.sql` & `064_fare_negotiation_two_layer_fees.sql` | Duplicate numeric version prefix `064` causes `schema_migrations_pkey` (`SQLSTATE 23505`) on `supabase db reset --local`. | Requires distinct version prefixes (e.g. `064` + `0641` or `2026...` timestamp) on fresh installs, paired with remote `schema_migrations` tracking reconciliation if already applied manually. |
| `065_india_first_and_meta_v26.sql` & `065_perisclaw_missions_and_approvals.sql` | Duplicate numeric version prefix `065` causes `schema_migrations_pkey` (`SQLSTATE 23505`). | Same as above (`065` + `0651`). |
| `073_v3_travel_decision_ledger.sql` (lines 42, 46, 47) | References `public.account_members`, which does not exist in `001`–`072`. | `public.is_account_member(account_id, 'viewer' \| 'agent')` |
| `074_meta_travel_catalogs.sql` (lines 111–132) | References `public.current_account_id()`, which is not defined in `001`–`073`. | `public.is_account_member(account_id, 'viewer' \| 'admin')` |
| `075_meta_travel_catalogs_v1_1.sql` (lines 67–79) | References `account_members`, which does not exist in `001`–`074`. | `public.is_account_member(account_id, 'viewer' \| 'admin')` |

### Status of `077_meta_whatsapp_storefront.sql` (This Branch)
- Uses `public.is_account_member(account_id, 'viewer')` for `SELECT` and `public.is_account_member(account_id, 'admin')` for `INSERT`/`UPDATE`/`DELETE`.
- Includes explicit least-privilege grants (`GRANT SELECT, INSERT, UPDATE, DELETE ON public.meta_waba_catalog_links, public.meta_whatsapp_storefront TO authenticated, service_role;`) — zero `anon` access.
- Updates `public.redeem_invitation(p_token_hash)` to guard both `meta_waba_catalog_links` and `meta_whatsapp_storefront` before deleting an old empty account.

---

## 2. Committed Local Reconciliation (Clean Replay Verified on `supabase@2.113.0`)
1. **Duplicate Prefixes Resolved**:
   - `064_fare_negotiation_two_layer_fees.sql` → `0641_fare_negotiation_two_layer_fees.sql`
   - `065_perisclaw_missions_and_approvals.sql` → `0651_perisclaw_missions_and_approvals.sql`
2. **Canonical Membership & RLS Fixed (`073`–`075`)**:
   - `073_v3_travel_decision_ledger.sql`: replaced `public.account_members` with `public.is_account_member(account_id, 'viewer' | 'agent')` + explicit `authenticated, service_role` grants.
   - `074_meta_travel_catalogs.sql`: replaced `public.current_account_id()` with `public.is_account_member(account_id, 'viewer' | 'admin')` + explicit `authenticated, service_role` grants.
   - `075_meta_travel_catalogs_v1_1.sql`: replaced `account_members` with `public.is_account_member(account_id, 'viewer' | 'admin')` + explicit `authenticated, service_role` grants.
3. **Explicit Narrowly Scoped Grants (`078`)**:
   - Replaced the earlier blanket `pg_tables` loop with `078_least_privilege_public_grants.sql` granting only:
     - `SELECT, UPDATE` on `public.profiles, public.accounts` to `authenticated` (matching their `SELECT`/`UPDATE` RLS policies).
     - `SELECT, INSERT, UPDATE, DELETE` on `public.whatsapp_config, public.account_invitations, public.contacts, public.conversations, public.messages` to `authenticated` (all RLS-protected).
     - `SELECT, INSERT, UPDATE, DELETE` on those same 7 tables to `service_role`.
     - Zero `anon` privileges, zero sequence grants, and zero expansion on unrelated billing/API-key/audit tables.

---

## 3. Fresh-Installation vs. Existing-Deployment Reconciliation Strategy

### A. Existing Deployments (where `001`–`076` or earlier `073`–`077` / `5eea56b` `078` may exist)
1. Take a verified database backup / snapshot (`pg_dump` or Supabase Point-in-Time Recovery checkpoint).
2. Inspect `SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;` and `information_schema.role_table_grants` in an owner-approved read-only session before any change.
3. **Remote Tracking Mapping (Requires Separate Owner Approval)**: If `064_fare_negotiation_two_layer_fees.sql` or `065_perisclaw_missions_and_approvals.sql` were already applied remotely under `064`/`065` or manual SQL, verify DDL equivalence via `pg_dump --schema-only` before updating `supabase_migrations.schema_migrations` — never mark unapplied DDL as applied.
4. **Earlier `073`–`077` or Blanket `078` Provenance**: Editing historical SQL does not update already-applied databases. If an existing deployment already ran earlier `073`–`075` (broken RLS references) or the earlier `5eea56b` blanket `078`, issue an explicit, owner-reviewed forward reconciliation migration (updating RLS policies / revoking unintended grants only after checking pre-existing hosted grants). Otherwise, apply `077_meta_whatsapp_storefront.sql` and `078_least_privilege_public_grants.sql` as additive forward migrations.

### B. Fresh Installations & CI Replay (`supabase db reset --local`)
- Verified directly from the committed checkout with `supabase@2.113.0` (`001`–`078`), zero untracked renames, zero compatibility shims, and zero manual role grants.
- Rollback / Recovery: Preserve all additive tables (`074`–`078`); never drop populated tables on application rollback. Use forward-repair migrations for any schema correction.
