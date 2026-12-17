'use client'

import { useEffect, useState } from 'react'
import { ArrowUpRight, RefreshCw, Wallet } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Money = { amount: number; currency: string }
type Snapshot = {
  id: string; name: string; businessId: string | null; currency: string | null
  available: Money | null; limit: Money | null; checkedAt: string
}

function format(value: Money) {
  return value.amount.toLocaleString('en-IN', { style: 'currency', currency: value.currency })
}

export function MetaBilling() {
  const [attempt, refresh] = useState(0)
  const [result, setResult] = useState<Snapshot | string | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const response = await fetch('/api/billing/meta', { signal: controller.signal, cache: 'no-store' })
      if (response.status === 409) return 'Connect your WhatsApp account in Settings first.'
      if (!response.ok) return 'Could not reach billing data. Check the WhatsApp connection and Meta permissions.'
      return await response.json() as Snapshot
    }
    load().catch(() => 'Connection failed. Try refreshing.').then(value => {
      if (!controller.signal.aborted) setResult(value)
    })
    return () => controller.abort()
  }, [attempt])
  const data = typeof result === 'string' ? null : result
  const url = new URL(
    data?.businessId
      ? 'https://business.facebook.com/latest/billing_hub/accounts/details/'
      : 'https://business.facebook.com/latest/billing_hub/accounts/',
  )
  if (data?.id) url.searchParams.set('asset_id', data.id)
  if (data?.businessId) url.searchParams.set('business_id', data.businessId)
  return (
    <section className="rounded-2xl border bg-linear-to-br from-primary/10 via-card to-card p-5 shadow-sm" aria-label="Meta billing">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold"><Wallet className="size-5 text-primary" /> WhatsApp billing</h3>
        <Button type="button" variant="outline" size="sm" disabled={result === null} onClick={() => { setResult(null); refresh(n => n + 1) }}>
          <RefreshCw className={result === null ? 'motion-safe:animate-spin' : ''} /> Refresh
        </Button>
      </div>
      <div role="status" className="my-4 min-h-20 space-y-1 text-sm wrap-anywhere">
        {result === null && <p className="motion-safe:animate-pulse">Checking Meta account...</p>}
        {typeof result === 'string' && <p>{result}</p>}
        {data && <>
          <p>{data.name} &middot; WABA {data.id} {data.currency}</p>
          {data.available ? <>
            <p className="text-2xl font-semibold tabular-nums">{format(data.available)}</p>
            <p>Available credit {data.limit && `of ${format(data.limit)}`} (may be shared, not prepaid funds)</p>
          </> : <p className="font-medium">No credit amount returned. Check your balance on Meta.</p>}
          <p className="text-xs text-muted-foreground">Account checked {new Date(data.checkedAt).toLocaleString()}</p>
        </>}
      </div>
      <div className="flex flex-col items-start gap-4 border-t pt-4 sm:flex-row sm:items-center">
        <a href={url.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:ring-2">
          Balance & recharge on Meta <ArrowUpRight className="size-4" />
        </a>
        <p className="text-xs leading-relaxed text-muted-foreground">Select your WhatsApp account in Billing & payments. Choose Add funds if available, manage payment methods or view invoices. Payments happen only on Meta.</p>
      </div>
    </section>
  )
}
