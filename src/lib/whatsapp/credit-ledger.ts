import type { SupabaseClient } from '@supabase/supabase-js'

export type CreditCategory = 'MC' | 'MLC' | 'UC' | 'AC' | 'SC' | 'SC_FREE' | 'WA_PAY'

/**
 * Meta India official WhatsApp Business API rate card (approx INR per delivered message/conversation).
 * Service messages within the first 1,000/month are billed at ₹0 (`SC_FREE`).
 */
export const INDIA_META_RATES_INR: Record<CreditCategory, number> = {
  MC: 0.7846,
  MLC: 0.7846,
  UC: 0.115,
  AC: 0.115,
  SC: 0.29,
  SC_FREE: 0,
  WA_PAY: 0,
}

export const FREE_MONTHLY_SERVICE_QUOTA = 1000

export function mapTemplateCategoryToCreditCategory(
  category: string | undefined | null,
  useMmLite?: boolean,
): CreditCategory {
  const upper = (category ?? '').toUpperCase()
  if (upper === 'MARKETING') return useMmLite ? 'MLC' : 'MC'
  if (upper === 'UTILITY') return 'UC'
  if (upper === 'AUTHENTICATION') return 'AC'
  return 'SC_FREE'
}

export async function recordConversationCredit(
  supabase: SupabaseClient,
  params: {
    accountId: string
    contactId?: string | null
    broadcastId?: string | null
    category: CreditCategory
    direction?: 'BIC' | 'UIC'
    countryCode?: string
    wamid?: string | null
  },
): Promise<void> {
  try {
    let resolvedCategory = params.category
    if (resolvedCategory === 'SC_FREE') {
      const monthStart = new Date()
      monthStart.setDate(1)
      monthStart.setHours(0, 0, 0, 0)
      const { count } = await supabase
        .from('conversation_credit_logs')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', params.accountId)
        .eq('category', 'SC_FREE')
        .gte('created_at', monthStart.toISOString())

      if ((count ?? 0) >= FREE_MONTHLY_SERVICE_QUOTA) {
        resolvedCategory = 'SC'
      }
    }

    const costInr = INDIA_META_RATES_INR[resolvedCategory] ?? 0
    await supabase.from('conversation_credit_logs').insert({
      account_id: params.accountId,
      contact_id: params.contactId ?? null,
      broadcast_id: params.broadcastId ?? null,
      category: resolvedCategory,
      direction: params.direction ?? 'BIC',
      country_code: params.countryCode ?? 'IN',
      cost_inr: costInr,
      wamid: params.wamid ?? null,
    })
  } catch (err) {
    console.warn('[credit-ledger] insert skipped:', err instanceof Error ? err.message : err)
  }
}
