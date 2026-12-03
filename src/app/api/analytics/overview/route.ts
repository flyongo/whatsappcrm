import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const daysParam = Number(new URL(request.url).searchParams.get('days') ?? '14')
    const days = Number.isFinite(daysParam) && daysParam > 0 && daysParam <= 90 ? daysParam : 14

    const since = new Date()
    since.setDate(since.getDate() - (days - 1))
    since.setHours(0, 0, 0, 0)
    const sinceIso = since.toISOString()

    // Seed day buckets in IST (+05:30)
    const dayKeys: string[] = []
    const buckets: Record<
      string,
      {
        date: string
        customerMessages: number
        botMessages: number
        agentMessages: number
        closedConversations: number
        assignedConversations: number
      }
    > = {}

    for (let i = 0; i < days; i++) {
      const d = new Date(since)
      d.setDate(since.getDate() + i)
      const key = d.toISOString().slice(0, 10)
      dayKeys.push(key)
      buckets[key] = {
        date: key,
        customerMessages: 0,
        botMessages: 0,
        agentMessages: 0,
        closedConversations: 0,
        assignedConversations: 0,
      }
    }

    const [
      { data: msgs },
      { data: convs },
      { data: broadcasts },
      { data: contacts },
      { data: creditLogs },
      { data: orders },
      { data: members },
      { data: tasks },
    ] = await Promise.all([
      supabase
        .from('messages')
        .select('sender_type, created_at, conversation:conversations!inner(account_id)')
        .eq('conversation.account_id', accountId)
        .gte('created_at', sinceIso)
        .limit(5000),
      supabase
        .from('conversations')
        .select('status, assigned_agent_id, assigned_to, closed_at, updated_at, response_time_seconds, last_replied_by, delayed_auto_reply_sent_at')
        .eq('account_id', accountId)
        .gte('updated_at', sinceIso)
        .limit(2000),
      supabase
        .from('broadcasts')
        .select('total_recipients, delivered_count, read_count, replied_count, clicks_count, conversions_count, conversion_revenue')
        .eq('account_id', accountId),
      supabase
        .from('contacts')
        .select('opted_out, ctwa_clid, lead_stage')
        .eq('account_id', accountId)
        .limit(5000),
      supabase
        .from('conversation_credit_logs')
        .select('category, cost_inr, created_at')
        .eq('account_id', accountId)
        .gte('created_at', sinceIso)
        .limit(5000),
      supabase
        .from('commerce_orders')
        .select('total_inr, order_status, payment_method, payment_status')
        .eq('account_id', accountId)
        .limit(2000),
      supabase
        .from('profiles')
        .select('id, user_id, full_name, email')
        .eq('account_id', accountId),
      supabase
        .from('crm_tasks')
        .select('status')
        .eq('account_id', accountId)
        .limit(1000),
    ])

    const hourlyHeatmap: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0))
    for (const m of (msgs ?? []) as Array<{ sender_type: string; created_at: string }>) {
      const dt = new Date(m.created_at)
      if (!Number.isNaN(dt.getTime())) {
        hourlyHeatmap[dt.getDay()][dt.getHours()] += 1
      }
      const key = m.created_at.slice(0, 10)
      if (!buckets[key]) continue
      if (m.sender_type === 'customer') buckets[key].customerMessages += 1
      else if (m.sender_type === 'bot') buckets[key].botMessages += 1
      else buckets[key].agentMessages += 1
    }

    for (const c of (convs ?? []) as Array<{
      status: string
      assigned_agent_id: string | null
      closed_at: string | null
      updated_at: string
    }>) {
      if (c.status === 'closed' && c.closed_at) {
        const key = c.closed_at.slice(0, 10)
        if (buckets[key]) buckets[key].closedConversations += 1
      }
      if (c.assigned_agent_id) {
        const key = c.updated_at.slice(0, 10)
        if (buckets[key]) buckets[key].assignedConversations += 1
      }
    }

    const broadcastSummary = (broadcasts ?? []).reduce(
      (acc, b) => ({
        campaigns: acc.campaigns + 1,
        recipients: acc.recipients + (b.total_recipients ?? 0),
        delivered: acc.delivered + (b.delivered_count ?? 0),
        read: acc.read + (b.read_count ?? 0),
        replied: acc.replied + (b.replied_count ?? 0),
        clicks: acc.clicks + ((b as { clicks_count?: number }).clicks_count ?? 0),
        revenueInr: acc.revenueInr + Number(b.conversion_revenue ?? 0),
      }),
      { campaigns: 0, recipients: 0, delivered: 0, read: 0, replied: 0, clicks: 0, revenueInr: 0 },
    )

    const contactSummary = {
      total: (contacts ?? []).length,
      optedOut: (contacts ?? []).filter((c) => c.opted_out).length,
      ctwaLeads: (contacts ?? []).filter((c) => Boolean(c.ctwa_clid)).length,
      hotOrConverted: (contacts ?? []).filter(
        (c) => c.lead_stage === 'hot' || c.lead_stage === 'converted',
      ).length,
    }

    const creditBreakdown = {
      MC: { count: 0, costInr: 0 },
      MLC: { count: 0, costInr: 0 },
      UC: { count: 0, costInr: 0 },
      AC: { count: 0, costInr: 0 },
      SC: { count: 0, costInr: 0 },
      SC_FREE: { count: 0, costInr: 0 },
      WA_PAY: { count: 0, costInr: 0 },
    }
    let totalPaidMessages = 0
    let totalFreeMessages = 0
    let totalSpendInr = 0
    for (const row of (creditLogs ?? []) as Array<{ category: keyof typeof creditBreakdown; cost_inr: number }>) {
      const cat = creditBreakdown[row.category] ? row.category : 'SC_FREE'
      const cost = Number(row.cost_inr ?? 0)
      creditBreakdown[cat].count += 1
      creditBreakdown[cat].costInr += cost
      totalSpendInr += cost
      if (cost > 0) totalPaidMessages += 1
      else totalFreeMessages += 1
    }

    const commerceSummary = {
      ordersCount: (orders ?? []).length,
      confirmedOrders: (orders ?? []).filter((o) => o.order_status !== 'cancelled').length,
      gmvInr: (orders ?? [])
        .filter((o) => o.order_status !== 'cancelled')
        .reduce((sum, o) => sum + Number(o.total_inr ?? 0), 0),
      codOrders: (orders ?? []).filter((o) => o.payment_method === 'cod').length,
      prepaidOrders: (orders ?? []).filter((o) => o.payment_method !== 'cod' && o.payment_method !== 'pending').length,
    }

    const memberNames = new Map<string, string>()
    for (const m of (members ?? []) as Array<{ id: string; user_id?: string | null; full_name: string | null; email: string | null }>) {
      const label = m.full_name || m.email || (m.user_id || m.id).slice(0, 8)
      if (m.user_id) memberNames.set(m.user_id, label)
      memberNames.set(m.id, label)
    }

    const agentStatsMap = new Map<
      string,
      { agentId: string; name: string; assigned: number; closed: number; respTotalSec: number; respCount: number }
    >()
    let delayedAutoReplies = 0
    for (const c of (convs ?? []) as Array<{
      status: string
      assigned_agent_id: string | null
      assigned_to?: string | null
      response_time_seconds?: number | null
      delayed_auto_reply_sent_at?: string | null
    }>) {
      if (c.delayed_auto_reply_sent_at) delayedAutoReplies++
      const agentId = c.assigned_to || c.assigned_agent_id
      if (!agentId) continue
      const entry = agentStatsMap.get(agentId) ?? {
        agentId,
        name: memberNames.get(agentId) ?? agentId.slice(0, 8),
        assigned: 0,
        closed: 0,
        respTotalSec: 0,
        respCount: 0,
      }
      entry.assigned += 1
      if (c.status === 'closed') entry.closed += 1
      if (typeof c.response_time_seconds === 'number' && c.response_time_seconds > 0) {
        entry.respTotalSec += c.response_time_seconds
        entry.respCount += 1
      }
      agentStatsMap.set(agentId, entry)
    }

    const agentPerformance = [...agentStatsMap.values()].map((a) => ({
      agentId: a.agentId,
      name: a.name,
      assigned: a.assigned,
      closed: a.closed,
      avgFirstResponseSec: a.respCount > 0 ? Math.round(a.respTotalSec / a.respCount) : null,
    }))

    const funnelSummary = {
      newLeads: (contacts ?? []).filter((c) => !c.lead_stage || c.lead_stage === 'new').length,
      qualifying: (contacts ?? []).filter((c) => c.lead_stage === 'qualifying' || c.lead_stage === 'engaged').length,
      hot: (contacts ?? []).filter((c) => c.lead_stage === 'hot').length,
      converted: (contacts ?? []).filter((c) => c.lead_stage === 'converted').length,
      openTasks: (tasks ?? []).filter((t) => t.status === 'todo' || t.status === 'in_progress').length,
      completedTasks: (tasks ?? []).filter((t) => t.status === 'completed').length,
    }

    return NextResponse.json({
      days,
      timeline: dayKeys.map((k) => buckets[k]),
      broadcastSummary,
      contactSummary,
      creditSummary: {
        totalPaidMessages,
        totalFreeMessages,
        totalSpendInr: Math.round(totalSpendInr * 100) / 100,
        breakdown: creditBreakdown,
      },
      commerceSummary,
      automationSummary: {
        delayedAutoReplies,
      },
      agentPerformance,
      funnelSummary,
      hourlyHeatmap,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
