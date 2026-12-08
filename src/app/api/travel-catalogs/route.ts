import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { VERIFIED_META_TRAVEL_CATALOGS } from '@/lib/travel-catalogs/types'
import { assertNotLegacyConflictCatalog } from '@/lib/travel-catalogs/meta-catalog-client'
import { assertModuleEnabledResponse } from '@/lib/travel-catalogs/feature-flags'

export async function GET() {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes
    const { supabase, accountId } = await requireRole('agent')

    const [catRes, invRes, feedRes, jobRes, auditRes] = await Promise.all([
      supabase
        .from('meta_travel_catalogs')
        .select('*')
        .eq('account_id', accountId)
        .order('vertical', { ascending: true }),
      supabase
        .from('meta_travel_inventory')
        .select('*')
        .eq('account_id', accountId)
        .order('updated_at', { ascending: false })
        .limit(200),
      supabase
        .from('meta_travel_feeds')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('meta_travel_sync_jobs')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('meta_travel_audit_logs')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(50),
    ])

    return NextResponse.json({
      catalogs: catRes.data ?? [],
      inventory: invRes.data ?? [],
      feeds: feedRes.data ?? [],
      jobs: jobRes.data ?? [],
      auditLogs: auditRes.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      action?: 'seed_verified' | 'add_catalog'
      catalog_id?: string
      name?: string
      vertical?: 'flights' | 'destinations' | 'hotels'
    } | null

    if (body?.action === 'seed_verified') {
      const rows = VERIFIED_META_TRAVEL_CATALOGS.map((c) => ({
        account_id: accountId,
        catalog_id: c.catalog_id,
        name: c.name,
        vertical: c.vertical,
        business_id: c.business_id,
        app_id: c.app_id,
        connectivity_status: 'unknown',
      }))

      const { data, error } = await supabase
        .from('meta_travel_catalogs')
        .upsert(rows, { onConflict: 'account_id,catalog_id' })
        .select()

      if (error) return NextResponse.json({ error: error.message }, { status: 500 })

      await supabase.from('meta_travel_audit_logs').insert({
        account_id: accountId,
        actor_user_id: userId,
        action: 'seed_verified_catalogs',
        details: { count: rows.length },
      })

      return NextResponse.json({ catalogs: data ?? [] }, { status: 201 })
    }

    const catalogId = body?.catalog_id?.trim() ?? ''
    if (!catalogId || !body?.name?.trim() || !body?.vertical) {
      return NextResponse.json(
        { error: 'catalog_id, name, and vertical are required' },
        { status: 400 },
      )
    }

    assertNotLegacyConflictCatalog(catalogId)

    const { data, error } = await supabase
      .from('meta_travel_catalogs')
      .upsert(
        {
          account_id: accountId,
          catalog_id: catalogId,
          name: body.name.trim(),
          vertical: body.vertical,
        },
        { onConflict: 'account_id,catalog_id' },
      )
      .select()
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    await supabase.from('meta_travel_audit_logs').insert({
      account_id: accountId,
      catalog_ref: data.id,
      actor_user_id: userId,
      action: 'upsert_catalog',
      details: { catalog_id: catalogId, vertical: body.vertical },
    })

    return NextResponse.json({ catalog: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      id?: string
      sync_enabled?: boolean
      require_publication_approval?: boolean
      freshness_limit_hours?: number
    } | null

    if (!body?.id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 })
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof body.sync_enabled === 'boolean') patch.sync_enabled = body.sync_enabled
    if (typeof body.require_publication_approval === 'boolean') {
      patch.require_publication_approval = body.require_publication_approval
    }
    if (typeof body.freshness_limit_hours === 'number') {
      patch.freshness_limit_hours = Math.max(1, Math.min(720, body.freshness_limit_hours))
    }

    const { data, error } = await supabase
      .from('meta_travel_catalogs')
      .update(patch)
      .eq('id', body.id)
      .eq('account_id', accountId)
      .select()
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    await supabase.from('meta_travel_audit_logs').insert({
      account_id: accountId,
      catalog_ref: body.id,
      actor_user_id: userId,
      action: 'update_catalog_settings',
      details: patch,
    })

    return NextResponse.json({ catalog: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
