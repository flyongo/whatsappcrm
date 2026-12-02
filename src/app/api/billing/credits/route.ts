import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { FREE_MONTHLY_SERVICE_QUOTA } from '@/lib/whatsapp/credit-ledger'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { searchParams } = new URL(request.url)
    const daysParam = Number(searchParams.get('days') ?? '30')
    const days = Number.isFinite(daysParam) && daysParam > 0 && daysParam <= 365 ? daysParam : 30
    const country = searchParams.get('country')

    const since = new Date()
    since.setDate(since.getDate() - days)

    let query = supabase
      .from('conversation_credit_logs')
      .select('category, direction, country_code, cost_inr, created_at')
      .eq('account_id', accountId)
      .gte('created_at', since.toISOString())
      .order('created_at', { ascending: false })
      .limit(5000)

    if (country && country !== 'ALL') {
      query = query.eq('country_code', country)
    }

    const monthStart = new Date()
    monthStart.setDate(1)
    monthStart.setHours(0, 0, 0, 0)

    const [{ data: logs, error }, { count: freeMonthCount }] = await Promise.all([
      query,
      supabase
        .from('conversation_credit_logs')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId)
        .eq('category', 'SC_FREE')
        .gte('created_at', monthStart.toISOString()),
    ])

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const summary = {
      BIC: { count: 0, costInr: 0 },
      UIC: { count: 0, costInr: 0 },
      MC: { count: 0, costInr: 0 },
      MLC: { count: 0, costInr: 0 },
      UC: { count: 0, costInr: 0 },
      AC: { count: 0, costInr: 0 },
      SC: { count: 0, costInr: 0 },
      SC_FREE: { count: 0, costInr: 0 },
      WA_PAY: { count: 0, costInr: 0 },
      TOTAL: { count: 0, costInr: 0 },
    }

    for (const row of logs ?? []) {
      const cost = Number(row.cost_inr ?? 0)
      const cat = row.category as keyof typeof summary
      const dir = row.direction as 'BIC' | 'UIC'
      if (summary[cat]) {
        summary[cat].count += 1
        summary[cat].costInr += cost
      }
      if (dir === 'BIC' || dir === 'UIC') {
        summary[dir].count += 1
        summary[dir].costInr += cost
      }
      summary.TOTAL.count += 1
      summary.TOTAL.costInr += cost
    }

    return NextResponse.json({
      days,
      freeServiceUsed: freeMonthCount ?? 0,
      freeServiceQuota: FREE_MONTHLY_SERVICE_QUOTA,
      summary,
      recent: (logs ?? []).slice(0, 50),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
