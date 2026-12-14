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

## 2. Temporary Scratch Shims Used During Local Testing (Never Committed)
To unblock full-stack local `supabase@2.113.0` testing without mutating upstream `001`–`076`, the following **scratch-only** shims were used inside the disposable `wacrm-catalog-staging` directory:
1. Renamed `064_fare_negotiation_two_layer_fees.sql` → `0641_fare_negotiation_two_layer_fees.sql` and `065_perisclaw_missions_and_approvals.sql` → `0651_perisclaw_missions_and_approvals.sql` in scratch.
2. Added `0721_staging_compat_account_members_view.sql` (`CREATE OR REPLACE VIEW public.account_members` over `profiles` + `CREATE OR REPLACE FUNCTION public.current_account_id()`).
3. Applied `staging-grants.sql` (`GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role` and `authenticated`) for `001`–`076` tables created by `postgres` on local Docker.

---

## 3. Fresh-Installation vs. Existing-Deployment Reconciliation Strategy

### A. Existing Deployments (where `001`–`076` are already applied)
1. Take a verified database backup / snapshot (`pg_dump` or Supabase Point-in-Time Recovery checkpoint).
2. Inspect `SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;` on the target database before any change.
3. Apply `077_meta_whatsapp_storefront.sql` as an additive forward migration (zero table drops, zero history rewrites).

### B. Fresh Installations & CI Replay (`supabase db reset --local`) — **Requires Separate Owner Approval**
1. **Owner Approval Gate**: Explicitly approve renumbering the two duplicate files (`064_fare_negotiation_two_layer_fees.sql`, `065_perisclaw_missions_and_approvals.sql`) and updating `073`–`075` RLS policies to `public.is_account_member(...)` (or adding a canonical `072b` helper + policy normalization migration).
2. **Remote History Integrity**: If `064`/`065` were already applied to production/staging under another version string or manual SQL, record the exact `schema_migrations` mapping **without** re-executing already-applied DDL, and verify schema equivalence via `pg_dump --schema-only` diff.
3. **Rollback / Recovery**: Preserve all additive tables (`074`–`077`); never drop populated tables on application rollback. Use forward-repair migrations for any schema correction.
