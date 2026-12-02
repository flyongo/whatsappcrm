import type { CommerceOrder, CommerceOrderItem, CommerceSettings } from '@/types'

const INDIAN_PIN_PREFIX_CITIES: Record<string, string> = {
  '11': 'New Delhi',
  '12': 'Gurugram / Faridabad',
  '14': 'Amritsar / Ludhiana',
  '16': 'Chandigarh',
  '20': 'Noida / Ghaziabad',
  '22': 'Lucknow',
  '30': 'Jaipur',
  '38': 'Ahmedabad',
  '39': 'Surat / Vadodara',
  '40': 'Mumbai / Navi Mumbai',
  '41': 'Pune',
  '44': 'Nagpur',
  '45': 'Indore',
  '46': 'Bhopal',
  '50': 'Hyderabad',
  '56': 'Bengaluru',
  '60': 'Chennai',
  '64': 'Coimbatore',
  '68': 'Kochi',
  '70': 'Kolkata',
  '75': 'Bhubaneswar',
  '78': 'Guwahati',
  '80': 'Patna',
}

export function detectIndianCityFromPincode(pincode: string): string | null {
  const clean = pincode.replace(/\D/g, '')
  if (clean.length !== 6) return null
  const prefix2 = clean.slice(0, 2)
  return INDIAN_PIN_PREFIX_CITIES[prefix2] ?? null
}

export function computeOrderTotals(params: {
  items: CommerceOrderItem[]
  settings?: Partial<CommerceSettings> | null
  paymentMethod?: CommerceOrder['payment_method']
}): { subtotal_inr: number; shipping_inr: number; discount_inr: number; total_inr: number } {
  const subtotal_inr = params.items.reduce(
    (sum, it) => sum + Number(it.unit_price_inr || 0) * Math.max(1, Number(it.quantity || 1)),
    0,
  )
  const freeThreshold = Number(params.settings?.free_shipping_threshold_inr ?? 999)
  const defaultShipping = Number(params.settings?.default_shipping_fee_inr ?? 0)
  const shipping_inr =
    subtotal_inr <= 0 || (freeThreshold > 0 && subtotal_inr >= freeThreshold)
      ? 0
      : defaultShipping

  const isPrepaid =
    params.paymentMethod &&
    params.paymentMethod !== 'cod' &&
    params.paymentMethod !== 'pending'
  const prepaidDiscountPct = isPrepaid ? Number(params.settings?.prepaid_discount_percent ?? 0) : 0
  const discount_inr = Math.round(((subtotal_inr * prepaidDiscountPct) / 100) * 100) / 100
  const total_inr = Math.max(0, Math.round((subtotal_inr + shipping_inr - discount_inr) * 100) / 100)
  return { subtotal_inr, shipping_inr, discount_inr, total_inr }
}

export function parseCatalogCsv(csvText: string): Array<{
  retailer_id: string
  name: string
  description: string | null
  category: string
  collection_name: string
  price_inr: number
  sale_price_inr: number | null
  image_url: string | null
  stock_qty: number
}> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const splitRow = (line: string) => {
    const out: string[] = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') {
        inQuotes = !inQuotes
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    out.push(cur.trim())
    return out
  }

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'))
  const idx = (names: string[]) => names.map((n) => headers.indexOf(n)).find((i) => i >= 0) ?? -1

  const iSku = idx(['retailer_id', 'sku', 'id'])
  const iName = idx(['name', 'title', 'product_name'])
  const iDesc = idx(['description', 'desc'])
  const iCat = idx(['category', 'product_type'])
  const iCol = idx(['collection', 'collection_name'])
  const iPrice = idx(['price_inr', 'price', 'mrp'])
  const iSale = idx(['sale_price_inr', 'sale_price'])
  const iImg = idx(['image_url', 'image', 'image_link'])
  const iStock = idx(['stock_qty', 'stock', 'inventory'])

  const rows: Array<{
    retailer_id: string
    name: string
    description: string | null
    category: string
    collection_name: string
    price_inr: number
    sale_price_inr: number | null
    image_url: string | null
    stock_qty: number
  }> = []

  for (let r = 1; r < lines.length; r++) {
    const cols = splitRow(lines[r])
    const name = iName >= 0 ? cols[iName] : ''
    if (!name) continue
    const retailer_id =
      (iSku >= 0 ? cols[iSku] : '') ||
      name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
    const price = Number(iPrice >= 0 ? cols[iPrice] : 0) || 0
    const sale = iSale >= 0 && cols[iSale] ? Number(cols[iSale]) || null : null
    rows.push({
      retailer_id,
      name,
      description: iDesc >= 0 && cols[iDesc] ? cols[iDesc] : null,
      category: (iCat >= 0 && cols[iCat]) || 'General',
      collection_name: (iCol >= 0 && cols[iCol]) || 'Featured',
      price_inr: price,
      sale_price_inr: sale,
      image_url: iImg >= 0 && cols[iImg] ? cols[iImg] : null,
      stock_qty: Math.max(0, Number(iStock >= 0 ? cols[iStock] : 100) || 100),
    })
  }
  return rows
}
