import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  META_API_BASE,
  getWhatsAppCommerceSettings,
  linkWabaProductCatalog,
  listWabaProductCatalogs,
  unlinkWabaProductCatalog,
  updateWhatsAppCommerceSettings,
} from '@/lib/whatsapp/meta-api'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const [{ data: cfg }, { data: localCommerce }] = await Promise.all([
      supabase
        .from('whatsapp_config')
        .select('phone_number_id, waba_id, access_token')
        .eq('account_id', accountId)
        .maybeSingle(),
      supabase
        .from('commerce_settings')
        .select('meta_catalog_id')
        .eq('account_id', accountId)
        .maybeSingle(),
    ])

    if (!cfg?.phone_number_id || !cfg?.access_token) {
      return NextResponse.json({ configured: false, settings: null, catalogs: [] })
    }

    const accessToken = decrypt(cfg.access_token)
    const [settings, catalogs] = await Promise.all([
      getWhatsAppCommerceSettings({ phoneNumberId: cfg.phone_number_id, accessToken }).catch(() => ({})),
      cfg.waba_id
        ? listWabaProductCatalogs({ wabaId: cfg.waba_id, accessToken }).catch(() => [])
        : Promise.resolve([]),
    ])

    return NextResponse.json({
      configured: true,
      hasWabaId: Boolean(cfg.waba_id),
      settings,
      catalogs,
      savedCatalogId: localCommerce?.meta_catalog_id ?? null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      action?: 'toggle_settings' | 'link_catalog' | 'unlink_catalog' | 'create_catalog' | 'add_catalog_item' | 'list_catalog_items' | 'delete_catalog_item'
      product_id?: string
      name?: string
      item?: {
        name?: string
        price?: string
        sale_price?: string
        description?: string
        url?: string
        retailer_id?: string
        image_url?: string
        image_urls?: string[]
        origin_country?: string
        hidden?: boolean
      }
      is_cart_enabled?: boolean
      is_catalog_visible?: boolean
      catalog_id?: string
    } | null

    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const { data: cfg } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, waba_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!cfg?.phone_number_id || !cfg?.access_token) {
      return NextResponse.json({ error: 'WhatsApp Cloud API not configured' }, { status: 400 })
    }
    const accessToken = decrypt(cfg.access_token)

    if (body.action === 'list_catalog_items') {
      const catalogId = (body.catalog_id ?? '').trim()
      if (!catalogId) return NextResponse.json({ error: 'catalog_id is required' }, { status: 400 })
      const res = await fetch(
        `${META_API_BASE}/${encodeURIComponent(catalogId)}/products?fields=id,retailer_id,name,description,price,sale_price,currency,availability,visibility,image_url,url&limit=100`,
        { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' },
      )
      const json = (await res.json().catch(() => ({}))) as { data?: unknown[]; error?: { message?: string } }
      if (!res.ok) {
        return NextResponse.json({ error: json.error?.message || 'Failed to fetch catalog products' }, { status: 400 })
      }
      return NextResponse.json({ ok: true, items: json.data ?? [] })
    }

    if (body.action === 'delete_catalog_item') {
      const productId = (body.product_id ?? '').trim()
      if (!productId) return NextResponse.json({ error: 'product_id is required' }, { status: 400 })
      const res = await fetch(`${META_API_BASE}/${encodeURIComponent(productId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
      if (!res.ok) {
        return NextResponse.json({ error: json.error?.message || 'Failed to delete product' }, { status: 400 })
      }
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'add_catalog_item') {
      const catalogId = (body.catalog_id ?? '').trim()
      const item = body.item
      if (!catalogId || !item?.name?.trim()) {
        return NextResponse.json({ error: 'catalog_id and item name are required' }, { status: 400 })
      }
      const payload: Record<string, unknown> = {
        retailer_id: (item.retailer_id || `SKU-${Date.now()}`).trim(),
        name: item.name.trim(),
        availability: 'in stock',
        condition: 'new',
        visibility: item.hidden ? 'hidden' : 'published',
        origin_country: (item.origin_country || 'IN').trim().toUpperCase(),
      }
      if (item.price && Number(item.price) > 0) {
        payload.price = Math.round(Number(item.price) * 100)
        payload.currency = 'INR'
      }
      if (item.sale_price && Number(item.sale_price) > 0) {
        payload.sale_price = Math.round(Number(item.sale_price) * 100)
      }
      if (item.description?.trim()) payload.description = item.description.trim()
      if (item.url?.trim()) payload.url = item.url.trim()
      const imgs = (item.image_urls?.length ? item.image_urls : item.image_url ? [item.image_url] : [])
        .map((u) => u.trim())
        .filter(Boolean)
        .slice(0, 10)
      if (!imgs[0]) {
        return NextResponse.json({ error: 'At least 1 product image URL is required' }, { status: 400 })
      }
      payload.image_url = imgs[0]
      if (imgs.length > 1) payload.additional_image_urls = imgs.slice(1)

      const res = await fetch(
        `${META_API_BASE}/${encodeURIComponent(catalogId)}/products`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      )
      const json = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } }
      if (!res.ok || !json.id) {
        return NextResponse.json(
          { error: json.error?.message || 'Meta failed to add product to catalog' },
          { status: 400 },
        )
      }
      const catalogs = cfg.waba_id
        ? await listWabaProductCatalogs({ wabaId: cfg.waba_id, accessToken }).catch(() => [])
        : []
      return NextResponse.json({ ok: true, productId: json.id, catalogs })
    }

    if (body.action === 'create_catalog') {
      const name = (body as { name?: string }).name?.trim() || 'WhatsApp Product Catalog'
      if (!cfg.waba_id) {
        return NextResponse.json({ error: 'WABA ID is missing in WhatsApp configuration.' }, { status: 400 })
      }
      const wabaRes = await fetch(
        `${META_API_BASE}/${encodeURIComponent(cfg.waba_id)}?fields=owner_business_info`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      )
      const wabaJson = (await wabaRes.json().catch(() => ({}))) as {
        owner_business_info?: { id?: string }
        error?: { message?: string }
      }
      const businessId = wabaJson.owner_business_info?.id
      if (!businessId) {
        return NextResponse.json(
          { error: wabaJson.error?.message || 'Could not resolve Business Portfolio ID from WABA.' },
          { status: 400 },
        )
      }
      const createRes = await fetch(
        `${META_API_BASE}/${encodeURIComponent(businessId)}/owned_product_catalogs`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name, vertical: 'commerce' }),
        },
      )
      const createJson = (await createRes.json().catch(() => ({}))) as {
        id?: string
        error?: { message?: string }
      }
      if (!createRes.ok || !createJson.id) {
        return NextResponse.json(
          { error: createJson.error?.message || 'Meta failed to create product catalog.' },
          { status: 400 },
        )
      }
      // Enforce strict 1-to-1: unlink any other catalog linked to this WABA first.
      const existing = await listWabaProductCatalogs({ wabaId: cfg.waba_id, accessToken }).catch(() => [])
      for (const old of existing) {
        if (old.id !== createJson.id) {
          await unlinkWabaProductCatalog({ wabaId: cfg.waba_id, accessToken, catalogId: old.id }).catch(() => undefined)
        }
      }
      await linkWabaProductCatalog({ wabaId: cfg.waba_id, accessToken, catalogId: createJson.id }).catch(() => undefined)
      await supabase
        .from('commerce_settings')
        .upsert({ account_id: accountId, meta_catalog_id: createJson.id }, { onConflict: 'account_id' })
      const catalogs = await listWabaProductCatalogs({ wabaId: cfg.waba_id, accessToken }).catch(() => [])
      return NextResponse.json({ ok: true, catalogId: createJson.id, catalogs })
    }

    if (body.action === 'link_catalog') {
      const catalogId = (body.catalog_id ?? '').trim()
      if (!catalogId) return NextResponse.json({ error: 'catalog_id is required' }, { status: 400 })
      if (!cfg.waba_id) {
        return NextResponse.json(
          { error: 'WABA ID is missing in WhatsApp configuration. Save your WABA ID first.' },
          { status: 400 },
        )
      }
      try {
        // Enforce strict 1-to-1: unlink any other catalog linked to this WABA first.
        const existing = await listWabaProductCatalogs({ wabaId: cfg.waba_id, accessToken }).catch(() => [])
        for (const old of existing) {
          if (old.id !== catalogId) {
            await unlinkWabaProductCatalog({ wabaId: cfg.waba_id, accessToken, catalogId: old.id }).catch(() => undefined)
          }
        }
        await linkWabaProductCatalog({ wabaId: cfg.waba_id, accessToken, catalogId })
      } catch (metaErr) {
        const rawMsg =
          metaErr instanceof Error
            ? metaErr.message
            : 'Meta rejected linking this Catalog ID.'
        const friendly =
          /unknown error/i.test(rawMsg)
            ? 'Meta rejected linking this Catalog ("An unknown error occurred"). In Meta Business Settings → Data Sources → Catalogs, assign your System User (with Full Control) to this Catalog and verify it belongs to the same Business Portfolio as your WABA.'
            : rawMsg
        return NextResponse.json({ error: friendly }, { status: 400 })
      }
      await supabase
        .from('commerce_settings')
        .upsert(
          { account_id: accountId, meta_catalog_id: catalogId },
          { onConflict: 'account_id' },
        )
      const catalogs = await listWabaProductCatalogs({ wabaId: cfg.waba_id, accessToken }).catch(() => [])
      return NextResponse.json({ ok: true, catalogs })
    }

    if (body.action === 'unlink_catalog') {
      const catalogId = (body.catalog_id ?? '').trim()
      if (!catalogId || !cfg.waba_id) {
        return NextResponse.json({ error: 'catalog_id and WABA ID are required' }, { status: 400 })
      }
      try {
        await unlinkWabaProductCatalog({ wabaId: cfg.waba_id, accessToken, catalogId })
      } catch (metaErr) {
        return NextResponse.json(
          { error: metaErr instanceof Error ? metaErr.message : 'Meta failed to unlink catalog' },
          { status: 400 },
        )
      }
      const catalogs = await listWabaProductCatalogs({ wabaId: cfg.waba_id, accessToken }).catch(() => [])
      return NextResponse.json({ ok: true, catalogs })
    }

    try {
      await updateWhatsAppCommerceSettings({
        phoneNumberId: cfg.phone_number_id,
        accessToken,
        isCartEnabled: body.is_cart_enabled !== false,
        isCatalogVisible: body.is_catalog_visible !== false,
      })
    } catch (metaErr) {
      return NextResponse.json(
        { error: metaErr instanceof Error ? metaErr.message : 'Meta failed to update commerce settings' },
        { status: 400 },
      )
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
