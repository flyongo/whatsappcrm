import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { computeOrderTotals } from '@/lib/commerce/service'
import type { CommerceOrderItem } from '@/types'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const url = new URL(request.url)
    const orderStatus = url.searchParams.get('order_status')
    const paymentStatus = url.searchParams.get('payment_status')

    let q = supabase
      .from('commerce_orders')
      .select('*, contact:contacts(id, name, phone)')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(200)

    if (orderStatus && orderStatus !== 'all') q = q.eq('order_status', orderStatus)
    if (paymentStatus && paymentStatus !== 'all') q = q.eq('payment_status', paymentStatus)

    const { data, error } = await q
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ orders: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const items = (Array.isArray(body.items) ? body.items : []) as CommerceOrderItem[]
    if (items.length === 0) {
      return NextResponse.json({ error: 'At least one order item is required' }, { status: 400 })
    }

    const { data: settingsRow } = await supabase
      .from('commerce_settings')
      .select('*')
      .eq('account_id', accountId)
      .maybeSingle()

    const paymentMethod = (body.payment_method as 'cod' | 'wa_pay' | 'razorpay' | 'payu' | 'upi') || 'upi'
    const totals = computeOrderTotals({ items, settings: settingsRow, paymentMethod })
    const orderNumber = `ORD-${Date.now().toString(36).toUpperCase()}`

    const { data, error } = await supabase
      .from('commerce_orders')
      .insert({
        account_id: accountId,
        contact_id: body.contact_id ? String(body.contact_id) : null,
        order_number: orderNumber,
        items,
        ...totals,
        currency: 'INR',
        payment_method: paymentMethod,
        payment_status: paymentMethod === 'cod' ? 'cod_unverified' : 'pending',
        order_status: paymentMethod === 'cod' ? 'confirmed' : 'awaiting_payment',
        fulfillment_status: 'unfulfilled',
        shipping_name: typeof body.shipping_name === 'string' ? body.shipping_name.trim() || null : null,
        shipping_phone: typeof body.shipping_phone === 'string' ? body.shipping_phone.trim() || null : null,
        shipping_pincode: typeof body.shipping_pincode === 'string' ? body.shipping_pincode.trim() || null : null,
        shipping_city: typeof body.shipping_city === 'string' ? body.shipping_city.trim() || null : null,
        shipping_address: typeof body.shipping_address === 'string' ? body.shipping_address.trim() || null : null,
        checkout_step: 'completed',
      })
      .select('*, contact:contacts(id, name, phone)')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ order: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body?.id) return NextResponse.json({ error: 'id required' }, { status: 400 })

    const patch: Record<string, unknown> = {}
    if (body.action === 'confirm_cod') {
      patch.order_status = 'confirmed'
      patch.payment_status = 'cod_confirmed'
    } else if (body.action === 'cancel_cod') {
      patch.order_status = 'cancelled'
      patch.payment_status = 'failed'
    } else {
      if (body.order_status) patch.order_status = body.order_status
      if (body.payment_status) patch.payment_status = body.payment_status
      if (body.fulfillment_status) patch.fulfillment_status = body.fulfillment_status
      if (typeof body.tracking_number === 'string') patch.tracking_number = body.tracking_number.trim() || null
      if (typeof body.notes === 'string') patch.notes = body.notes.trim() || null
    }

    const { data, error } = await supabase
      .from('commerce_orders')
      .update(patch)
      .eq('id', String(body.id))
      .eq('account_id', accountId)
      .select('*, contact:contacts(id, name, phone)')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ order: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
