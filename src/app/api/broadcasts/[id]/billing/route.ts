import { NextRequest, NextResponse } from 'next/server';
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { decrypt } from '@/lib/whatsapp/encryption';

const META_INR_RATES: Record<'Marketing' | 'Utility' | 'Authentication', number> = {
  Marketing: 0.8631,
  Utility: 0.115,
  Authentication: 0.115,
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { supabase, accountId } = await getCurrentAccount();

    const { data: broadcast, error: bErr } = await supabase
      .from('broadcasts')
      .select(
        'id, template_name, delivered_count, read_count, replied_count, failed_count, created_at',
      )
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (bErr || !broadcast) {
      return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    }

    const { data: tpl } = await supabase
      .from('message_templates')
      .select('category')
      .eq('account_id', accountId)
      .eq('name', broadcast.template_name)
      .maybeSingle();

    const rawCat = tpl?.category;
    const category: 'Marketing' | 'Utility' | 'Authentication' =
      rawCat === 'Utility' || rawCat === 'Authentication' ? rawCat : 'Marketing';

    const unitRateInr = META_INR_RATES[category];
    const estimatedChargeInr = (broadcast.delivered_count ?? 0) * unitRateInr;
    const estimatedChargeInclGstInr = estimatedChargeInr * 1.18;
    const notBilledInr = (broadcast.failed_count ?? 0) * unitRateInr * 1.18;

    let source: 'meta_api' | 'rate_card' = 'rate_card';
    let metaApiCost: number | null = null;
    let metaApiCurrency: string | null = null;
    let metaApiConversations: number | null = null;

    const { data: config } = await supabase
      .from('whatsapp_config')
      .select('waba_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle();

    if (config?.waba_id && config?.access_token) {
      try {
        const token = decrypt(config.access_token);
        const startSec = Math.floor(
          (new Date(broadcast.created_at).getTime() - 3600_000) / 1000,
        );
        const endSec = Math.floor(Date.now() / 1000);
        const url = new URL(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(config.waba_id)}/conversation_analytics`,
        );
        url.searchParams.set('start', String(startSec));
        url.searchParams.set('end', String(endSec));
        url.searchParams.set('granularity', 'DAILY');
        url.searchParams.set('metric_types', 'COST,CONVERSATION');

        const res = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });

        if (res.ok) {
          const json = (await res.json()) as {
            data?: Array<{
              data_points?: Array<{ cost?: number; conversation?: number }>;
            }>;
          };
          const points = json.data?.[0]?.data_points ?? [];
          if (points.length > 0) {
            metaApiCost = points.reduce((acc, p) => acc + (Number(p.cost) || 0), 0);
            metaApiConversations = points.reduce(
              (acc, p) => acc + (Number(p.conversation) || 0),
              0,
            );
            metaApiCurrency = 'USD';
            source = 'meta_api';
          }
        }
      } catch {
        // Fall back to rate_card when Meta Graph API is unreachable
      }
    }

    return NextResponse.json({
      source,
      category,
      unitRateInr,
      gstRate: 0.18,
      estimatedChargeInr,
      estimatedChargeInclGstInr,
      notBilledInr,
      metaApiCost,
      metaApiCurrency,
      metaApiConversations,
      deliveredCount: broadcast.delivered_count ?? 0,
      readCount: broadcast.read_count ?? 0,
      repliedCount: broadcast.replied_count ?? 0,
      failedCount: broadcast.failed_count ?? 0,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
