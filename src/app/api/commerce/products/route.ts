import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { parseCatalogCsv } from '@/lib/commerce/service'
import { sendProductListMessage, sendProductMessage } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'
import { resolveContactSendTarget } from '@/lib/whatsapp/wa-identity'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('commerce_products')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ products: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    // Bulk CSV import
    if (body.action === 'import_csv' && typeof body.csv === 'string') {
      const parsed = parseCatalogCsv(body.csv)
      if (parsed.length === 0) {
        return NextResponse.json({ error: 'No valid product rows found in CSV' }, { status: 400 })
      }
      const rows = parsed.map((p) => ({
        account_id: accountId,
        ...p,
        currency: 'INR',
        in_stock: p.stock_qty > 0,
        source: 'csv',
        is_active: true,
      }))
      const { data, error } = await supabase
        .from('commerce_products')
        .upsert(rows, { onConflict: 'account_id,retailer_id' })
        .select('*')
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ imported: data?.length ?? rows.length, products: data ?? [] }, { status: 201 })
    }

    // Send Single Product or Multi-Product Catalog directly to a contact
    if (body.action === 'send_whatsapp') {
      const contactId = String(body.contact_id || '')
      const retailerIds = Array.isArray(body.retailer_ids) ? body.retailer_ids.map(String).filter(Boolean) : []
      if (!contactId || retailerIds.length === 0) {
        return NextResponse.json({ error: 'contact_id and retailer_ids required' }, { status: 400 })
      }

      const [{ data: cfg }, { data: cSettings }, { data: contact }] = await Promise.all([
        supabase.from('whatsapp_config').select('phone_number_id, access_token').eq('account_id', accountId).maybeSingle(),
        supabase.from('commerce_settings').select('meta_catalog_id').eq('account_id', accountId).maybeSingle(),
        supabase.from('contacts').select('id, phone, wa_user_id').eq('account_id', accountId).eq('id', contactId).maybeSingle(),
      ])

      const catalogId = String(body.catalog_id || cSettings?.meta_catalog_id || '').trim()
      if (!cfg?.phone_number_id || !cfg?.access_token) {
        return NextResponse.json({ error: 'WhatsApp Cloud API is not configured' }, { status: 400 })
      }
      if (!catalogId) {
        return NextResponse.json({ error: 'Configure Meta Catalog ID in Commerce Settings first' }, { status: 400 })
      }
      const resolved = resolveContactSendTarget(contact)
      if (!resolved?.target) {
        return NextResponse.json({ error: 'Contact has no reachable phone or BSUID' }, { status: 400 })
      }

      const token = decrypt(cfg.access_token)
      const result =
        retailerIds.length === 1
          ? await sendProductMessage({
              phoneNumberId: cfg.phone_number_id,
              accessToken: token,
              to: resolved.target,
              catalogId,
              productRetailerId: retailerIds[0],
              bodyText: typeof body.body_text === 'string' ? body.body_text : undefined,
            })
          : await sendProductListMessage({
              phoneNumberId: cfg.phone_number_id,
              accessToken: token,
              to: resolved.target,
              catalogId,
              headerText: typeof body.header_text === 'string' ? body.header_text : 'Featured Catalog',
              bodyText: typeof body.body_text === 'string' ? body.body_text : 'Explore items & add directly to your cart:',
              sections: [{ title: 'Products', productRetailerIds: retailerIds }],
            })

      return NextResponse.json({ ok: true, messageId: result.messageId })
    }

    // Create / upsert product
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const retailerId =
      typeof body.retailer_id === 'string' && body.retailer_id.trim()
        ? body.retailer_id.trim()
        : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)

    if (!name || !retailerId) {
      return NextResponse.json({ error: 'Product name and SKU/Retailer ID are required' }, { status: 400 })
    }

    const stockQty = Math.max(0, Number(body.stock_qty ?? 100) || 0)
    const { data, error } = await supabase
      .from('commerce_products')
      .upsert(
        {
          account_id: accountId,
          retailer_id: retailerId,
          name,
          description: typeof body.description === 'string' ? body.description.trim() || null : null,
          category: typeof body.category === 'string' ? body.category.trim() || 'General' : 'General',
          collection_name:
            typeof body.collection_name === 'string' ? body.collection_name.trim() || 'Featured' : 'Featured',
          price_inr: Math.max(0, Number(body.price_inr) || 0),
          sale_price_inr: body.sale_price_inr ? Math.max(0, Number(body.sale_price_inr)) : null,
          currency: 'INR',
          image_url: typeof body.image_url === 'string' ? body.image_url.trim() || null : null,
          product_url: typeof body.product_url === 'string' ? body.product_url.trim() || null : null,
          stock_qty: stockQty,
          in_stock: stockQty > 0,
          source: 'manual',
          is_active: body.is_active !== false,
        },
        { onConflict: 'account_id,retailer_id' },
      )
      .select('*')
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ product: data }, { status: 201 })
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
    if (typeof body.is_active === 'boolean') patch.is_active = body.is_active
    if (typeof body.in_stock === 'boolean') patch.in_stock = body.in_stock
    if (typeof body.price_inr === 'number') patch.price_inr = Math.max(0, body.price_inr)
    if (typeof body.stock_qty === 'number') {
      patch.stock_qty = Math.max(0, body.stock_qty)
      patch.in_stock = patch.stock_qty !== 0
    }

    const { data, error } = await supabase
      .from('commerce_products')
      .update(patch)
      .eq('id', String(body.id))
      .eq('account_id', accountId)
      .select('*')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ product: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const url = new URL(request.url)
    const id = url.searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'id query param required' }, { status: 400 })

    const { error } = await supabase
      .from('commerce_products')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
