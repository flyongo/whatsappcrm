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

    const [{ data: msgs }, { data: convs }, { data: broadcasts }, { data: contacts }] =
      await Promise.all([
        supabase
          .from('messages')
          .select('sender_type, created_at, conversation:conversations!inner(account_id)')
          .eq('conversation.account_id', accountId)
          .gte('created_at', sinceIso)
          .limit(5000),
        supabase
          .from('conversations')
          .select('status, assigned_agent_id, closed_at, updated_at')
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
      ])

    for (const m of (msgs ?? []) as Array<{ sender_type: string; created_at: string }>) {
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

    return NextResponse.json({
      days,
      timeline: dayKeys.map((k) => buckets[k]),
      broadcastSummary,
      contactSummary,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
