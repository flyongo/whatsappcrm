'use client'

import { useState } from 'react'
import { Building2, Loader2, Save } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import {
  DEFAULT_ENABLED_MODULES_GENERAL,
  DEFAULT_ENABLED_MODULES_TRAVEL,
} from '@/lib/settings/workspace-settings'
import type { AccountBusinessType, AccountEnabledModules } from '@/types'

const MODULE_LABELS: Array<{ key: keyof AccountEnabledModules; title: string; desc: string }> = [
  {
    key: 'travel_desk',
    title: 'Travel Desk & Bookings',
    desc: 'Flight search, fare rules, tours, and PNR/booking ledger.',
  },
  {
    key: 'travel_catalogs',
    title: 'Meta Travel Catalogs',
    desc: 'Flights, Destinations, Hotels catalogs and WhatsApp Travel Menu.',
  },
  {
    key: 'commerce',
    title: 'WhatsApp Commerce & Orders',
    desc: 'Standard e-commerce products, carts, and WhatsApp Pay orders.',
  },
  {
    key: 'ads',
    title: 'Meta Ads & Click-to-WhatsApp',
    desc: 'CTWA campaigns, trends, and ad performance tracking.',
  },
  {
    key: 'ai_concierge',
    title: 'AI Concierge & Auto-Reply',
    desc: 'Automated AI assistant replies and knowledge base.',
  },
]

export function WorkspaceModulesCard() {
  const { isOwner, businessType, enabledModules, refreshProfile } = useAuth()
  const [selectedType, setSelectedType] = useState<AccountBusinessType>(businessType)
  const [modules, setModules] = useState<AccountEnabledModules>(enabledModules)
  const [saving, setSaving] = useState(false)

  if (!isOwner) return null

  function handleTypeChange(nextType: AccountBusinessType) {
    setSelectedType(nextType)
    setModules(
      nextType === 'general'
        ? { ...DEFAULT_ENABLED_MODULES_GENERAL }
        : { ...DEFAULT_ENABLED_MODULES_TRAVEL },
    )
  }

  async function handleSave() {
    setSaving(true)
    try {
      const res = await fetch('/api/account/workspace-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          business_type: selectedType,
          enabled_modules: modules,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to update business modules')
        return
      }
      await refreshProfile()
      toast.success('Workspace business type & optional modules saved')
    } catch {
      toast.error('Failed to update business modules')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="size-4 text-primary" />
          Business Type &amp; Optional Modules
        </CardTitle>
        <CardDescription>
          Owner control: switch off travel or optional modules if this account is a non-travel business.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="workspace-business-type" className="text-sm font-medium">
            Business Type
          </label>
          <select
            id="workspace-business-type"
            value={selectedType}
            onChange={(e) =>
              handleTypeChange(e.target.value === 'general' ? 'general' : 'travel')
            }
            className="h-9 rounded-md border border-border bg-muted px-3 text-sm text-foreground"
          >
            <option value="travel">Travel Business (Full Travel Suite)</option>
            <option value="general">Non-Travel / General Business</option>
          </select>
        </div>

        <div className="divide-y divide-border rounded-lg border border-border">
          {MODULE_LABELS.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-foreground">{item.title}</p>
                <p className="text-xs text-muted-foreground">{item.desc}</p>
              </div>
              <Switch
                checked={modules[item.key]}
                onCheckedChange={(checked) =>
                  setModules((prev) => ({ ...prev, [item.key]: Boolean(checked) }))
                }
                aria-label={item.title}
              />
            </div>
          ))}
        </div>

        <Button onClick={handleSave} disabled={saving} size="sm" className="gap-2">
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save Business Modules
        </Button>
      </CardContent>
    </Card>
  )
}
