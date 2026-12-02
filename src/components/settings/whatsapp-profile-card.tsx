'use client'

import { useEffect, useState } from 'react'
import { Building2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

export function WhatsAppProfileCard() {
  const [configured, setConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [about, setAbout] = useState('')
  const [description, setDescription] = useState('')
  const [address, setAddress] = useState('')
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [vertical, setVertical] = useState('TRAVEL')

  useEffect(() => {
    fetch('/api/whatsapp/profile')
      .then((r) => r.json())
      .then((d) => {
        setConfigured(Boolean(d.configured))
        if (d.profile) {
          setAbout(d.profile.about || '')
          setDescription(d.profile.description || '')
          setAddress(d.profile.address || '')
          setEmail(d.profile.email || '')
          setVertical(d.profile.vertical || 'TRAVEL')
          setWebsite(Array.isArray(d.profile.websites) ? d.profile.websites[0] || '' : '')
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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="size-4 text-primary" />
          WhatsApp Business Profile (Meta Graph Sync)
        </CardTitle>
        <CardDescription>
          Update the public About status, description, address, vertical, and website displayed on your WhatsApp Business profile.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading Meta profile…
          </div>
        ) : !configured ? (
          <p className="text-xs text-muted-foreground">
            Connect your WhatsApp Cloud API credentials above first to edit your Meta Business Profile.
          </p>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <Input placeholder="About status (≤139 chars)" maxLength={139} value={about} onChange={(e) => setAbout(e.target.value)} />
              <select
                className="h-9 rounded-md border border-input bg-background px-3 text-xs"
                value={vertical}
                onChange={(e) => setVertical(e.target.value)}
              >
                <option value="TRAVEL">Travel &amp; Hospitality</option>
                <option value="RETAIL">Retail &amp; E-Commerce</option>
                <option value="EDU">Education</option>
                <option value="FINANCE">Finance</option>
                <option value="HEALTH">Healthcare</option>
                <option value="OTHER">Other</option>
              </select>
              <Input placeholder="Support Email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Input placeholder="Website URL (https://...)" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>
            <Input placeholder="Business Physical Address" value={address} onChange={(e) => setAddress(e.target.value)} />
            <Textarea
              rows={2}
              maxLength={512}
              placeholder="Business Description (≤512 chars)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Button size="sm" onClick={saveProfile} disabled={saving}>
              {saving ? 'Syncing with Meta…' : 'Update WhatsApp Profile'}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
