import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  normalizeRolePermissions,
  normalizeRoutingSettings,
} from '@/lib/settings/workspace-settings'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const [acctRes, teamsRes, membersRes, presenceRes] = await Promise.all([
      supabase
        .from('accounts')
        .select('role_permissions, routing_settings')
        .eq('id', accountId)
        .single(),
      supabase
        .from('workspace_teams')
        .select('*, members:workspace_team_members(user_id, role)')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('profiles')
        .select('id, user_id, full_name, email, account_role')
        .eq('account_id', accountId),
      supabase
        .from('member_presence')
        .select('user_id, status, last_seen_at')
        .eq('account_id', accountId),
    ])

    return NextResponse.json({
      role_permissions: normalizeRolePermissions(acctRes.data?.role_permissions),
      routing_settings: normalizeRoutingSettings(acctRes.data?.routing_settings),
      teams: teamsRes.data ?? [],
      members: membersRes.data ?? [],
      presence: presenceRes.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    if (body.role_permissions !== undefined) {
      patch.role_permissions = normalizeRolePermissions(body.role_permissions)
    }
    if (body.routing_settings !== undefined) {
      patch.routing_settings = normalizeRoutingSettings(body.routing_settings)
    }

    const { data, error } = await supabase
      .from('accounts')
      .update(patch)
      .eq('id', accountId)
      .select('role_permissions, routing_settings')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({
      role_permissions: normalizeRolePermissions(data?.role_permissions),
      routing_settings: normalizeRoutingSettings(data?.routing_settings),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    if (!name) return NextResponse.json({ error: 'Team name required' }, { status: 400 })

    const { data: team, error } = await supabase
      .from('workspace_teams')
      .insert({
        account_id: accountId,
        name,
        description: typeof body?.description === 'string' ? body.description.trim() || null : null,
        lead_user_id: body?.lead_user_id ? String(body.lead_user_id) : null,
      })
      .select('*')
      .single()

    if (error || !team) return NextResponse.json({ error: error?.message ?? 'Failed to create team' }, { status: 500 })

    const memberIds = Array.isArray(body?.member_ids) ? body.member_ids.map(String).filter(Boolean) : []
    if (memberIds.length > 0) {
      await supabase.from('workspace_team_members').upsert(
        memberIds.map((uid) => ({
          team_id: team.id,
          user_id: uid,
          role: uid === body?.lead_user_id ? 'lead' : 'member',
        })),
        { onConflict: 'team_id,user_id' },
      )
    }

    return NextResponse.json({ team }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
    const { error } = await supabase.from('workspace_teams').delete().eq('id', id).eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
