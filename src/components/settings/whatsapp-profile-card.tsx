'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Building2,
  Camera,
  Loader2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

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

  const [profilePictureUrl, setProfilePictureUrl] = useState('')
  const [about, setAbout] = useState('')
  const [description, setDescription] = useState('')
  const [address, setAddress] = useState('')
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [vertical, setVertical] = useState('TRAVEL')

  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch('/api/whatsapp/profile')
      .then((r) => r.json())
      .catch(() => ({}))
      .then((profileData) => {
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
      })
      .finally(() => setLoading(false))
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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="size-4 text-primary" />
          WhatsApp Business Profile (Meta Graph API)
        </CardTitle>
        <CardDescription>
          Update your WhatsApp profile photo, description, About status, category, and website directly via Meta Cloud API. Manage your product catalog from the Catalogue menu in the sidebar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading Meta profile…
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
          </>
        )}
      </CardContent>
    </Card>
  )
}
