'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Building2,
  Camera,
  Loader2,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Link2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

interface LinkedCatalog {
  id: string
  name?: string
  product_count?: number
}

const META_VERTICALS = [
  ['TRAVEL', 'Travel & Hospitality'],
  ['RETAIL', 'Retail & E-Commerce'],
  ['HOTEL', 'Hotel & Lodging'],
  ['RESTAURANT', 'Restaurant'],
  ['EDU', 'Education'],
  ['FINANCE', 'Finance'],
  ['HEALTH', 'Healthcare'],
  ['BEAUTY', 'Beauty & Spa'],
  ['APPAREL', 'Apparel'],
  ['AUTO', 'Automotive'],
  ['ENTERTAIN', 'Entertainment'],
  ['EVENT_PLAN', 'Event Planning'],
  ['GROCERY', 'Grocery'],
  ['PROF_SERVICES', 'Professional Services'],
  ['NONPROFIT', 'Nonprofit'],
  ['GOVT', 'Government'],
  ['OTHER', 'Other'],
] as const

export function WhatsAppProfileCard() {
  const [configured, setConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [savingCommerce, setSavingCommerce] = useState(false)

  const [profilePictureUrl, setProfilePictureUrl] = useState('')
  const [about, setAbout] = useState('')
  const [description, setDescription] = useState('')
  const [address, setAddress] = useState('')
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [vertical, setVertical] = useState('TRAVEL')

  const [catalogs, setCatalogs] = useState<LinkedCatalog[]>([])
  const [catalogIdInput, setCatalogIdInput] = useState('')
  const [newCatalogName, setNewCatalogName] = useState('')
  const [itemForm, setItemForm] = useState({
    name: '',
    price: '',
    sale_price: '',
    description: '',
    url: '',
    retailer_id: '',
    image_url: '',
    origin_country: 'IN',
    hidden: false,
  })
  const [isCatalogVisible, setIsCatalogVisible] = useState(true)
  const [isCartEnabled, setIsCartEnabled] = useState(true)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    Promise.all([
      fetch('/api/whatsapp/profile').then((r) => r.json()).catch(() => ({})),
      fetch('/api/whatsapp/commerce').then((r) => r.json()).catch(() => ({})),
    ])
      .then(([profileData, commerceData]) => {
        setConfigured(Boolean(profileData.configured))
        if (profileData.profile) {
          setProfilePictureUrl(profileData.profile.profile_picture_url || '')
          setAbout(profileData.profile.about || '')
          setDescription(profileData.profile.description || '')
          setAddress(profileData.profile.address || '')
          setEmail(profileData.profile.email || '')
          setVertical(profileData.profile.vertical || 'TRAVEL')
          setWebsite(Array.isArray(profileData.profile.websites) ? profileData.profile.websites[0] || '' : '')
        }
        if (commerceData.settings) {
          if (typeof commerceData.settings.is_catalog_visible === 'boolean') {
            setIsCatalogVisible(commerceData.settings.is_catalog_visible)
          }
          if (typeof commerceData.settings.is_cart_enabled === 'boolean') {
            setIsCartEnabled(commerceData.settings.is_cart_enabled)
          }
        }
        if (Array.isArray(commerceData.catalogs)) {
          setCatalogs(commerceData.catalogs)
        }
        if (commerceData.savedCatalogId && !catalogIdInput) {
          setCatalogIdInput(commerceData.savedCatalogId)
        }
      })
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function saveProfile() {
    setSaving(true)
    try {
      const res = await fetch('/api/whatsapp/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          about,
          description,
          address,
          email,
          vertical,
          websites: website.trim() ? [website.trim()] : [],
        }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        toast.error(d.error || 'Failed to update Meta WhatsApp Business Profile')
        return
      }
      toast.success('Meta WhatsApp Business Profile updated!')
    } finally {
      setSaving(false)
    }
  }

  async function handlePhotoUpload(file: File | undefined) {
    if (!file) return
    setUploadingPhoto(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await fetch('/api/whatsapp/profile/photo', {
        method: 'POST',
        body: formData,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to upload WhatsApp profile photo')
        return
      }
      if (data.profile?.profile_picture_url) {
        setProfilePictureUrl(data.profile.profile_picture_url)
      }
      toast.success('WhatsApp profile photo updated on Meta!')
    } finally {
      setUploadingPhoto(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function updateCommerceToggles(nextVisible: boolean, nextCart: boolean) {
    setIsCatalogVisible(nextVisible)
    setIsCartEnabled(nextCart)
    setSavingCommerce(true)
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
        toast.error(data.error || 'Failed to sync WhatsApp commerce settings')
        return
      }
      toast.success('WhatsApp Catalog & Cart visibility updated on Meta!')
    } finally {
      setSavingCommerce(false)
    }
  }

  async function addCatalogItem(catalogId: string) {
    if (!itemForm.name.trim() || !itemForm.price.trim()) {
      toast.error('Product name and Price (INR) are required')
      return
    }
    setSavingCommerce(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_catalog_item',
          catalog_id: catalogId,
          item: itemForm,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not add item to catalog')
        return
      }
      if (Array.isArray(data.catalogs)) setCatalogs(data.catalogs)
      setItemForm({
        name: '',
        price: '',
        sale_price: '',
        description: '',
        url: '',
        retailer_id: '',
        image_url: '',
        origin_country: 'IN',
        hidden: false,
      })
      toast.success('Product added to WhatsApp Catalog!')
    } finally {
      setSavingCommerce(false)
    }
  }

  async function createCatalog() {
    const name = newCatalogName.trim() || 'WhatsApp Product Catalog'
    setSavingCommerce(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_catalog', name }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not create Meta Catalog')
        return
      }
      if (Array.isArray(data.catalogs)) setCatalogs(data.catalogs)
      setNewCatalogName('')
      toast.success(`Created & linked catalog (${data.catalogId})!`)
    } finally {
      setSavingCommerce(false)
    }
  }

  async function linkCatalog() {
    if (!catalogIdInput.trim()) {
      toast.error('Enter your Meta Commerce Catalog ID')
      return
    }
    setSavingCommerce(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'link_catalog',
          catalog_id: catalogIdInput.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not link Meta Catalog to WABA')
        return
      }
      if (Array.isArray(data.catalogs)) setCatalogs(data.catalogs)
      toast.success('Meta Catalog linked to your WhatsApp Business Account!')
    } finally {
      setSavingCommerce(false)
    }
  }

  async function unlinkCatalog(catalogId: string) {
    setSavingCommerce(true)
    try {
      const res = await fetch('/api/whatsapp/commerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unlink_catalog', catalog_id: catalogId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not unlink catalog')
        return
      }
      if (Array.isArray(data.catalogs)) setCatalogs(data.catalogs)
      toast.success('Catalog unlinked from WhatsApp number')
    } finally {
      setSavingCommerce(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="size-4 text-primary" />
          WhatsApp Business Profile &amp; Catalog (Meta Graph API)
        </CardTitle>
        <CardDescription>
          Update your WhatsApp profile photo, description, About status, category, website, and in-chat Meta Catalog storefront directly via Meta Cloud API.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading Meta profile &amp; catalog…
          </div>
        ) : !configured ? (
          <p className="text-xs text-muted-foreground">
            Connect your WhatsApp Cloud API credentials above first to manage your Meta Business Profile, Photo, and Catalog.
          </p>
        ) : (
          <>
            {/* Profile Photo Upload Row */}
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border/80 bg-muted/25 p-3.5">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted">
                {profilePictureUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profilePictureUrl} alt="WhatsApp Profile" className="size-full object-cover" />
                ) : (
                  <Camera className="size-6 text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold text-foreground">WhatsApp Profile Image</p>
                <p className="text-[11px] text-muted-foreground">
                  Upload a square JPEG or PNG (recommended 640×640 px, max 5 MB). Syncs directly via Meta Resumable Upload API.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png"
                className="hidden"
                onChange={(e) => void handlePhotoUpload(e.target.files?.[0])}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={uploadingPhoto}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingPhoto ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <Camera className="mr-1.5 size-3.5" />
                )}
                {uploadingPhoto ? 'Uploading…' : 'Change Photo'}
              </Button>
            </div>

            {/* Business Details */}
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <Label className="text-xs">About Status</Label>
                  <span>{about.length}/139</span>
                </div>
                <Input
                  placeholder="About status (≤139 chars)"
                  maxLength={139}
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Business Category</Label>
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
                  value={vertical}
                  onChange={(e) => setVertical(e.target.value)}
                >
                  {META_VERTICALS.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <Input placeholder="Support Email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Input placeholder="Website URL (https://...)" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>
            <Input placeholder="Business Physical Address" value={address} onChange={(e) => setAddress(e.target.value)} />
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <Label className="text-xs">Business Description</Label>
                <span>{description.length}/512</span>
              </div>
              <Textarea
                rows={3}
                maxLength={512}
                placeholder="Business Description (≤512 chars)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <Button size="sm" onClick={saveProfile} disabled={saving}>
              {saving ? 'Syncing with Meta…' : 'Update WhatsApp Profile'}
            </Button>

            {/* WhatsApp Catalog & Commerce API Section */}
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="size-4 text-primary" />
                  <span className="text-sm font-semibold text-foreground">
                    WhatsApp Catalog &amp; In-Chat Storefront
                  </span>
                </div>
                <Badge variant="outline" className="text-[11px]">
                  {catalogs.length} {catalogs.length === 1 ? 'Catalog' : 'Catalogs'} Linked
                </Badge>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-muted/20 px-3 py-2.5">
                  <div>
                    <p className="text-xs font-medium text-foreground">Show Catalog Storefront</p>
                    <p className="text-[11px] text-muted-foreground">Display shop icon in WhatsApp header</p>
                  </div>
                  <Switch
                    checked={isCatalogVisible}
                    disabled={savingCommerce}
                    onCheckedChange={(v) => void updateCommerceToggles(v, isCartEnabled)}
                  />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-muted/20 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <ShoppingCart className="size-3.5 text-muted-foreground" />
                    <div>
                      <p className="text-xs font-medium text-foreground">Enable In-Chat Cart</p>
                      <p className="text-[11px] text-muted-foreground">Let customers add items &amp; checkout</p>
                    </div>
                  </div>
                  <Switch
                    checked={isCartEnabled}
                    disabled={savingCommerce}
                    onCheckedChange={(v) => void updateCommerceToggles(isCatalogVisible, v)}
                  />
                </div>
              </div>

              {catalogs.length > 0 && (
                <div className="space-y-1.5">
                  {catalogs.map((cat) => (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between rounded-md border border-border/70 bg-card px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground">{cat.name || 'Meta Product Catalog'}</span>
                        <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                          ID: {cat.id}
                          {typeof cat.product_count === 'number' ? ` · ${cat.product_count} items` : ''}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={savingCommerce}
                        onClick={() => void unlinkCatalog(cat.id)}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {catalogs.length > 0 && (
                <div className="space-y-3 rounded-lg border border-border/70 bg-muted/20 p-3">
                  <p className="text-xs font-semibold text-foreground">
                    Add Item to {catalogs[0].name || 'Catalog'}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      placeholder="Item name *"
                      value={itemForm.name}
                      onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))}
                    />
                    <Input
                      type="number"
                      placeholder="Price ₹ (Recommended) *"
                      value={itemForm.price}
                      onChange={(e) => setItemForm((p) => ({ ...p, price: e.target.value }))}
                    />
                    <Input
                      type="number"
                      placeholder="Sale price ₹ (optional)"
                      value={itemForm.sale_price}
                      onChange={(e) => setItemForm((p) => ({ ...p, sale_price: e.target.value }))}
                    />
                    <Input
                      placeholder="Item code / SKU (optional)"
                      value={itemForm.retailer_id}
                      onChange={(e) => setItemForm((p) => ({ ...p, retailer_id: e.target.value }))}
                    />
                    <Input
                      placeholder="Image URL (https://...)"
                      value={itemForm.image_url}
                      onChange={(e) => setItemForm((p) => ({ ...p, image_url: e.target.value }))}
                    />
                    <Input
                      placeholder="Link (optional)"
                      value={itemForm.url}
                      onChange={(e) => setItemForm((p) => ({ ...p, url: e.target.value }))}
                    />
                    <Input
                      placeholder="Description (optional)"
                      value={itemForm.description}
                      onChange={(e) => setItemForm((p) => ({ ...p, description: e.target.value }))}
                    />
                    <Input
                      placeholder="Country of origin (e.g. IN)"
                      value={itemForm.origin_country}
                      onChange={(e) => setItemForm((p) => ({ ...p, origin_country: e.target.value }))}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Switch
                        checked={itemForm.hidden}
                        onCheckedChange={(v) => setItemForm((p) => ({ ...p, hidden: v }))}
                      />
                      Hide item from customers
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingCommerce}
                      onClick={() => void addCatalogItem(catalogs[0].id)}
                    >
                      {savingCommerce ? (
                        <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                      ) : (
                        <ShoppingBag className="mr-1.5 size-3.5" />
                      )}
                      Add to Catalogue
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Input
                  className="min-w-48 flex-1"
                  placeholder="New E-Commerce Catalog name (e.g. My Store Catalog)"
                  value={newCatalogName}
                  onChange={(e) => setNewCatalogName(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={savingCommerce}
                  onClick={() => void createCatalog()}
                >
                  {savingCommerce ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <ShoppingBag className="mr-1.5 size-3.5" />
                  )}
                  Create &amp; Link Catalog
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="min-w-48 flex-1"
                  placeholder="Enter Meta Commerce Catalog ID to link to this number"
                  value={catalogIdInput}
                  onChange={(e) => setCatalogIdInput(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingCommerce}
                  onClick={() => void linkCatalog()}
                >
                  {savingCommerce ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <Link2 className="mr-1.5 size-3.5" />
                  )}
                  Link Catalog to Number
                </Button>
              </div>
              <p className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                <strong className="text-foreground">Where to find Catalog ID:</strong> Open{' '}
                <strong>Meta Commerce Manager → Catalog → Settings</strong> to copy your Catalog ID, and ensure your System User has{' '}
                <code>catalog_management</code> + <code>whatsapp_business_management</code> assigned under{' '}
                <strong>Business Settings → Data Sources → Catalogs</strong> (and your WABA ID is saved above).
              </p>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
