'use client'

import { useState } from 'react'
import { BookOpen, Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { META_TEMPLATE_LIBRARY } from '@/lib/meta/template-library'

const INDUSTRIES = [
  'All',
  'Travel',
  'E-Commerce',
  'Lead Qualification',
  'Healthcare',
  'Education',
  'Service Alerts',
] as const

export function TemplateLibraryGallery() {
  const [industry, setIndustry] = useState<(typeof INDUSTRIES)[number]>('All')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const items =
    industry === 'All'
      ? META_TEMPLATE_LIBRARY
      : META_TEMPLATE_LIBRARY.filter((t) => t.industry === industry)

  async function copyBody(id: string, body: string) {
    await navigator.clipboard.writeText(body)
    setCopiedId(id)
    toast.success('Template body copied — paste into New Template!')
    setTimeout(() => setCopiedId(null), 1500)
  }

  return (
    <Card className="mt-8">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BookOpen className="size-4 text-primary" />
          Pre-Built Meta Template Library ({META_TEMPLATE_LIBRARY.length} Ready Samples)
        </CardTitle>
        <CardDescription>
          Wati-style categorized WhatsApp &amp; Meta Marketing/Utility templates ready to copy and submit.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {INDUSTRIES.map((ind) => (
            <Button
              key={ind}
              size="sm"
              variant={industry === ind ? 'default' : 'outline'}
              className="h-7 text-xs"
              onClick={() => setIndustry(ind)}
            >
              {ind}
            </Button>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {items.map((item) => (
            <div key={item.id} className="space-y-2 rounded-lg border border-border p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-foreground">{item.name}</span>
                <div className="flex gap-1">
                  <Badge variant="outline" className="text-[10px]">{item.industry}</Badge>
                  <Badge variant="secondary" className="text-[10px]">{item.category}</Badge>
                </div>
              </div>
              <p className="rounded bg-muted/60 p-2.5 text-foreground">{item.body}</p>
              {item.buttons && item.buttons.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {item.buttons.map((b) => (
                    <span key={b} className="rounded border border-primary/30 bg-primary/5 px-2 py-0.5 text-[10px] text-primary">
                      {b}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="default"
                  className="h-7 text-[11px]"
                  onClick={() => {
                    window.dispatchEvent(
                      new CustomEvent('flyongo:use-template-sample', {
                        detail: {
                          name: item.name,
                          category: item.category,
                          body: item.body,
                          buttons: item.buttons,
                        },
                      }),
                    )
                  }}
                >
                  Use in Studio
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => copyBody(item.id, item.body)}>
                  {copiedId === item.id ? <Check className="mr-1 size-3" /> : <Copy className="mr-1 size-3" />}
                  Copy Sample Body
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
