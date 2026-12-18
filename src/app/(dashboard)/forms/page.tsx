'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Download, FileSpreadsheet, ListOrdered, Pencil, Plus, Smartphone, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { downloadCsv } from '@/lib/export/csv'
import { Badge } from '@/components/ui/badge'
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
import type { InteraktiveList, InteraktiveListItem, WaForm, WaFormField, WaFormSubmission } from '@/types'

const FORM_PRESETS: Record<
  WaForm['template_type'],
  { name: string; intro: string; fields: WaFormField[] }
> = {
  default: {
    name: 'Lead Capture Form',
    intro: 'Please share your contact preferences below:',
    fields: [
      { id: 'full_name', type: 'text', label: 'Full Name', required: true },
      { id: 'email', type: 'email', label: 'Email Address', required: false },
    ],
  },
  purchase_interest: {
    name: 'Collect Purchase Interest',
    intro: 'Tell us what you are looking to book or buy:',
    fields: [
      { id: 'destination', type: 'text', label: 'Destination / Product', required: true },
      { id: 'budget', type: 'dropdown', label: 'Budget Range', options: ['Under ₹25,000', '₹25,000 - ₹75,000', '₹75,000+'] },
      { id: 'travel_date', type: 'date', label: 'Preferred Date', required: true },
    ],
  },
  feedback: {
    name: 'Get Customer Feedback',
    intro: 'How was your recent experience with us?',
    fields: [
      { id: 'rating', type: 'radio', label: 'Overall Rating', options: ['5 - Excellent', '4 - Good', '3 - Okay', '2 - Poor'] },
      { id: 'comments', type: 'text', label: 'Any suggestions?', required: false },
    ],
  },
  survey: {
    name: 'Send Quick Survey',
    intro: 'Take a 20-second survey to unlock exclusive offers:',
    fields: [
      { id: 'source', type: 'dropdown', label: 'How did you hear about us?', options: ['Instagram', 'Google', 'Friend Referral', 'WhatsApp'] },
      { id: 'frequency', type: 'radio', label: 'How often do you travel?', options: ['Monthly', 'Quarterly', 'Annually'] },
    ],
  },
  support: {
    name: 'Customer Support Ticket',
    intro: 'Describe your issue so our specialist can resolve it fast:',
    fields: [
      { id: 'order_ref', type: 'text', label: 'Booking / Order ID', required: true },
      { id: 'issue_type', type: 'dropdown', label: 'Issue Category', options: ['Reschedule', 'Refund', 'Invoice / GST', 'Other'] },
    ],
  },
}

export default function FormsAndListsPage() {
  const [tab, setTab] = useState<'forms' | 'lists'>('forms')
  const [forms, setForms] = useState<WaForm[]>([])
  const [lists, setLists] = useState<InteraktiveList[]>([])
  const [loading, setLoading] = useState(true)

  // Form builder state
  const [editingFormId, setEditingFormId] = useState<string | null>(null)
  const [formName, setFormName] = useState('Collect Purchase Interest')
  const [templateType, setTemplateType] = useState<WaForm['template_type']>('purchase_interest')
  const [metaFlowId, setMetaFlowId] = useState('')
  const [introText, setIntroText] = useState(FORM_PRESETS.purchase_interest.intro)
  const [submitLabel, setSubmitLabel] = useState('Submit Details')
  const [fields, setFields] = useState<WaFormField[]>(FORM_PRESETS.purchase_interest.fields)

  // Submissions viewer
  const [viewingSubsFor, setViewingSubsFor] = useState<WaForm | null>(null)
  const [submissions, setSubmissions] = useState<WaFormSubmission[]>([])

  // Interaktive List state
  const [listName, setListName] = useState('Main FAQ & Services Menu')
  const [listHeader, setListHeader] = useState('How can we help?')
  const [listBody, setListBody] = useState('Tap View Options below to pick a topic and get instant answers:')
  const [listButton, setListButton] = useState('View Options')
  const [listItems, setListItems] = useState<InteraktiveListItem[]>([
    { id: 'faq_pricing', title: 'Packages & Pricing', description: 'Compare latest deals', auto_reply_text: 'Our holiday packages start from ₹12,999! Reply with your travel month for custom quotes.' },
    { id: 'faq_support', title: 'Booking Support', description: 'Modify or check PNR', auto_reply_text: 'Share your 6-char Booking Reference or PNR and our desk will assist right away.' },
  ])

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/forms')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not load forms')
        return
      }
      setForms(data.forms ?? [])
      setLists(data.lists ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  function applyPreset(preset: WaForm['template_type']) {
    setTemplateType(preset)
    setFormName(FORM_PRESETS[preset].name)
    setIntroText(FORM_PRESETS[preset].intro)
    setFields([...FORM_PRESETS[preset].fields])
  }

  async function saveForm() {
    if (!formName.trim()) {
      toast.error('Form name is required')
      return
    }
    const res = await fetch('/api/forms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: editingFormId ?? undefined,
        name: formName,
        template_type: templateType,
        meta_flow_id: metaFlowId || null,
        intro_text: introText,
        submit_label: submitLabel,
        schema: { screens: [{ id: 'SCREEN_1', title: formName, fields }] },
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'Could not save WhatsApp Form')
      return
    }
    toast.success('WhatsApp Form saved!')
    setEditingFormId(null)
    void loadAll()
  }

  async function saveList() {
    if (!listName.trim()) {
      toast.error('List name is required')
      return
    }
    const res = await fetch('/api/forms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'interaktive_list',
        name: listName,
        header_text: listHeader,
        body_text: listBody,
        button_label: listButton,
        items: listItems.slice(0, 10),
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'Could not save Interaktive List')
      return
    }
    toast.success('Interaktive FAQ List saved!')
    void loadAll()
  }

  async function openSubmissions(form: WaForm) {
    setViewingSubsFor(form)
    const res = await fetch(`/api/forms?form_id=${encodeURIComponent(form.id)}`)
    const data = await res.json().catch(() => ({}))
    setSubmissions(data.submissions ?? [])
  }

  function exportSubmissionsCsv() {
    if (!viewingSubsFor) return
    const rows = submissions.map((s) => [
      s.contact?.name || 'Guest',
      s.contact?.phone || '',
      s.submitted_at,
      JSON.stringify(s.responses),
    ])
    downloadCsv(`${viewingSubsFor.name}-submissions.csv`, ['Contact', 'Phone', 'Submitted At', 'Responses JSON'], rows, {
      emptyMessage: 'No form submissions to export',
    })
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground">WhatsApp Forms & Interaktive Lists</h2>
        <p className="text-sm text-muted-foreground">
          Build native Meta WhatsApp Flows forms with live preview and clickable FAQ List Messages (up to 10 instant-reply items).
        </p>
      </div>

      <div className="flex gap-2 border-b border-border pb-2">
        <Button
          size="sm"
          variant={tab === 'forms' ? 'default' : 'ghost'}
          onClick={() => setTab('forms')}
          className="gap-1.5"
        >
          <FileSpreadsheet className="size-4" />
          WhatsApp Forms ({forms.length})
        </Button>
        <Button
          size="sm"
          variant={tab === 'lists' ? 'default' : 'ghost'}
          onClick={() => setTab('lists')}
          className="gap-1.5"
        >
          <ListOrdered className="size-4" />
          Interaktive FAQ Lists ({lists.length})
        </Button>
      </div>

      {tab === 'forms' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">WhatsApp Form Builder</CardTitle>
              <CardDescription>Choose an Interakt preset or customize screen fields + Meta Flow ID.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {(['default', 'purchase_interest', 'feedback', 'survey', 'support'] as const).map((p) => (
                  <Button
                    key={p}
                    size="sm"
                    variant={templateType === p ? 'default' : 'outline'}
                    onClick={() => applyPreset(p)}
                    className="h-7 text-xs capitalize"
                  >
                    {p.replace(/_/g, ' ')}
                  </Button>
                ))}
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Form Name</label>
                  <Input value={formName} onChange={(e) => setFormName(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Meta Flow ID (optional for native Flows)</label>
                  <Input
                    value={metaFlowId}
                    onChange={(e) => setMetaFlowId(e.target.value)}
                    placeholder="e.g. 928374651029"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">WhatsApp Prompt Intro</label>
                  <Input value={introText} onChange={(e) => setIntroText(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">CTA Button Label</label>
                  <Input value={submitLabel} onChange={(e) => setSubmitLabel(e.target.value)} />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Form Fields ({fields.length})
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setFields((prev) => [
                        ...prev,
                        { id: `field_${prev.length + 1}`, type: 'text', label: 'New Question', required: false },
                      ])
                    }
                  >
                    <Plus className="mr-1 size-3.5" />
                    Add Field
                  </Button>
                </div>

                {fields.map((f, idx) => (
                  <div key={idx} className="space-y-2 rounded-md border border-border bg-muted/40 p-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="min-w-40 flex-1 bg-background text-xs"
                        value={f.label}
                        onChange={(e) =>
                          setFields((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                          )
                        }
                      />
                      <select
                        className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                        value={f.type}
                        onChange={(e) =>
                          setFields((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, type: e.target.value as WaFormField['type'] } : x,
                            ),
                          )
                        }
                      >
                        <option value="text">Text</option>
                        <option value="number">Number</option>
                        <option value="email">Email</option>
                        <option value="phone">Phone</option>
                        <option value="date">Date</option>
                        <option value="dropdown">Dropdown</option>
                        <option value="radio">Radio</option>
                      </select>
                      <label className="flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          checked={Boolean(f.required)}
                          onChange={(e) =>
                            setFields((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)),
                            )
                          }
                        />
                        Req
                      </label>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={idx === 0}
                        title="Move up"
                        onClick={() =>
                          setFields((prev) => {
                            if (idx === 0) return prev
                            const next = [...prev]
                            ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
                            return next
                          })
                        }
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={idx === fields.length - 1}
                        title="Move down"
                        onClick={() =>
                          setFields((prev) => {
                            if (idx >= prev.length - 1) return prev
                            const next = [...prev]
                            ;[next[idx], next[idx + 1]] = [next[idx + 1], next[idx]]
                            return next
                          })
                        }
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => setFields((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                    {(f.type === 'dropdown' || f.type === 'radio') && (
                      <Input
                        className="bg-background text-xs"
                        placeholder="Comma-separated options (e.g. Economy, Business, First)"
                        value={(f.options ?? []).join(', ')}
                        onChange={(e) => {
                          const opts = e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean)
                          setFields((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, options: opts } : x)),
                          )
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>

              <Button onClick={saveForm}>{editingFormId ? 'Update Form' : 'Save WhatsApp Form'}</Button>
            </CardContent>
          </Card>

          {/* Live Phone Preview */}
          <Card className="border-primary/20">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Smartphone className="size-4 text-primary" />
                Live WhatsApp Flow Preview
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mx-auto max-w-xs rounded-2xl border border-border bg-muted/60 p-4 shadow-inner">
                <p className="text-xs font-semibold text-foreground">{formName}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{introText}</p>
                <div className="mt-3 space-y-2.5">
                  {fields.map((f, i) => (
                    <div key={i} className="rounded bg-card p-2">
                      <p className="text-[11px] font-medium text-foreground">
                        {f.label} {f.required ? <span className="text-destructive">*</span> : null}
                      </p>
                      <div className="mt-1 h-6 rounded border border-border bg-background px-2 text-[10px] leading-6 text-muted-foreground">
                        {f.type === 'dropdown' || f.type === 'radio'
                          ? (f.options ?? ['Option 1']).join(' / ')
                          : `Enter ${f.type}...`}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 rounded-md bg-emerald-600 py-1.5 text-center text-xs font-semibold text-white">
                  {submitLabel || 'Submit'}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Saved Forms List */}
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle className="text-base">Saved WhatsApp Forms</CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-xs text-muted-foreground">Loading forms…</p>
              ) : forms.length === 0 ? (
                <p className="text-xs text-muted-foreground">No forms saved yet.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-3">
                  {forms.map((f) => (
                    <div key={f.id} className="group rounded-xl border border-border bg-card/80 p-4 transition-all hover:border-primary/40 hover:shadow-md">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{f.name}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground capitalize">
                            {f.template_type.replace(/_/g, ' ')}
                          </p>
                        </div>
                        <Badge variant="secondary" className="shrink-0">{f.status}</Badge>
                      </div>
                      <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground">{f.submissions_count} responses</span>
                        <span>·</span>
                        <span className="font-mono">ID: {f.id.slice(0, 8)}…</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => openSubmissions(f)}>
                          View Responses
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => {
                            setEditingFormId(f.id)
                            setFormName(f.name)
                            setTemplateType(f.template_type)
                            setMetaFlowId(f.meta_flow_id || '')
                            setIntroText(f.intro_text || '')
                            setSubmitLabel(f.submit_label || 'Submit Details')
                            const parsedFields = f.schema?.screens?.[0]?.fields
                            if (Array.isArray(parsedFields) && parsedFields.length > 0) {
                              setFields(parsedFields)
                            }
                            window.scrollTo({ top: 0, behavior: 'smooth' })
                          }}
                        >
                          <Pencil className="mr-1 size-3" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-destructive hover:bg-destructive/10"
                          onClick={async () => {
                            const res = await fetch(`/api/forms?id=${f.id}`, { method: 'DELETE' })
                            if (!res.ok) {
                              toast.error('Could not delete form')
                              return
                            }
                            toast.success('Form deleted')
                            void loadAll()
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'lists' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Interaktive FAQ List Builder (Max 10 Options)</CardTitle>
              <CardDescription>
                When a customer taps any row on WhatsApp, the CRM automatically replies with your configured answer.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Internal List Name" value={listName} onChange={(e) => setListName(e.target.value)} />
                <Input placeholder="Button Label (≤20 chars)" maxLength={20} value={listButton} onChange={(e) => setListButton(e.target.value)} />
              </div>
              <Input placeholder="Header Text" value={listHeader} onChange={(e) => setListHeader(e.target.value)} />
              <Input placeholder="Message Body" value={listBody} onChange={(e) => setListBody(e.target.value)} />

              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    List Rows ({listItems.length}/10)
                  </span>
                  {listItems.length < 10 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setListItems((prev) => [
                          ...prev,
                          {
                            id: `faq_${Date.now()}`,
                            title: 'New Option',
                            description: 'Short description',
                            auto_reply_text: 'Instant answer goes here...',
                          },
                        ])
                      }
                    >
                      <Plus className="mr-1 size-3.5" /> Add Row
                    </Button>
                  )}
                </div>

                {listItems.map((it, idx) => (
                  <div key={it.id} className="space-y-2 rounded-md border border-border bg-muted/40 p-2.5">
                    <div className="flex gap-2">
                      <Input
                        maxLength={24}
                        placeholder="Title (≤24 chars)"
                        value={it.title}
                        onChange={(e) =>
                          setListItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                          )
                        }
                      />
                      <Input
                        maxLength={72}
                        placeholder="Subtitle (optional)"
                        value={it.description || ''}
                        onChange={(e) =>
                          setListItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)),
                          )
                        }
                      />
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => setListItems((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                    <Input
                      placeholder="Auto-reply message sent when customer picks this option"
                      value={it.auto_reply_text || ''}
                      onChange={(e) =>
                        setListItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, auto_reply_text: e.target.value } : x)),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
              <Button onClick={saveList}>Save Interaktive List</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Saved Interaktive Lists</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {lists.length === 0 ? (
                <p className="text-xs text-muted-foreground">No Interaktive FAQ lists saved yet.</p>
              ) : (
                lists.map((l) => (
                  <div key={l.id} className="rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-foreground">{l.name}</p>
                      <Badge variant="secondary">{(l.items ?? []).length} options</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{l.body_text}</p>
                    <div className="mt-2 flex justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-destructive"
                        onClick={async () => {
                          await fetch(`/api/forms?id=${l.id}&kind=interaktive_list`, { method: 'DELETE' })
                          void loadAll()
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* SUBMISSIONS MODAL */}
      <Dialog open={Boolean(viewingSubsFor)} onOpenChange={(open) => !open && setViewingSubsFor(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl sm:rounded-lg">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <div>
                <DialogTitle>{viewingSubsFor?.name} — Submissions</DialogTitle>
                <DialogDescription>{submissions.length} captured responses</DialogDescription>
              </div>
              <Button size="sm" variant="outline" onClick={exportSubmissionsCsv}>
                <Download className="mr-1.5 size-3.5" /> CSV
              </Button>
            </div>
          </DialogHeader>
          <div className="max-h-[60dvh] space-y-2 overflow-y-auto pr-1">
            {submissions.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">No submissions recorded yet.</p>
            ) : (
              submissions.map((s) => (
                <div key={s.id} className="rounded border border-border p-3 text-xs">
                  <div className="flex justify-between font-medium">
                    <span>{s.contact?.name || s.contact?.phone || 'Guest'}</span>
                    <span className="text-muted-foreground">{new Date(s.submitted_at).toLocaleString()}</span>
                  </div>
                  <pre className="mt-1.5 overflow-x-auto rounded bg-muted p-2 text-[11px]">
                    {JSON.stringify(s.responses, null, 2)}
                  </pre>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
