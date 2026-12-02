import type {
  CommerceOrder,
  CommerceOrderItem,
} from '@/types'
import { sendTextMessage } from '@/lib/whatsapp/meta-api'
import { trackCustomEvent } from '@/lib/events/engine'
import {
  computeOrderTotals,
  detectIndianCityFromPincode,
  parseCatalogCsv,
} from './helpers'

export { computeOrderTotals, detectIndianCityFromPincode, parseCatalogCsv }

/**
 * Handles an incoming Meta WhatsApp cart (`type: 'order'`) payload and starts
 * the Auto-Checkout Bot if enabled on the account.
 */
export async function handleCommerceCartWebhook(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any
  accountId: string
  contactId: string
  conversationId: string
  recipientPhone: string
  config: {
    phoneNumberId: string
    accessToken: string
  }
  orderPayload: {
    catalog_id?: string
    text?: string
    product_items?: Array<{
      product_retailer_id: string
      quantity?: number
      item_price?: number
      currency?: string
    }>
  }
}): Promise<CommerceOrder | null> {
  const { admin, accountId, contactId, conversationId, recipientPhone, config, orderPayload } =
    params

  const { data: settingsRow } = await admin
    .from('commerce_settings')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle()

  const rawItems = orderPayload.product_items ?? []
  if (rawItems.length === 0) return null

  const retailerIds = rawItems.map((i) => i.product_retailer_id)
  const { data: catalogRows } = await admin
    .from('commerce_products')
    .select('retailer_id, name, price_inr, sale_price_inr, currency')
    .eq('account_id', accountId)
    .in('retailer_id', retailerIds)

  const catalogMap = new Map<string, { name: string; unitPrice: number; currency: string }>()
  for (const p of (catalogRows ?? []) as Array<{
    retailer_id: string
    name: string
    price_inr: number
    sale_price_inr: number | null
    currency: string
  }>) {
    catalogMap.set(p.retailer_id, {
      name: p.name,
      unitPrice: Number(p.sale_price_inr ?? p.price_inr ?? 0),
      currency: p.currency || 'INR',
    })
  }

  const items: CommerceOrderItem[] = rawItems.map((i) => {
    const known = catalogMap.get(i.product_retailer_id)
    return {
      retailer_id: i.product_retailer_id,
      name: known?.name || i.product_retailer_id,
      quantity: Math.max(1, Number(i.quantity ?? 1)),
      unit_price_inr: Number(i.item_price ?? known?.unitPrice ?? 0),
      currency: i.currency || known?.currency || 'INR',
    }
  })

  const totals = computeOrderTotals({ items, settings: settingsRow, paymentMethod: 'pending' })
  const orderNumber = `ORD-${Date.now().toString(36).toUpperCase()}`
  const autoCheckout = settingsRow?.auto_checkout_enabled !== false
  const nextStep: CommerceOrder['checkout_step'] = autoCheckout
    ? settingsRow?.collect_shipping_address === false
      ? 'awaiting_payment_mode'
      : 'awaiting_name'
    : 'idle'

  const { data: order, error } = await admin
    .from('commerce_orders')
    .insert({
      account_id: accountId,
      contact_id: contactId,
      conversation_id: conversationId,
      order_number: orderNumber,
      items,
      ...totals,
      currency: 'INR',
      payment_method: 'pending',
      payment_status: 'pending',
      order_status: autoCheckout ? 'awaiting_address' : 'cart_submitted',
      fulfillment_status: 'unfulfilled',
      shipping_phone: recipientPhone,
      checkout_step: nextStep,
    })
    .select('*')
    .single()

  if (error || !order) return null

  await trackCustomEvent({
    admin,
    accountId,
    contactId,
    eventKey: 'cart_submitted',
    payload: { order_id: order.id, order_number: orderNumber, total_inr: totals.total_inr },
    source: 'whatsapp_commerce',
  }).catch(() => {})

  if (autoCheckout) {
    const summaryLines = items
      .map((i) => `• ${i.name} × ${i.quantity} = ₹${(i.unit_price_inr * i.quantity).toFixed(0)}`)
      .join('\n')
    const msg =
      nextStep === 'awaiting_name'
        ? `Thanks for your WhatsApp cart (*${orderNumber}*)!\n\n${summaryLines}\nSubtotal: ₹${totals.subtotal_inr.toFixed(0)}${totals.shipping_inr > 0 ? ` + Shipping ₹${totals.shipping_inr.toFixed(0)}` : ' (Free Shipping)'}\n*Total: ₹${totals.total_inr.toFixed(0)}*\n\nTo complete checkout, please reply with the *recipient full name*.`
        : `Order *${orderNumber}* (₹${totals.total_inr.toFixed(0)}) received! Reply *PREPAID* for online payment link or *COD* for Cash on Delivery.`

    await sendTextMessage({
      phoneNumberId: config.phoneNumberId,
      accessToken: config.accessToken,
      to: recipientPhone,
      text: msg,
    }).catch(() => {})
  }

  return order as CommerceOrder
}

/**
 * Advances an active Auto-Checkout Bot conversation when the customer replies.
 * Returns true if the message was consumed by Auto-Checkout, false otherwise.
 */
export async function advanceCommerceCheckoutStep(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any
  accountId: string
  contactId: string
  recipientPhone: string
  messageText: string
  config: {
    phoneNumberId: string
    accessToken: string
  }
}): Promise<boolean> {
  const { admin, accountId, contactId, recipientPhone, messageText, config } = params
  const text = messageText.trim()
  if (!text) return false

  const { data: openOrder } = await admin
    .from('commerce_orders')
    .select('*')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .in('checkout_step', [
      'awaiting_name',
      'awaiting_pincode',
      'awaiting_address',
      'awaiting_payment_mode',
    ])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!openOrder) return false

  const { data: settingsRow } = await admin
    .from('commerce_settings')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle()

  const order = openOrder as CommerceOrder
  let reply = ''

  if (order.checkout_step === 'awaiting_name') {
    await admin
      .from('commerce_orders')
      .update({ shipping_name: text.slice(0, 120), checkout_step: 'awaiting_pincode' })
      .eq('id', order.id)
    reply = `Got it, *${text.slice(0, 120)}*. Please enter your *6-digit delivery Pincode*:`
  } else if (order.checkout_step === 'awaiting_pincode') {
    const cleanPin = text.replace(/\D/g, '').slice(0, 6)
    const detectedCity = detectIndianCityFromPincode(cleanPin)
    await admin
      .from('commerce_orders')
      .update({
        shipping_pincode: cleanPin || text.slice(0, 16),
        shipping_city: detectedCity,
        checkout_step: 'awaiting_address',
      })
      .eq('id', order.id)
    reply = detectedCity
      ? `Detected city: *${detectedCity}* (${cleanPin}). Now reply with your *House/Flat No., Street & Landmark*:`
      : `Pincode *${cleanPin || text}* saved. Now reply with your *Full Delivery Address (House/Flat, Street, City)*:`
  } else if (order.checkout_step === 'awaiting_address') {
    await admin
      .from('commerce_orders')
      .update({
        shipping_address: text.slice(0, 400),
        checkout_step: 'awaiting_payment_mode',
        order_status: 'awaiting_payment',
      })
      .eq('id', order.id)

    const codAllowed = settingsRow?.cod_enabled !== false
    const discountPct = Number(settingsRow?.prepaid_discount_percent ?? 0)
    reply = codAllowed
      ? `Address saved! Choose your payment method:\nReply *PREPAID* (${discountPct > 0 ? `${discountPct}% extra discount + instant dispatch` : 'UPI / Card / NetBanking'}) or *COD* (Cash on Delivery).`
      : `Address saved! Reply *PREPAID* to receive your instant UPI / Card payment link.`
  } else if (order.checkout_step === 'awaiting_payment_mode') {
    const normalized = text.toUpperCase()
    const isCod = normalized.includes('COD') || normalized.includes('CASH')
    const chosenMethod: CommerceOrder['payment_method'] = isCod
      ? 'cod'
      : (settingsRow?.online_payment_provider as CommerceOrder['payment_method']) || 'wa_pay'

    const totals = computeOrderTotals({
      items: order.items ?? [],
      settings: settingsRow,
      paymentMethod: chosenMethod,
    })

    await admin
      .from('commerce_orders')
      .update({
        ...totals,
        payment_method: chosenMethod,
        payment_status: isCod ? 'cod_unverified' : 'pending',
        order_status: isCod ? 'confirmed' : 'awaiting_payment',
        checkout_step: 'completed',
      })
      .eq('id', order.id)

    await trackCustomEvent({
      admin,
      accountId,
      contactId,
      eventKey: 'order_placed',
      payload: {
        order_id: order.id,
        order_number: order.order_number,
        payment_method: chosenMethod,
        total_inr: totals.total_inr,
      },
      source: 'auto_checkout',
    }).catch(() => {})

    reply = isCod
      ? `Order *${order.order_number}* is placed with Cash on Delivery (₹${totals.total_inr.toFixed(0)}). Our team will dispatch shortly!`
      : `Order *${order.order_number}* total: *₹${totals.total_inr.toFixed(0)}*${totals.discount_inr > 0 ? ` (saved ₹${totals.discount_inr.toFixed(0)} prepaid discount!)` : ''}. Complete payment via ${chosenMethod.toUpperCase()} — our team/payment bot has queued your payment link.`
  }

  if (reply) {
    await sendTextMessage({
      phoneNumberId: config.phoneNumberId,
      accessToken: config.accessToken,
      to: recipientPhone,
      text: reply,
    }).catch(() => {})
  }
  return true
}
