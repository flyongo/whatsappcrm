import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('commerce_settings')
      .select('*')
      .eq('account_id', accountId)
      .maybeSingle()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    return NextResponse.json({
      settings: data ?? {
        account_id: accountId,
        meta_catalog_id: '',
        catalog_source: 'manual',
        auto_checkout_enabled: true,
        collect_shipping_address: true,
        collect_email: false,
        default_shipping_fee_inr: 0,
        free_shipping_threshold_inr: 999,
        cod_enabled: true,
        prepaid_discount_percent: 0,
        online_payment_provider: 'wa_pay',
        welcome_catalog_message:
          'Browse our latest catalog below and add items directly to your WhatsApp cart!',
        order_confirmation_template: '',
        cod_confirmation_template: '',
        abandoned_cart_minutes: 30,
      },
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

    const patch = {
      account_id: accountId,
      meta_catalog_id: typeof body.meta_catalog_id === 'string' ? body.meta_catalog_id.trim() || null : null,
      catalog_source: body.catalog_source || 'manual',
      auto_checkout_enabled: body.auto_checkout_enabled !== false,
      collect_shipping_address: body.collect_shipping_address !== false,
      collect_email: Boolean(body.collect_email),
      default_shipping_fee_inr: Math.max(0, Number(body.default_shipping_fee_inr) || 0),
      free_shipping_threshold_inr: Math.max(0, Number(body.free_shipping_threshold_inr) || 0),
      cod_enabled: body.cod_enabled !== false,
      prepaid_discount_percent: Math.min(90, Math.max(0, Number(body.prepaid_discount_percent) || 0)),
      online_payment_provider: body.online_payment_provider || 'wa_pay',
      welcome_catalog_message:
        typeof body.welcome_catalog_message === 'string' ? body.welcome_catalog_message.trim() : null,
      order_confirmation_template:
        typeof body.order_confirmation_template === 'string' ? body.order_confirmation_template.trim() || null : null,
      cod_confirmation_template:
        typeof body.cod_confirmation_template === 'string' ? body.cod_confirmation_template.trim() || null : null,
      abandoned_cart_minutes: Math.max(5, Number(body.abandoned_cart_minutes) || 30),
    }

    const { data, error } = await supabase
      .from('commerce_settings')
      .upsert(patch, { onConflict: 'account_id' })
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ settings: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
