import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  computePayloadHash,
  pushTravelCatalogBatch,
  redactSensitiveText,
} from '@/lib/travel-catalogs/meta-catalog-client'
import {
  assertModuleEnabledResponse,
  evaluateTravelCatalogAccess,
  isProhibitedLegacyCatalog,
} from '@/lib/travel-catalogs/feature-flags'
import type { TravelCatalogVertical } from '@/lib/travel-catalogs/types'

export async function POST(request: Request) {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes

    const { supabase, accountId, userId, role } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      catalog_ref?: string
      mode?: 'dry_run' | 'incremental' | 'full'
      approval_id?: string
    } | null

    if (!body?.catalog_ref) {
      return NextResponse.json({ error: 'catalog_ref is required' }, { status: 400 })
    }

    const mode = body.mode ?? 'dry_run'
    const dryRun = mode === 'dry_run'

    const { data: cat } = await supabase
      .from('meta_travel_catalogs')
      .select('*')
      .eq('id', body.catalog_ref)
      .eq('account_id', accountId)
      .maybeSingle()

    if (!cat) {
      return NextResponse.json({ error: 'Catalog not found' }, { status: 404 })
    }

    if (isProhibitedLegacyCatalog(cat.catalog_id)) {
      return NextResponse.json(
        { error: 'Legacy catalog 643257817184779 is strictly prohibited.' },
        { status: 403 },
      )
    }

    const access = evaluateTravelCatalogAccess({
      accountEnabled: cat.feature_enabled ?? true,
      accountPaused: cat.account_sync_paused ?? false,
      catalogPaused: cat.sync_paused ?? !cat.sync_enabled,
      role,
    })

    if (!dryRun && !access.canExecuteLiveMetaWrite) {
      return NextResponse.json(
        { error: access.reason || 'Live Meta writes are disabled.', code: 'LIVE_WRITE_FORBIDDEN' },
        { status: 403 },
      )
    }

    const { data: items } = await supabase
      .from('meta_travel_inventory')
      .select('*')
      .eq('account_id', accountId)
      .eq('catalog_ref', cat.id)
      .in('status', dryRun ? ['draft', 'approved', 'published'] : ['approved'])

    const eligible = items ?? []
    const payloads = eligible.map((i) => i.meta_mapped_payload as Record<string, unknown>)
    const payloadHash = computePayloadHash(payloads)

    if (!dryRun) {
      if (!body.approval_id) {
        return NextResponse.json(
          { error: 'Explicit approval_id is required for live Meta catalog writes.' },
          { status: 400 },
        )
      }
      // Atomically claim the approval once to prevent replay or concurrent execution
      const { data: claimedApproval, error: claimErr } = await supabase
        .from('meta_travel_publication_approvals')
        .update({
          status: 'executed',
          executed_at: new Date().toISOString(),
        })
        .eq('id', body.approval_id)
        .eq('account_id', accountId)
        .eq('catalog_id', cat.id)
        .eq('status', 'approved')
        .eq('payload_hash', payloadHash)
        .gt('expires_at', new Date().toISOString())
        .select('*')
        .maybeSingle()

      if (claimErr || !claimedApproval) {
        return NextResponse.json(
          {
            error:
              'Approval could not be atomically claimed (not found, already consumed, expired, or payload hash mismatch).',
          },
          { status: 409 },
        )
      }
    }

    let accessToken = ''
    if (!dryRun) {
      const { data: waConfig } = await supabase
        .from('whatsapp_config')
        .select('access_token')
        .eq('account_id', accountId)
        .maybeSingle()
      if (!waConfig?.access_token) {
        return NextResponse.json({ error: 'Missing Meta access token' }, { status: 400 })
      }
      accessToken = decrypt(waConfig.access_token)
    }

    const result = await pushTravelCatalogBatch({
      catalogId: cat.catalog_id,
      vertical: cat.vertical as TravelCatalogVertical,
      accessToken,
      items: payloads,
      dryRun,
    })

    const { data: job } = await supabase
      .from('meta_travel_sync_jobs')
      .insert({
        account_id: accountId,
        catalog_ref: cat.id,
        mode,
        status: result.failed > 0 && result.succeeded === 0 ? 'failed' : 'completed',
        total_items: eligible.length,
        processed_items: eligible.length,
        succeeded_items: result.succeeded,
        failed_items: result.failed,
        batch_handle: result.batchHandle,
        approval_id: body.approval_id ?? null,
        payload_hash: payloadHash,
        error_summary: redactSensitiveText(result.errors.slice(0, 5).join('; ')) || null,
        started_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (!dryRun && body.approval_id) {
      await supabase
        .from('meta_travel_publication_approvals')
        .update({
          status: 'executed',
          executed_at: new Date().toISOString(),
          execution_result: {
            succeeded: result.succeeded,
            failed: result.failed,
            batchHandle: result.batchHandle,
          },
        })
        .eq('id', body.approval_id)
        .eq('account_id', accountId)
    }

    await supabase.from('meta_travel_audit_logs').insert({
      account_id: accountId,
      catalog_ref: cat.id,
      actor_user_id: userId,
      action: dryRun ? 'sync_dry_run' : 'sync_live_push',
      details: { mode, total: eligible.length, ...result },
    })

    return NextResponse.json({ job, result })
  } catch (err) {
    return toErrorResponse(err)
  }
}
