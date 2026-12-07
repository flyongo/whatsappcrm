'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Download,
  Package,
  Plus,
  Search,
  Send,
  Settings2,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  Upload,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { downloadCsv } from '@/lib/export/csv'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { CommerceOrder, CommerceProduct, CommerceSettings } from '@/types'

type CommerceTab = 'catalog' | 'orders' | 'checkout' | 'settings'

export default function CommercePage() {
  const [tab, setTab] = useState<CommerceTab>('catalog')
  const [loading, setLoading] = useState(true)
  const [products, setProducts] = useState<CommerceProduct[]>([])
  const [orders, setOrders] = useState<CommerceOrder[]>([])
  const [settings, setSettings] = useState<CommerceSettings | null>(null)
  const [contacts, setContacts] = useState<Array<{ id: string; name: string | null; phone: string }>>([])

  // Product form & CSV
  const [showAddProduct, setShowAddProduct] = useState(false)
  const [showCsvModal, setShowCsvModal] = useState(false)
  const [csvInput, setCsvInput] = useState(
    'sku,name,category,collection_name,price_inr,sale_price_inr,stock_qty,image_url\nSKU-GOA-3N,"Goa 3N Beach Escape",Packages,Featured,18999,15499,25,\nSKU-DXB-4N,"Dubai 4N City + Desert",International,Top Picks,44999,39999,12,',
  )
  const [newProduct, setNewProduct] = useState({
    retailer_id: '',
    name: '',
    description: '',
    category: 'Packages',
    collection_name: 'Featured',
    price_inr: '4999',
    sale_price_inr: '',
    stock_qty: '50',
    image_url: '',
  })

  // Quick WhatsApp Catalog Sender
  const [selectedSkus, setSelectedSkus] = useState<string[]>([])
  const [targetContactId, setTargetContactId] = useState('')
  const [sendingCatalog, setSendingCatalog] = useState(false)

  // Order & catalog filters
  const [catalogSearch, setCatalogSearch] = useState('')
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all')
  const [orderStatusFilter, setOrderStatusFilter] = useState('all')
  const [orderSearch, setOrderSearch] = useState('')
  const [testPincode, setTestPincode] = useState('110001')

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [prodRes, ordRes, setRes, ctRes] = await Promise.all([
        fetch('/api/commerce/products'),
        fetch('/api/commerce/orders'),
        fetch('/api/commerce/settings'),
        fetch('/api/contacts?limit=100').catch(() => null),
      ])
      const [prodJson, ordJson, setJson, ctJson] = await Promise.all([
        prodRes.json().catch(() => ({})),
        ordRes.json().catch(() => ({})),
        setRes.json().catch(() => ({})),
        ctRes ? ctRes.json().catch(() => ({})) : Promise.resolve({}),
      ])
      setProducts(prodJson.products ?? [])
      setOrders(ordJson.orders ?? [])
      if (setJson.settings) setSettings(setJson.settings)
      const ctList = Array.isArray(ctJson.contacts) ? ctJson.contacts : Array.isArray(ctJson) ? ctJson : []
      setContacts(ctList)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function handleCreateProduct() {
    if (!newProduct.name.trim()) {
      toast.error('Product name is required')
      return
    }
    const res = await fetch('/api/commerce/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newProduct,
        price_inr: Number(newProduct.price_inr) || 0,
        sale_price_inr: newProduct.sale_price_inr ? Number(newProduct.sale_price_inr) : null,
        stock_qty: Number(newProduct.stock_qty) || 0,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'Could not save product')
      return
    }
    toast.success('Product saved to catalog')
    setShowAddProduct(false)
    setNewProduct({
      retailer_id: '',
      name: '',
      description: '',
      category: 'Packages',
      collection_name: 'Featured',
      price_inr: '4999',
      sale_price_inr: '',
      stock_qty: '50',
      image_url: '',
    })
    void loadAll()
  }

  async function handleImportCsv() {
    const res = await fetch('/api/commerce/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'import_csv', csv: csvInput }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'CSV import failed')
      return
    }
    toast.success(`Imported ${data.imported ?? 0} catalog items`)
    setShowCsvModal(false)
    void loadAll()
  }

  async function handleDeleteProduct(id: string) {
    const res = await fetch(`/api/commerce/products?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Product deleted')
      setProducts((p) => p.filter((x) => x.id !== id))
    }
  }

  async function handleSendCatalog() {
    if (!targetContactId || selectedSkus.length === 0) {
      toast.error('Select a contact and at least one product SKU')
      return
    }
    setSendingCatalog(true)
    try {
      const res = await fetch('/api/commerce/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_whatsapp',
          contact_id: targetContactId,
          retailer_ids: selectedSkus,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to send WhatsApp product message')
        return
      }
      toast.success(`Sent WhatsApp ${selectedSkus.length > 1 ? 'Multi-Product Catalog' : 'Product Card'}!`)
    } finally {
      setSendingCatalog(false)
    }
  }

  async function handleOrderAction(
    id: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    const res = await fetch('/api/commerce/orders', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...payload }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'Failed to update order')
      return
    }
    toast.success(successMsg)
    if (data.order) {
      setOrders((prev) => prev.map((o) => (o.id === id ? data.order : o)))
    }
  }

  async function handleSaveSettings() {
    if (!settings) return
    const res = await fetch('/api/commerce/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'Failed to save Commerce settings')
      return
    }
    setSettings(data.settings)
    toast.success('Commerce & Auto-Checkout settings saved')
  }

  function exportOrdersCsv() {
    const header = ['Order Number', 'Customer', 'Phone', 'Total INR', 'Payment Method', 'Payment Status', 'Order Status', 'Fulfillment', 'Pincode', 'City', 'Created At']
    const source = filteredOrders.length > 0 ? filteredOrders : orders
    const rows = source.map((o) => [
      o.order_number,
      o.shipping_name || o.contact?.name || '',
      o.shipping_phone || o.contact?.phone || '',
      String(o.total_inr),
      o.payment_method,
      o.payment_status,
      o.order_status,
      o.fulfillment_status,
      o.shipping_pincode || '',
      o.shipping_city || '',
      o.created_at,
    ])
    downloadCsv(`whatsapp-orders-${new Date().toISOString().slice(0, 10)}.csv`, header, rows, {
      emptyMessage: 'No orders to export',
    })
  }

  const totalGmv = orders
    .filter((o) => o.order_status !== 'cancelled')
    .reduce((sum, o) => sum + Number(o.total_inr || 0), 0)
  const codCount = orders.filter((o) => o.payment_method === 'cod').length
  const visibleProducts = products.filter((p) => {
    if (stockFilter === 'in_stock' && !p.in_stock) return false
    if (stockFilter === 'out_of_stock' && p.in_stock) return false
    if (catalogSearch.trim()) {
      const q = catalogSearch.trim().toLowerCase()
      return (
        p.name.toLowerCase().includes(q) ||
        p.retailer_id.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q) ||
        (p.collection_name ?? '').toLowerCase().includes(q)
      )
    }
    return true
  })
  const filteredOrders = orders.filter((o) => {
    if (orderStatusFilter !== 'all' && o.order_status !== orderStatusFilter) return false
    if (orderSearch.trim()) {
      const q = orderSearch.trim().toLowerCase()
      return (
        o.order_number.toLowerCase().includes(q) ||
        (o.shipping_name ?? o.contact?.name ?? '').toLowerCase().includes(q) ||
        (o.shipping_phone ?? o.contact?.phone ?? '').toLowerCase().includes(q)
      )
    }
    return true
  })

  const pinCityHint = (() => {
    const clean = testPincode.replace(/\D/g, '')
    if (clean.length !== 6) return 'Enter 6-digit Indian pincode'
    const map: Record<string, string> = {
      '11': 'New Delhi',
      '12': 'Gurugram / Faridabad',
      '40': 'Mumbai',
      '41': 'Pune',
      '50': 'Hyderabad',
      '56': 'Bengaluru',
      '60': 'Chennai',
      '70': 'Kolkata',
    }
    return map[clean.slice(0, 2)] || 'Verified 6-digit Pincode'
  })()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-foreground">WhatsApp Commerce & Auto-Checkout</h2>
          <p className="text-sm text-muted-foreground">
            Manage product catalogs, send Single & Multi-Product messages, automate CoD/UPI checkout, and fulfill orders.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowCsvModal(true)}>
            <Upload className="mr-1.5 size-4" />
            Import CSV
          </Button>
          <Button size="sm" onClick={() => setShowAddProduct(true)}>
            <Plus className="mr-1.5 size-4" />
            Add Product
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Catalog Products</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{products.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Total Orders</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{orders.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Commerce GMV</p>
            <p className="mt-1 text-2xl font-bold text-emerald-400">₹{totalGmv.toLocaleString('en-IN')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">CoD Orders</p>
            <p className="mt-1 text-2xl font-bold text-amber-400">{codCount}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {(
          [
            { id: 'catalog', label: 'Catalog & Product Sender', icon: ShoppingBag },
            { id: 'orders', label: 'Order Panel & CoD Tracking', icon: Truck },
            { id: 'checkout', label: 'Auto-Checkout Bot', icon: ShoppingCart },
            { id: 'settings', label: 'Commerce Settings', icon: Settings2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <Button
              key={item.id}
              variant={active ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setTab(item.id)}
              className="gap-1.5"
            >
              <Icon className="size-4" />
              {item.label}
            </Button>
          )
        })}
      </div>

      {loading ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Loading WhatsApp Commerce workspace…
          </CardContent>
        </Card>
      ) : null}

      {/* CATALOG TAB */}
      {!loading && tab === 'catalog' && (
        <div className="space-y-4">
          {/* Quick Interactive Product / Multi-Product Catalog Sender */}
          <Card className="border-primary/20 bg-primary/5">
            <CardContent className="flex flex-wrap items-end gap-3 pt-4">
              <div className="min-w-48 flex-1">
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Send Selected ({selectedSkus.length}) as WhatsApp {selectedSkus.length > 1 ? 'Multi-Product Catalog' : 'Single Product'}
                </label>
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={targetContactId}
                  onChange={(e) => setTargetContactId(e.target.value)}
                >
                  <option value="">Select CRM Contact…</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || c.phone} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>
              <Button size="sm" onClick={handleSendCatalog} disabled={sendingCatalog || selectedSkus.length === 0}>
                <Send className="mr-1.5 size-4" />
                {sendingCatalog ? 'Sending…' : 'Send via WhatsApp'}
              </Button>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search SKU, product, category..."
                className="h-9 pl-8 text-base sm:h-8 sm:text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'in_stock', 'out_of_stock'] as const).map((st) => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={stockFilter === st ? 'default' : 'outline'}
                  className="h-7 text-xs"
                  onClick={() => setStockFilter(st)}
                >
                  {st === 'all' ? 'All Stock' : st === 'in_stock' ? 'In Stock' : 'Out of Stock'}
                </Button>
              ))}
            </div>
          </div>

          {visibleProducts.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <Package className="mx-auto mb-2 size-8 text-muted-foreground" />
                <p className="font-medium text-foreground">No matching products</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Add products manually or bulk import via CSV / Shopify / Meta Catalog.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {visibleProducts.map((p) => {
                const checked = selectedSkus.includes(p.retailer_id)
                return (
                  <Card key={p.id} className={checked ? 'border-primary ring-1 ring-primary' : ''}>
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-sm font-semibold">{p.name}</CardTitle>
                          <CardDescription className="font-mono text-xs">{p.retailer_id}</CardDescription>
                        </div>
                        <Badge variant={p.in_stock ? 'secondary' : 'destructive'}>
                          {p.in_stock ? `${p.stock_qty} in stock` : 'Out of stock'}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {p.description ? (
                        <p className="line-clamp-2 text-xs text-muted-foreground">{p.description}</p>
                      ) : null}
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-bold text-foreground">
                          ₹{Number(p.sale_price_inr ?? p.price_inr).toLocaleString('en-IN')}
                        </span>
                        {p.sale_price_inr && p.sale_price_inr < p.price_inr ? (
                          <span className="text-xs text-muted-foreground line-through">
                            ₹{Number(p.price_inr).toLocaleString('en-IN')}
                          </span>
                        ) : null}
                        <Badge variant="outline" className="ml-auto text-[10px]">
                          {p.collection_name || p.category || 'General'}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedSkus((prev) =>
                                e.target.checked
                                  ? [...prev, p.retailer_id]
                                  : prev.filter((x) => x !== p.retailer_id),
                              )
                            }
                          />
                          Select to send
                        </label>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDeleteProduct(p.id)}
                          title="Delete product"
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ORDERS TAB */}
      {!loading && tab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {['all', 'cart_submitted', 'awaiting_address', 'awaiting_payment', 'confirmed', 'shipped', 'delivered', 'cancelled'].map(
                (st) => (
                  <Button
                    key={st}
                    size="sm"
                    variant={orderStatusFilter === st ? 'default' : 'outline'}
                    onClick={() => setOrderStatusFilter(st)}
                    className="h-7 text-xs capitalize"
                  >
                    {st.replace(/_/g, ' ')}
                  </Button>
                ),
              )}
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground sm:top-2" />
                <Input
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search order #, name, phone..."
                  className="h-9 w-full pl-8 text-base sm:h-7 sm:w-52 sm:text-xs"
                />
              </div>
              <Button variant="outline" size="sm" onClick={exportOrdersCsv}>
                <Download className="mr-1.5 size-4" />
                Export Orders CSV
              </Button>
            </div>
          </div>

          <Card>
            <CardContent className="overflow-x-auto pt-4">
              {filteredOrders.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No WhatsApp orders match this filter yet.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Order ID</th>
                      <th className="py-2 pr-3">Customer</th>
                      <th className="py-2 pr-3">Items</th>
                      <th className="py-2 pr-3">Total (INR)</th>
                      <th className="py-2 pr-3">Payment</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Shipping / City</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-foreground">
                          {o.order_number}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-foreground">
                            {o.shipping_name || o.contact?.name || 'Guest'}
                          </div>
                          <div className="text-muted-foreground">
                            {o.shipping_phone || o.contact?.phone || ''}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          {(o.items ?? []).map((it, idx) => (
                            <div key={idx}>
                              {it.name} × {it.quantity}
                            </div>
                          ))}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-foreground">
                          ₹{Number(o.total_inr).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant="outline" className="uppercase">
                            {o.payment_method}
                          </Badge>
                          <div className="mt-0.5 text-[10px] text-muted-foreground">
                            {o.payment_status.replace(/_/g, ' ')}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <select
                            className="h-7 rounded border border-input bg-background px-1.5 text-xs"
                            value={o.order_status}
                            onChange={(e) =>
                              handleOrderAction(o.id, { order_status: e.target.value }, 'Order status updated')
                            }
                          >
                            <option value="cart_submitted">Cart Submitted</option>
                            <option value="awaiting_address">Awaiting Address</option>
                            <option value="awaiting_payment">Awaiting Payment</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="processing">Processing</option>
                            <option value="shipped">Shipped</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </td>
                        <td className="py-2.5 pr-3 max-w-44 truncate text-muted-foreground">
                          {o.shipping_city || o.shipping_pincode || '—'}
                        </td>
                        <td className="py-2.5">
                          <div className="flex items-center gap-1">
                            {o.payment_method === 'cod' && o.payment_status === 'cod_unverified' && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px] text-emerald-400"
                                  onClick={() =>
                                    handleOrderAction(o.id, { action: 'confirm_cod' }, 'CoD order confirmed!')
                                  }
                                >
                                  <CheckCircle2 className="mr-1 size-3" />
                                  Confirm CoD
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px] text-destructive"
                                  onClick={() =>
                                    handleOrderAction(o.id, { action: 'cancel_cod' }, 'CoD order cancelled')
                                  }
                                >
                                  <XCircle className="mr-1 size-3" />
                                  Cancel
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* AUTO-CHECKOUT BOT TAB */}
      {!loading && tab === 'checkout' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">WhatsApp Auto-Checkout State Machine</CardTitle>
              <CardDescription>
                Runs automatically whenever a customer submits a WhatsApp Cart (`order` webhook).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {[
                { step: '1. Cart Received', desc: 'Parses product_items, fetches catalog INR pricing, adds shipping fee / prepaid discount.' },
                { step: '2. Recipient Name', desc: 'Collects delivery name inside WhatsApp chat without leaving the app.' },
                { step: '3. 6-Digit Pincode + City Auto-Detect', desc: 'Detects Indian metro/tier-2 city from pincode automatically.' },
                { step: '4. Street / Flat Address', desc: 'Stores full shipping address directly on the Order record.' },
                { step: '5. CoD vs Online Prepaid', desc: 'Applies Prepaid Discount % for UPI/WA Pay/Razorpay/PayU OR flags Cash on Delivery for confirmation.' },
              ].map((s) => (
                <div key={s.step} className="rounded-md border border-border bg-muted/40 p-3">
                  <p className="font-semibold text-foreground">{s.step}</p>
                  <p className="mt-0.5 text-muted-foreground">{s.desc}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Indian Pincode City Auto-Detector Preview</CardTitle>
              <CardDescription>Test how customer pincodes resolve city names during checkout.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  value={testPincode}
                  onChange={(e) => setTestPincode(e.target.value)}
                  placeholder="e.g. 560034"
                  maxLength={6}
                />
                <Badge variant="secondary" className="shrink-0 px-3">
                  {pinCityHint}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Status:{' '}
                <span className="font-semibold text-foreground">
                  {settings?.auto_checkout_enabled ? 'Auto-Checkout Active' : 'Paused (Cart logged only)'}
                </span>
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* SETTINGS TAB */}
      {!loading && tab === 'settings' && settings && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">WhatsApp Commerce & Catalog Configuration</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Meta Commerce Catalog ID</label>
              <Input
                value={settings.meta_catalog_id ?? ''}
                onChange={(e) => setSettings({ ...settings, meta_catalog_id: e.target.value })}
                placeholder="e.g. 109482736451234"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Catalog Sync Source</label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={settings.catalog_source}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    catalog_source: e.target.value as CommerceSettings['catalog_source'],
                  })
                }
              >
                <option value="manual">Manual CRM Catalog</option>
                <option value="meta_catalog">Meta Commerce Manager</option>
                <option value="shopify">Shopify Storefront</option>
                <option value="woocommerce">WooCommerce</option>
                <option value="google_sheets">Google Sheets</option>
                <option value="csv">CSV Upload</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Default Shipping Fee (INR)</label>
              <Input
                type="number"
                value={settings.default_shipping_fee_inr}
                onChange={(e) =>
                  setSettings({ ...settings, default_shipping_fee_inr: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Free Shipping Above (INR)</label>
              <Input
                type="number"
                value={settings.free_shipping_threshold_inr}
                onChange={(e) =>
                  setSettings({ ...settings, free_shipping_threshold_inr: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Prepaid Extra Discount (%)</label>
              <Input
                type="number"
                max={90}
                min={0}
                value={settings.prepaid_discount_percent}
                onChange={(e) =>
                  setSettings({ ...settings, prepaid_discount_percent: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Online Payment Gateway</label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={settings.online_payment_provider}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    online_payment_provider: e.target.value as CommerceSettings['online_payment_provider'],
                  })
                }
              >
                <option value="wa_pay">WhatsApp Pay (India UPI)</option>
                <option value="razorpay">Razorpay</option>
                <option value="payu">PayU India</option>
                <option value="cashfree">Cashfree</option>
                <option value="stripe">Stripe</option>
                <option value="upi">Bank UPI Link</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:gap-6 md:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={settings.auto_checkout_enabled}
                  onChange={(e) => setSettings({ ...settings, auto_checkout_enabled: e.target.checked })}
                />
                Enable Auto-Checkout Bot
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={settings.cod_enabled}
                  onChange={(e) => setSettings({ ...settings, cod_enabled: e.target.checked })}
                />
                Enable Cash on Delivery (CoD)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={settings.collect_shipping_address}
                  onChange={(e) =>
                    setSettings({ ...settings, collect_shipping_address: e.target.checked })
                  }
                />
                Collect Shipping Name & Pincode
              </label>
            </div>
            <div className="md:col-span-2">
              <Button onClick={handleSaveSettings}>Save Commerce Settings</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ADD PRODUCT MODAL */}
      <Dialog open={showAddProduct} onOpenChange={setShowAddProduct}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Catalog Product</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                placeholder="Product Name *"
                value={newProduct.name}
                onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
              />
              <Input
                placeholder="SKU / Retailer ID"
                value={newProduct.retailer_id}
                onChange={(e) => setNewProduct({ ...newProduct, retailer_id: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Price (INR) *"
                value={newProduct.price_inr}
                onChange={(e) => setNewProduct({ ...newProduct, price_inr: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Sale Price (INR)"
                value={newProduct.sale_price_inr}
                onChange={(e) => setNewProduct({ ...newProduct, sale_price_inr: e.target.value })}
              />
              <Input
                placeholder="Collection (e.g. Featured)"
                value={newProduct.collection_name}
                onChange={(e) => setNewProduct({ ...newProduct, collection_name: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Stock Qty"
                value={newProduct.stock_qty}
                onChange={(e) => setNewProduct({ ...newProduct, stock_qty: e.target.value })}
              />
            </div>
            <Input
              placeholder="Description"
              value={newProduct.description}
              onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setShowAddProduct(false)}>
                Cancel
              </Button>
              <Button onClick={handleCreateProduct}>Save Product</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* CSV IMPORT MODAL */}
      <Dialog open={showCsvModal} onOpenChange={setShowCsvModal}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Bulk Import Catalog via CSV</DialogTitle>
            <DialogDescription>Headers: sku, name, category, collection_name, price_inr, sale_price_inr, stock_qty</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <textarea
              rows={7}
              className="w-full rounded-md border border-input bg-muted p-3 font-mono text-xs"
              value={csvInput}
              onChange={(e) => setCsvInput(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowCsvModal(false)}>
                Cancel
              </Button>
              <Button onClick={handleImportCsv}>Import Products</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
