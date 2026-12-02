import { describe, expect, it } from 'vitest'
import { computeOrderTotals, detectIndianCityFromPincode, parseCatalogCsv } from './helpers'

describe('commerce service pure helpers', () => {
  it('detects Indian city from 6-digit pincode', () => {
    expect(detectIndianCityFromPincode('110001')).toBe('New Delhi')
    expect(detectIndianCityFromPincode('560034')).toBe('Bengaluru')
    expect(detectIndianCityFromPincode('123')).toBeNull()
  })

  it('computes free shipping and prepaid discount accurately', () => {
    const totalsCod = computeOrderTotals({
      items: [{ retailer_id: 'SKU1', name: 'Goa Package', quantity: 1, unit_price_inr: 500 }],
      settings: { default_shipping_fee_inr: 99, free_shipping_threshold_inr: 999, prepaid_discount_percent: 10 },
      paymentMethod: 'cod',
    })
    expect(totalsCod).toEqual({
      subtotal_inr: 500,
      shipping_inr: 99,
      discount_inr: 0,
      total_inr: 599,
    })

    const totalsPrepaid = computeOrderTotals({
      items: [{ retailer_id: 'SKU1', name: 'Goa Package', quantity: 2, unit_price_inr: 600 }],
      settings: { default_shipping_fee_inr: 99, free_shipping_threshold_inr: 999, prepaid_discount_percent: 10 },
      paymentMethod: 'wa_pay',
    })
    expect(totalsPrepaid).toEqual({
      subtotal_inr: 1200,
      shipping_inr: 0,
      discount_inr: 120,
      total_inr: 1080,
    })
  })

  it('parses catalog CSV rows cleanly', () => {
    const rows = parseCatalogCsv(
      'sku,name,category,price_inr,sale_price_inr,stock_qty\nSKU-01,"Kashmir 5N Package",Tours,24999,21999,15\n',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].retailer_id).toBe('SKU-01')
    expect(rows[0].name).toBe('Kashmir 5N Package')
    expect(rows[0].sale_price_inr).toBe(21999)
    expect(rows[0].stock_qty).toBe(15)
  })
})
