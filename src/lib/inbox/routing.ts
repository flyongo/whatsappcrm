import type { RoutingCustomRule, WorkspaceRoutingSettings } from '@/types'

export interface RoutingCandidate {
  user_id: string
  availability_status: 'online' | 'away' | 'offline'
  open_conversations: number
}

export interface RoutingContext {
  tagNames?: string[]
  source?: string | null
  leadStage?: string | null
  channel?: string | null
  countryCode?: string | null
  messageText?: string | null
}

export function matchesCustomRoutingRule(
  rule: RoutingCustomRule,
  ctx: RoutingContext,
): boolean {
  const needle = rule.value.trim().toLowerCase()
  if (!needle) return false

  let haystacks: string[] = []
  switch (rule.field) {
    case 'tag':
      haystacks = (ctx.tagNames ?? []).map((t) => t.toLowerCase())
      break
    case 'source':
      haystacks = [String(ctx.source ?? '').toLowerCase()]
      break
    case 'lead_stage':
      haystacks = [String(ctx.leadStage ?? '').toLowerCase()]
      break
    case 'channel':
      haystacks = [String(ctx.channel ?? '').toLowerCase()]
      break
    case 'country':
      haystacks = [String(ctx.countryCode ?? '').toLowerCase()]
      break
    case 'keyword':
      haystacks = [String(ctx.messageText ?? '').toLowerCase()]
      break
  }

  return haystacks.some((h) =>
    rule.operator === 'equals' ? h === needle : h.includes(needle),
  )
}

/**
 * Pure agent selection logic matching Interakt's Chat Assignment Engine:
 *   1. Custom conditional rules (first match wins)
 *   2. Availability filtering (`online_only`)
 *   3. `equal_load` (fewest open conversations) or `round_robin` / `unassigned`
 */
export function selectNextAssignee(params: {
  routing: WorkspaceRoutingSettings
  candidates: RoutingCandidate[]
  context: RoutingContext
  lastAssignedUserId?: string | null
}): string | null {
  const { routing, candidates, context, lastAssignedUserId } = params
  if (!routing.enabled || candidates.length === 0) return null

  const pool = routing.online_only
    ? candidates.filter((c) => c.availability_status === 'online')
    : candidates.filter((c) => c.availability_status !== 'offline')

  const eligible = pool.length > 0 ? pool : routing.online_only ? [] : candidates
  if (eligible.length === 0) return null

  // 1. Custom conditional rules
  for (const rule of routing.custom_rules) {
    if (matchesCustomRoutingRule(rule, context)) {
      const target = eligible.find((c) => c.user_id === rule.assign_to_user_id)
      if (target) return target.user_id
    }
  }

  if (routing.strategy === 'unassigned') return null

  if (routing.strategy === 'equal_load') {
    const sorted = [...eligible].sort(
      (a, b) => a.open_conversations - b.open_conversations || a.user_id.localeCompare(b.user_id),
    )
    return sorted[0]?.user_id ?? null
  }

  // Round robin
  const ordered = [...eligible].sort((a, b) => a.user_id.localeCompare(b.user_id))
  if (!lastAssignedUserId) return ordered[0]?.user_id ?? null
  const idx = ordered.findIndex((c) => c.user_id === lastAssignedUserId)
  if (idx < 0 || idx === ordered.length - 1) return ordered[0]?.user_id ?? null
  return ordered[idx + 1]?.user_id ?? null
}

/**
 * Resolves and assigns an incoming / newly reopened conversation using workspace routing rules.
 */
export async function assignConversationWithRules(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any
  accountId: string
  conversationId: string
  routing: WorkspaceRoutingSettings
  context: RoutingContext
}): Promise<string | null> {
  const { admin, accountId, conversationId, routing, context } = params
  if (!routing.enabled) return null

  const [{ data: members }, { data: presenceRows }, { data: openConvs }] = await Promise.all([
    admin
      .from('profiles')
      .select('id, account_role')
      .eq('account_id', accountId)
      .in('account_role', ['owner', 'admin', 'agent']),
    admin
      .from('member_presence')
      .select('user_id, status')
      .eq('account_id', accountId),
    admin
      .from('conversations')
      .select('assigned_to, updated_at')
      .eq('account_id', accountId)
      .eq('status', 'open')
      .not('assigned_to', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(200),
  ])

  const presenceMap = new Map<string, 'online' | 'away' | 'offline'>()
  for (const row of (presenceRows ?? []) as Array<{ user_id: string; status: string }>) {
    presenceMap.set(
      row.user_id,
      row.status === 'away' ? 'away' : row.status === 'offline' ? 'offline' : 'online',
    )
  }

  const openCounts = new Map<string, number>()
  let lastAssignedUserId: string | null = null
  for (const row of (openConvs ?? []) as Array<{ assigned_to: string }>) {
    if (!lastAssignedUserId) lastAssignedUserId = row.assigned_to
    openCounts.set(row.assigned_to, (openCounts.get(row.assigned_to) ?? 0) + 1)
  }

  const candidates: RoutingCandidate[] = ((members ?? []) as Array<{ id: string }>).map((m) => ({
    user_id: m.id,
    availability_status: presenceMap.get(m.id) ?? 'online',
    open_conversations: openCounts.get(m.id) ?? 0,
  }))

  const chosen = selectNextAssignee({
    routing,
    candidates,
    context,
    lastAssignedUserId,
  })
  if (!chosen) return null

  await admin
    .from('conversations')
    .update({ assigned_to: chosen })
    .eq('id', conversationId)
    .eq('account_id', accountId)

  return chosen
}
