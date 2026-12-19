'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Loader2,
  Package,
  Plane,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { uploadAccountMedia } from '@/lib/storage/upload-media'
import { useAuth } from '@/hooks/use-auth'

const CHAT_MEDIA_BUCKET = 'chat-media'

interface LinkedCatalog {
  id: string
  name?: string
  product_count?: number
}

interface CatalogProduct {
  id: string
  retailer_id?: string
  name?: string
  description?: string
  price?: string
  sale_price?: string
  currency?: string
  availability?: string
  visibility?: string
  image_url?: string
  url?: string
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  AED: 'AED ',
  EUR: '€',
  GBP: '£',
}

export default function CataloguePage() {
  const { account } = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [catalog, setCatalog] = useState<LinkedCatalog | null>(null)
  const [items, setItems] = useState<CatalogProduct[]>([])
  const [itemsLoading, setItemsLoading] = useState(false)
  const [isCatalogVisible, setIsCatalogVisible] = useState(true)
  const [isCartEnabled, setIsCartEnabled] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'hidden' | 'out_of_stock'>('all')
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc' | 'name_asc'>('newest')
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid')
  const [copiedId, setCopiedId] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [newCatalogName, setNewCatalogName] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [itemForm, setItemForm] = useState({
    name: '',
    price: '',
    sale_price: '',
    currency: 'INR',
    availability: 'in stock' as 'in stock' | 'out of stock',
    brand: '',
    description: '',
    url: '',
    retailer_id: '',
    image_urls: [''],
    origin_country: 'IN',
    hidden: false,
  })

  const loadItems = useCallback(async (catalogId: string) => {
    setItemsLoading(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list_catalog_items', catalog_id: catalogId }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && Array.isArray(data.items)) {
        setItems(data.items)
      }
    } finally {
      setItemsLoading(false)
    }
  }, [])

  const loadCommerce = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (data.settings) {
        if (typeof data.settings.is_catalog_visible === 'boolean') {
          setIsCatalogVisible(data.settings.is_catalog_visible)
        }
        if (typeof data.settings.is_cart_enabled === 'boolean') {
          setIsCartEnabled(data.settings.is_cart_enabled)
        }
      }
      const primary: LinkedCatalog | null =
        Array.isArray(data.catalogs) && data.catalogs.length > 0 ? data.catalogs[0] : null
      setCatalog(primary)
      if (primary?.id) {
        await loadItems(primary.id)
      } else {
        setItems([])
      }
    } finally {
      setLoading(false)
    }
  }, [loadItems])

  useEffect(() => {
    void loadCommerce()
  }, [loadCommerce])

  async function updateToggles(nextVisible: boolean, nextCart: boolean) {
    setIsCatalogVisible(nextVisible)
    setIsCartEnabled(nextCart)
    setSaving(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_settings',
          is_catalog_visible: nextVisible,
          is_cart_enabled: nextCart,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to update storefront settings')
        return
      }
      toast.success('Storefront settings synced with Meta')
    } finally {
      setSaving(false)
    }
  }

  async function createAndLinkCatalog() {
    setSaving(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_catalog',
          name: newCatalogName.trim() || 'WhatsApp Product Catalog',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not create Meta catalog')
        return
      }
      setNewCatalogName('')
      toast.success('WhatsApp Catalog created & linked (1-to-1)!')
      await loadCommerce()
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      if (inInput) return
      if (e.key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
      } else if (e.key.toLowerCase() === 'n' && catalog) {
        e.preventDefault()
        setAddOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [catalog])

  async function handleImageFilesUpload(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (list.length === 0) {
      toast.error('Please select valid image files (JPG or PNG)')
      return
    }
    const remainingSlots = 10 - itemForm.image_urls.filter((u) => u.trim()).length
    if (remainingSlots <= 0) {
      toast.error('Maximum 10 images allowed per item')
      return
    }
    setUploadingImage(true)
    try {
      const uploadedUrls: string[] = []
      for (const file of list.slice(0, remainingSlots)) {
        const { publicUrl } = await uploadAccountMedia(CHAT_MEDIA_BUCKET, file)
        uploadedUrls.push(publicUrl)
      }
      setItemForm((p) => {
        const existing = p.image_urls.filter((u) => u.trim())
        const combined = [...existing, ...uploadedUrls].slice(0, 10)
        return { ...p, image_urls: combined.length > 0 ? combined : [''] }
      })
      toast.success(`Uploaded ${uploadedUrls.length} image${uploadedUrls.length > 1 ? 's' : ''}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed')
    } finally {
      setUploadingImage(false)
    }
  }

  function resetItemForm() {
    setItemForm({
      name: '',
      price: '',
      sale_price: '',
      currency: account?.default_currency || 'INR',
      availability: 'in stock',
      brand: account?.name || '',
      description: '',
      url: '',
      retailer_id: '',
      image_urls: [''],
      origin_country: 'IN',
      hidden: false,
    })
  }

  async function addItem(keepOpen = false) {
    if (!catalog?.id) return
    const validImages = itemForm.image_urls.map((u) => u.trim()).filter(Boolean)
    if (validImages.length === 0) {
      toast.error('At least 1 image URL or uploaded photo is required')
      return
    }
    if (!itemForm.name.trim()) {
      toast.error('Item name is required')
      return
    }
    const pNum = Number(itemForm.price)
    const spNum = Number(itemForm.sale_price)
    if (itemForm.sale_price && itemForm.price && Number.isFinite(pNum) && Number.isFinite(spNum) && spNum >= pNum) {
      toast.error('Sale price must be less than regular price')
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_catalog_item',
          catalog_id: catalog.id,
          item: itemForm,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to add item to Meta catalog')
        return
      }
      resetItemForm()
      if (!keepOpen) setAddOpen(false)
      toast.success('Item published to WhatsApp Catalogue!')
      await loadItems(catalog.id)
    } finally {
      setSaving(false)
    }
  }

  async function deleteItem(productId: string) {
    if (!catalog?.id) return
    setSaving(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_catalog_item', product_id: productId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to delete item')
        return
      }
      setItems((prev) => prev.filter((p) => p.id !== productId))
      toast.success('Item removed from Meta Catalogue')
    } finally {
      setSaving(false)
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const base = items.filter((i) => {
      if (statusFilter === 'live' && i.visibility === 'hidden') return false
      if (statusFilter === 'hidden' && i.visibility !== 'hidden') return false
      if (statusFilter === 'out_of_stock' && i.availability !== 'out of stock') return false
      if (!q) return true
      return (
        i.name?.toLowerCase().includes(q) ||
        i.retailer_id?.toLowerCase().includes(q) ||
        i.description?.toLowerCase().includes(q)
      )
    })
    const parsePrice = (raw?: string) => {
      const n = Number(String(raw ?? '').replace(/[^0-9.]/g, ''))
      return Number.isFinite(n) ? n : 0
    }
    return [...base].sort((a, b) => {
      if (sortBy === 'price_asc') return parsePrice(a.sale_price || a.price) - parsePrice(b.sale_price || b.price)
      if (sortBy === 'price_desc') return parsePrice(b.sale_price || b.price) - parsePrice(a.sale_price || a.price)
      if (sortBy === 'name_asc') return (a.name || '').localeCompare(b.name || '')
      return 0
    })
  }, [items, search, statusFilter, sortBy])

  const discountPct = useMemo(() => {
    const p = Number(itemForm.price)
    const s = Number(itemForm.sale_price)
    if (!Number.isFinite(p) || !Number.isFinite(s) || p <= 0 || s <= 0 || s >= p) return null
    return Math.round(((p - s) / p) * 100)
  }, [itemForm.price, itemForm.sale_price])

  const currencySymbol = CURRENCY_SYMBOLS[itemForm.currency] ?? `${itemForm.currency} `
  const previewImage = itemForm.image_urls.find((u) => u.trim()) || ''

  return (
    <div className="animate-in fade-in-50 slide-in-from-bottom-2 space-y-6 duration-200">
      {/* Hero Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/70 bg-card/80 p-5 shadow-xs backdrop-blur-md">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Store className="size-5 text-primary" />
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              WhatsApp Catalogue
            </h1>
            <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              1-to-1 Linked
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {catalog ? (
              <>
                <span>{catalog.name || 'WhatsApp Product Catalog'}</span>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(catalog.id)
                    setCopiedId(true)
                    toast.success('Copied Catalog ID')
                    setTimeout(() => setCopiedId(false), 1800)
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] text-foreground hover:bg-muted"
                  title="Copy Meta Catalog ID"
                >
                  ID: {catalog.id}
                  {copiedId ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3 opacity-70" />}
                </button>
                <span>·</span>
                <span>{items.length} items</span>
                <span>·</span>
                <Link href="/commerce" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                  View Orders <ArrowRight className="size-3" />
                </Link>
              </>
            ) : (
              'One WhatsApp Business API number links strictly to one Meta E-Commerce Catalog.'
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {catalog && (
            <>
              <label className="flex items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs font-medium">
                <ShoppingBag className="size-3.5 text-primary" />
                <span>Storefront</span>
                <Switch
                  checked={isCatalogVisible}
                  disabled={saving}
                  onCheckedChange={(v) => void updateToggles(v, isCartEnabled)}
                />
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs font-medium">
                <ShoppingCart className="size-3.5 text-primary" />
                <span>In-Chat Cart</span>
                <Switch
                  checked={isCartEnabled}
                  disabled={saving}
                  onCheckedChange={(v) => void updateToggles(isCatalogVisible, v)}
                />
              </label>
              <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="mr-1.5 size-4" />
                Add new item
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || itemsLoading}
            onClick={() => void loadCommerce()}
          >
            <RefreshCw className={`size-3.5 ${loading || itemsLoading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center rounded-2xl border border-border bg-card/60">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      ) : !catalog ? (
        <div className="rounded-2xl border border-border bg-card/80 p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              Create &amp; Link Your WhatsApp Catalog
            </h2>
            <p className="text-xs text-muted-foreground">
              Only one catalog can be linked to your WhatsApp Business API number. Create one below or link an existing E-Commerce Catalog in{' '}
              <Link href="/settings?tab=whatsapp" className="text-primary underline">
                Settings → WhatsApp
              </Link>
              .
            </p>
          </div>
          <div className="flex flex-wrap gap-2 max-w-lg">
            <Input
              placeholder="Catalog name (e.g. My Store Catalog)"
              value={newCatalogName}
              onChange={(e) => setNewCatalogName(e.target.value)}
            />
            <Button type="button" disabled={saving} onClick={() => void createAndLinkCatalog()}>
              {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
              Create &amp; Link Catalog
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-60 flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                className="pl-9 pr-8"
                placeholder="Search items by name, SKU, or description..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1 text-xs">
                {(
                  [
                    { id: 'all', label: `All (${items.length})` },
                    { id: 'live', label: 'Live' },
                    { id: 'hidden', label: 'Hidden' },
                    { id: 'out_of_stock', label: 'Out of Stock' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                      statusFilter === tab.id
                        ? 'bg-primary text-primary-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Sort items"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 rounded-xl border border-border bg-card px-2.5 text-xs text-foreground"
              >
                <option value="newest">Sort: Default</option>
                <option value="price_asc">Price: Low → High</option>
                <option value="price_desc">Price: High → Low</option>
                <option value="name_asc">Name: A → Z</option>
              </select>

              <div className="flex items-center rounded-xl border border-border bg-card p-1">
                <button
                  type="button"
                  aria-label="Grid view"
                  onClick={() => setViewMode('grid')}
                  className={`rounded-lg p-1.5 ${viewMode === 'grid' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  <LayoutGrid className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Table view"
                  onClick={() => setViewMode('table')}
                  className={`rounded-lg p-1.5 ${viewMode === 'table' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  <List className="size-3.5" />
                </button>
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <ShoppingBag className="size-7" />
              </div>
              <div className="space-y-1">
                <p className="text-base font-semibold text-foreground">
                  {items.length === 0 ? 'Your WhatsApp Catalogue is empty' : 'No matching items'}
                </p>
                <p className="max-w-md text-xs text-muted-foreground">
                  {items.length === 0
                    ? 'Add products or tour packages so customers can browse and order directly inside WhatsApp.'
                    : 'Try clearing your search query or switching filter tabs.'}
                </p>
              </div>
              {items.length === 0 ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
                    <Plus className="mr-1.5 size-4" />
                    Add first item
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setItemForm((p) => ({
                        ...p,
                        name: 'Thailand 4N/5D Phuket & Bangkok Package',
                        price: '34999',
                        sale_price: '29999',
                        retailer_id: 'THAI-4N5D-01',
                        description: '✅ Return Flights & 4★ Hotels\n✅ Daily Breakfast + Airport Transfers\n✅ Coral Island & City Tour',
                      }))
                      setAddOpen(true)
                    }}
                  >
                    <Plane className="mr-1.5 size-3.5 text-primary" />
                    Starter: Tour Package
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setItemForm((p) => ({
                        ...p,
                        name: 'Premium Signature Product',
                        price: '1999',
                        sale_price: '1499',
                        retailer_id: 'SKU-001',
                        description: '✅ 100% Authentic Quality\n✅ Express Pan-India Delivery',
                      }))
                      setAddOpen(true)
                    }}
                  >
                    <Package className="mr-1.5 size-3.5 text-primary" />
                    Starter: Retail SKU
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSearch('')
                    setStatusFilter('all')
                  }}
                >
                  Reset filters
                </Button>
              )}
            </div>
          ) : viewMode === 'table' ? (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card/90">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Price</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium text-foreground">{item.name || 'Untitled'}</td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">{item.retailer_id || '—'}</td>
                      <td className="px-4 py-3 font-semibold text-foreground">{item.sale_price || item.price || '—'}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="text-[10px]">
                          {item.visibility === 'hidden' ? 'Hidden' : item.availability === 'out of stock' ? 'Out of Stock' : 'Live'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={saving}
                          onClick={() => void deleteItem(item.id)}
                          aria-label="Delete item"
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filtered.map((item) => {
                const isHidden = item.visibility === 'hidden'
                return (
                  <div
                    key={item.id}
                    className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card/80 transition-all hover:border-primary/40 hover:shadow-md"
                  >
                    <div>
                      <div className="relative aspect-[4/3] w-full bg-muted/40 overflow-hidden">
                        {item.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.image_url}
                            alt={item.name || 'Catalog product'}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
                            <ShoppingBag className="size-10" />
                          </div>
                        )}
                        <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-0.5 text-[10px] font-medium backdrop-blur-xs">
                          {isHidden ? (
                            <>
                              <EyeOff className="size-3 text-amber-500" /> Hidden
                            </>
                          ) : (
                            <>
                              <Eye className="size-3 text-emerald-500" /> Live
                            </>
                          )}
                        </span>
                        {/* Availability badge */}
                        <span className={`absolute left-2 top-2 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-xs ${
                          item.availability === 'out of stock'
                            ? 'bg-red-500/90 text-white'
                            : 'bg-emerald-500/90 text-white'
                        }`}>
                          {item.availability === 'out of stock' ? 'Out of Stock' : 'In Stock'}
                        </span>
                      </div>

                      <div className="space-y-1.5 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="line-clamp-1 text-sm font-semibold text-foreground">
                            {item.name || 'Untitled Item'}
                          </h3>
                        </div>
                        {item.retailer_id && (
                          <p className="font-mono text-[11px] text-muted-foreground">
                            SKU: {item.retailer_id}
                          </p>
                        )}
                        <div className="flex items-baseline gap-2">
                          <span className="text-base font-bold text-foreground">
                            {item.sale_price || item.price || '—'}
                          </span>
                          {item.sale_price && item.price && (
                            <span className="text-xs text-muted-foreground line-through">
                              {item.price}
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-border/60 px-4 py-2.5">
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          View link <ExternalLink className="size-3" />
                        </a>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">No external URL</span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={saving}
                        onClick={() => void deleteItem(item.id)}
                        aria-label="Delete item"
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Split-Pane Add New Item Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl sm:rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Store className="size-4 text-primary" />
              Add new item to Catalogue
            </DialogTitle>
            <DialogDescription>
              Published directly to {catalog?.name || 'your WhatsApp Product Catalog'} on Meta.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-6 py-2 lg:grid-cols-5">
            {/* Left Pane: Form */}
            <div className="grid gap-3 sm:grid-cols-2 lg:col-span-3">
              <div className="space-y-2 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <Label>Product Photos * (up to 10)</Label>
                  {itemForm.image_urls.length < 10 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() =>
                        setItemForm((p) => ({ ...p, image_urls: [...p.image_urls, ''] }))
                      }
                    >
                      <Plus className="mr-1 size-3" /> Add URL ({itemForm.image_urls.length}/10)
                    </Button>
                  )}
                </div>

                {/* Drag & Drop Upload Zone */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) void handleImageFilesUpload(e.target.files)
                    e.target.value = ''
                  }}
                />
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (e.dataTransfer.files?.length) void handleImageFilesUpload(e.dataTransfer.files)
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 px-3 py-3 text-xs text-muted-foreground transition-colors hover:border-primary hover:bg-primary/10"
                >
                  {uploadingImage ? (
                    <Loader2 className="size-4 animate-spin text-primary" />
                  ) : (
                    <Upload className="size-4 text-primary" />
                  )}
                  <span>
                    {uploadingImage
                      ? 'Uploading to CRM CDN...'
                      : 'Drag & drop product images or click to upload (JPG/PNG)'}
                  </span>
                </div>

                <div className="max-h-32 space-y-1.5 overflow-y-auto pr-1">
                  {itemForm.image_urls.map((imgUrl, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <Input
                        placeholder={`Image ${idx + 1} URL (https://...)${idx === 0 ? ' *' : ''}`}
                        value={imgUrl}
                        onChange={(e) =>
                          setItemForm((p) => {
                            const next = [...p.image_urls]
                            next[idx] = e.target.value
                            return { ...p, image_urls: next }
                          })
                        }
                      />
                      {itemForm.image_urls.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() =>
                            setItemForm((p) => ({
                              ...p,
                              image_urls: p.image_urls.filter((_, i) => i !== idx),
                            }))
                          }
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <Label>Name *</Label>
                  <span className="text-[10px] text-muted-foreground">{itemForm.name.length}/200</span>
                </div>
                <Input
                  maxLength={200}
                  placeholder="e.g. Thailand 4N/5D Tour Package"
                  value={itemForm.name}
                  onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <Label>Price ({currencySymbol.trim()})</Label>
                <div className="flex gap-1.5">
                  <select
                    aria-label="Currency"
                    value={itemForm.currency}
                    onChange={(e) => setItemForm((p) => ({ ...p, currency: e.target.value }))}
                    className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="INR">INR ₹</option>
                    <option value="USD">USD $</option>
                    <option value="AED">AED</option>
                    <option value="EUR">EUR €</option>
                    <option value="GBP">GBP £</option>
                  </select>
                  <Input
                    type="number"
                    min="0"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={itemForm.price}
                    onChange={(e) => setItemForm((p) => ({ ...p, price: e.target.value }))}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label>Sale price ({currencySymbol.trim()})</Label>
                  {discountPct !== null && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {discountPct}% OFF
                    </span>
                  )}
                </div>
                <Input
                  type="number"
                  min="0"
                  inputMode="decimal"
                  placeholder="Optional"
                  value={itemForm.sale_price}
                  onChange={(e) => setItemForm((p) => ({ ...p, sale_price: e.target.value }))}
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <Label>Description</Label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setItemForm((p) => ({
                          ...p,
                          description: p.description ? `${p.description}\n✅ ` : '✅ ',
                        }))
                      }
                      className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      + ✅ Bullet
                    </button>
                    <span className="text-[10px] text-muted-foreground">
                      {itemForm.description.length}/9999
                    </span>
                  </div>
                </div>
                <Textarea
                  rows={3}
                  maxLength={9999}
                  placeholder="Highlights, inclusions, or key details"
                  value={itemForm.description}
                  onChange={(e) => setItemForm((p) => ({ ...p, description: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <Label>Website Link</Label>
                <Input
                  placeholder="https://yourwebsite.com/..."
                  value={itemForm.url}
                  onChange={(e) => setItemForm((p) => ({ ...p, url: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label>Item code / SKU</Label>
                  <button
                    type="button"
                    onClick={() => {
                      const slug = (itemForm.name || 'ITEM')
                        .toUpperCase()
                        .replace(/[^A-Z0-9]+/g, '-')
                        .replace(/^-|-$/g, '')
                        .slice(0, 14)
                      setItemForm((p) => ({
                        ...p,
                        retailer_id: `${slug || 'ITEM'}-${Math.floor(100 + Math.random() * 900)}`,
                      }))
                    }}
                    className="inline-flex items-center gap-0.5 text-[10px] font-medium text-primary hover:underline"
                  >
                    <Sparkles className="size-2.5" /> Auto
                  </button>
                </div>
                <Input
                  placeholder="Optional SKU"
                  value={itemForm.retailer_id}
                  onChange={(e) => setItemForm((p) => ({ ...p, retailer_id: e.target.value }))}
                />
              </div>

              <div className="space-y-1">
                <Label>Country of origin *</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                  value={itemForm.origin_country}
                  onChange={(e) => setItemForm((p) => ({ ...p, origin_country: e.target.value }))}
                >
                  <option value="IN">India (IN)</option>
                  <option value="AE">United Arab Emirates (AE)</option>
                  <option value="US">United States (US)</option>
                  <option value="GB">United Kingdom (GB)</option>
                  <option value="SG">Singapore (SG)</option>
                  <option value="TH">Thailand (TH)</option>
                  <option value="MY">Malaysia (MY)</option>
                  <option value="ID">Indonesia (ID)</option>
                  <option value="VN">Vietnam (VN)</option>
                </select>
              </div>

              <div className="flex items-end justify-between gap-3 pb-1">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={itemForm.availability === 'in stock'}
                    onCheckedChange={(v) =>
                      setItemForm((p) => ({ ...p, availability: v ? 'in stock' : 'out of stock' }))
                    }
                  />
                  In stock
                </label>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={itemForm.hidden}
                    onCheckedChange={(v) => setItemForm((p) => ({ ...p, hidden: v }))}
                  />
                  Hide item
                </label>
              </div>
            </div>

            {/* Right Pane: Live WhatsApp Product Card Preview */}
            <div className="flex flex-col justify-between rounded-2xl border border-border/80 bg-[#efeae2] p-4 dark:bg-[#0b141a] lg:col-span-2">
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Live WhatsApp Preview
                </p>
                <div className="overflow-hidden rounded-xl bg-white shadow-sm dark:bg-[#202c33]">
                  <div className="relative aspect-[4/3] w-full bg-muted/40">
                    {previewImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previewImage} alt="Preview" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground">
                        <ShoppingBag className="size-8 opacity-40" />
                        <span>Product image preview</span>
                      </div>
                    )}
                    {discountPct !== null && (
                      <span className="absolute left-2 top-2 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        {discountPct}% OFF
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 p-3">
                    <p className="line-clamp-2 text-sm font-semibold text-foreground">
                      {itemForm.name || 'Product or Package Name'}
                    </p>
                    <div className="flex items-baseline gap-2">
                      <span className="text-sm font-bold text-[#008069] dark:text-emerald-400">
                        {itemForm.sale_price || itemForm.price
                          ? `${currencySymbol}${itemForm.sale_price || itemForm.price}`
                          : `${currencySymbol}0.00`}
                      </span>
                      {itemForm.sale_price && itemForm.price && (
                        <span className="text-xs text-muted-foreground line-through">
                          {currencySymbol}{itemForm.price}
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-3 whitespace-pre-line text-[11px] text-muted-foreground">
                      {itemForm.description || 'Highlights, inclusions, or key details will appear here.'}
                    </p>
                    <div className="pt-1">
                      <div className="rounded-lg bg-[#00a884]/15 py-1.5 text-center text-xs font-semibold text-[#008069] dark:text-emerald-300">
                        {isCartEnabled ? 'Add to cart' : 'Message business'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-3 text-[10px] text-muted-foreground">
                Meta recommends 500×500px+ JPG/PNG images.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => void addItem(true)}>
              Save &amp; Add Another
            </Button>
            <Button type="button" disabled={saving} onClick={() => void addItem(false)}>
              {saving && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              Add to catalogue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
