'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Calendar, CheckCircle2, Download, Loader2, MessageSquare, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import type { CrmTask } from '@/types'

export default function TasksPage() {
  const [tasks, setTasks] = useState<CrmTask[]>([])
  const [members, setMembers] = useState<Array<{ id: string; user_id?: string | null; full_name: string | null; email: string | null }>>([])
  const [contacts, setContacts] = useState<Array<{ id: string; name: string | null; phone: string }>>([])
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState<'all' | CrmTask['priority']>('all')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState<'newest' | 'due_asc' | 'priority'>('newest')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)

  const [title, setTitle] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [priority, setPriority] = useState<CrmTask['priority']>('medium')
  const [assignedTo, setAssignedTo] = useState('')
  const [contactId, setContactId] = useState('')
  const [remindBeforeMinutes, setRemindBeforeMinutes] = useState(10)

  const assignedInitRef = useRef(false)

  const loadTasks = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/tasks?scope=${scope}&status=${statusFilter}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not load tasks')
        return
      }
      setTasks(data.tasks ?? [])
      setMembers(data.members ?? [])
      setContacts(data.contacts ?? [])
      if (!assignedInitRef.current && data.currentUserId) {
        assignedInitRef.current = true
        setAssignedTo(data.currentUserId)
      }
    } catch {
      toast.error('Network error loading tasks')
    } finally {
      setLoading(false)
    }
  }, [scope, statusFilter])

  useEffect(() => {
    void loadTasks()
  }, [loadTasks])

  async function createTask() {
    if (!title.trim() || creating) {
      if (!title.trim()) toast.error('Task title is required')
      return
    }
    setCreating(true)
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          due_at: dueAt ? new Date(dueAt).toISOString() : null,
          priority,
          assigned_to: assignedTo || null,
          contact_id: contactId || null,
          remind_before_minutes: remindBeforeMinutes,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Could not create task')
        return
      }
      toast.success('CRM task added')
      setTitle('')
      setDueAt('')
      setPriority('medium')
      setContactId('')
      void loadTasks()
    } finally {
      setCreating(false)
    }
  }

  async function updateStatus(id: string, nextStatus: CrmTask['status']) {
    const res = await fetch('/api/tasks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status: nextStatus }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      toast.error(data.error || 'Could not update task status')
      return
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t)))
  }

  async function deleteTask(id: string) {
    const res = await fetch(`/api/tasks?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      toast.error(data.error || 'Could not delete task')
      return
    }
    setTasks((prev) => prev.filter((t) => t.id !== id))
    toast.success('Task removed')
  }

  const nowMs = Date.now()
  const overdueCount = tasks.filter(
    (t) => t.due_at && new Date(t.due_at).getTime() < nowMs && t.status !== 'completed' && t.status !== 'cancelled',
  ).length

  const PRIORITY_RANK: Record<CrmTask['priority'], number> = {
    urgent: 0,
    high: 1,
    medium: 2,
    low: 3,
  }

  const visibleTasks = tasks
    .filter((t) => {
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false
      if (overdueOnly) {
        const isOv =
          t.due_at &&
          new Date(t.due_at).getTime() < nowMs &&
          t.status !== 'completed' &&
          t.status !== 'cancelled'
        if (!isOv) return false
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase()
        const hit =
          t.title.toLowerCase().includes(q) ||
          (t.contact?.name ?? '').toLowerCase().includes(q) ||
          (t.contact?.phone ?? '').toLowerCase().includes(q)
        if (!hit) return false
      }
      return true
    })
    .sort((a, b) => {
      if (sortBy === 'priority') {
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
      }
      if (sortBy === 'due_asc') {
        const aDue = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER
        const bDue = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER
        return aDue - bDue
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    })

  async function bulkComplete() {
    if (selectedIds.length === 0) return
    await Promise.all(selectedIds.map((id) => updateStatus(id, 'completed')))
    setSelectedIds([])
    toast.success('Selected tasks completed')
  }

  async function bulkDelete() {
    if (selectedIds.length === 0) return
    await Promise.all(selectedIds.map((id) => deleteTask(id)))
    setSelectedIds([])
  }

  function exportTasksCsv() {
    const header = 'Title,Status,Priority,DueAt,Contact,Assignee'
    const rows = visibleTasks.map((t) => {
      const assignee = members.find((m) => (m.user_id || m.id) === t.assigned_to)
      return [
        `"${t.title.replace(/"/g, '""')}"`,
        t.status,
        t.priority,
        t.due_at ?? '',
        `"${(t.contact?.name || t.contact?.phone || '').replace(/"/g, '""')}"`,
        `"${(assignee?.full_name || assignee?.email || '').replace(/"/g, '""')}"`,
      ].join(',')
    })
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'flyongo-crm-tasks.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Sales CRM Tasks & Follow-Ups</h2>
          <p className="text-sm text-muted-foreground">
            Track My Tasks & Team Tasks with due dates, priorities, and linked WhatsApp contacts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress').length} Open</Badge>
          {overdueCount > 0 && <Badge variant="destructive">{overdueCount} Overdue</Badge>}
          <Button type="button" size="sm" variant="outline" onClick={exportTasksCsv} disabled={visibleTasks.length === 0}>
            <Download className="mr-1.5 size-3.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Create Task Bar */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Quick Add Follow-up Task</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 md:grid-cols-8">
          <Input
            className="md:col-span-2"
            placeholder="e.g. Call Rahul for passport copy & final PNR"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
          />
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
            value={priority}
            onChange={(e) => setPriority(e.target.value as CrmTask['priority'])}
          >
            <option value="low">Low Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="high">High Priority</option>
            <option value="urgent">Urgent</option>
          </select>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
            value={assignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
          >
            <option value="">Unassigned</option>
            {members.map((m) => {
              const uid = m.user_id || m.id
              return (
                <option key={uid} value={uid}>
                  {m.full_name || m.email || uid.slice(0, 8)}
                </option>
              )
            })}
          </select>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
            value={contactId}
            onChange={(e) => setContactId(e.target.value)}
          >
            <option value="">Link Contact (Optional)</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name || c.phone}
              </option>
            ))}
          </select>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
            value={remindBeforeMinutes}
            onChange={(e) => setRemindBeforeMinutes(Number(e.target.value))}
            aria-label="Reminder lead time"
          >
            <option value={5}>Alert 5m before</option>
            <option value={10}>Alert 10m before</option>
            <option value={15}>Alert 15m before</option>
            <option value={30}>Alert 30m before</option>
            <option value={60}>Alert 1h before</option>
          </select>
          <Button onClick={createTask} disabled={creating}>
            {creating ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
            {creating ? 'Adding…' : 'Add Task'}
          </Button>
        </CardContent>
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks or contacts..."
              className="h-8 w-52 pl-8 text-xs"
            />
          </div>
          <Button size="sm" variant={scope === 'all' ? 'default' : 'outline'} onClick={() => setScope('all')}>
            Team’s Tasks
          </Button>
          <Button size="sm" variant={scope === 'mine' ? 'default' : 'outline'} onClick={() => setScope('mine')}>
            My Tasks
          </Button>
          <Button
            size="sm"
            variant={overdueOnly ? 'destructive' : 'outline'}
            onClick={() => setOverdueOnly((v) => !v)}
          >
            Overdue Only
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {['all', 'todo', 'in_progress', 'completed'].map((st) => (
            <Button
              key={st}
              size="sm"
              variant={statusFilter === st ? 'default' : 'outline'}
              onClick={() => setStatusFilter(st)}
              className="h-7 text-xs capitalize"
            >
              {st.replace('_', ' ')}
            </Button>
          ))}
          <select
            className="h-7 rounded border border-input bg-background px-2 text-xs"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | CrmTask['priority'])}
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            className="h-7 rounded border border-input bg-background px-2 text-xs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'due_asc' | 'priority')}
          >
            <option value="newest">Sort: Newest</option>
            <option value="due_asc">Sort: Due Soonest</option>
            <option value="priority">Sort: Highest Priority</option>
          </select>
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
          <span className="font-medium text-foreground">
            {selectedIds.length} task{selectedIds.length > 1 ? 's' : ''} selected
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
            <Button size="sm" className="h-7 text-xs" onClick={() => void bulkComplete()}>
              Complete Selected
            </Button>
            <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => void bulkDelete()}>
              Delete Selected
            </Button>
          </div>
        </div>
      )}

      {/* Tasks List */}
      <Card>
        <CardContent className="divide-y divide-border pt-2">
          {loading ? (
            <p className="py-10 text-center text-xs text-muted-foreground">Loading tasks…</p>
          ) : visibleTasks.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-muted">
                <CheckCircle2 className="size-6 text-muted-foreground" />
              </div>
              <p className="font-medium text-foreground">All clear!</p>
              <p className="mt-1 text-xs text-muted-foreground">No CRM tasks match your current filters.</p>
            </div>
          ) : (() => {
            const todayStart = new Date(); todayStart.setHours(0,0,0,0);
            const todayEnd = new Date(); todayEnd.setHours(23,59,59,999);

            const groups: { label: string; borderColor: string; badgeClass: string; items: typeof visibleTasks }[] = [
              {
                label: 'Overdue',
                borderColor: 'border-l-destructive',
                badgeClass: 'bg-destructive/15 text-destructive',
                items: visibleTasks.filter(
                  (t) => t.due_at && new Date(t.due_at).getTime() < todayStart.getTime() && t.status !== 'completed' && t.status !== 'cancelled'
                ),
              },
              {
                label: 'Today',
                borderColor: 'border-l-amber-500',
                badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
                items: visibleTasks.filter(
                  (t) => t.due_at && new Date(t.due_at).getTime() >= todayStart.getTime() && new Date(t.due_at).getTime() <= todayEnd.getTime() && t.status !== 'completed' && t.status !== 'cancelled'
                ),
              },
              {
                label: 'Upcoming',
                borderColor: 'border-l-primary',
                badgeClass: 'bg-primary/15 text-primary',
                items: visibleTasks.filter(
                  (t) => (!t.due_at || new Date(t.due_at).getTime() > todayEnd.getTime()) && t.status !== 'completed' && t.status !== 'cancelled'
                ),
              },
              {
                label: 'Completed',
                borderColor: 'border-l-emerald-500',
                badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
                items: visibleTasks.filter((t) => t.status === 'completed' || t.status === 'cancelled'),
              },
            ].filter((g) => g.items.length > 0);

            return (
              <div className="space-y-5 pt-2">
                {groups.map((group) => (
                  <div key={group.label}>
                    <div className="mb-2 flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</span>
                      <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${group.badgeClass}`}>{group.items.length}</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      {group.items.map((t) => {
                        const isOverdue = group.label === 'Overdue';
                        const isDueToday = group.label === 'Today';
                        const isCompleted = t.status === 'completed' || t.status === 'cancelled';
                        const assignee = members.find((m) => (m.user_id || m.id) === t.assigned_to);
                        const checked = selectedIds.includes(t.id);
                        return (
                          <div
                            key={t.id}
                            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border border-l-4 bg-card px-4 py-3 transition-all hover:shadow-sm ${
                              isCompleted ? 'opacity-60' : ''
                            } ${isOverdue ? 'border-l-destructive' : isDueToday ? 'border-l-amber-500' : group.label === 'Completed' ? 'border-l-emerald-500' : 'border-l-primary'}`}
                          >
                            <div className="flex items-start gap-3">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedIds((prev) =>
                                    e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id),
                                  )
                                }
                                aria-label={`Select ${t.title}`}
                                className="mt-1.5 h-3.5 w-3.5 rounded border-border"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateStatus(t.id, t.status === 'completed' ? 'todo' : 'completed')
                                }
                                className="mt-0.5 text-muted-foreground transition-colors hover:text-primary"
                              >
                                <CheckCircle2
                                  className={`size-5 ${t.status === 'completed' ? 'text-emerald-400' : ''}`}
                                />
                              </button>
                              <div>
                                <p
                                  className={`text-sm font-medium ${
                                    isCompleted ? 'line-through text-muted-foreground' : 'text-foreground'
                                  }`}
                                >
                                  {t.title}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  <Badge
                                    variant={
                                      t.priority === 'urgent' || t.priority === 'high' ? 'destructive' : 'secondary'
                                    }
                                    className="text-[10px] capitalize"
                                  >
                                    {t.priority}
                                  </Badge>
                                  {t.contact && <span>Contact: {t.contact.name || t.contact.phone}</span>}
                                  {assignee && (
                                    <span className="inline-flex items-center gap-1">
                                      <span className="inline-flex size-4 items-center justify-center rounded-full bg-primary/15 text-[9px] font-bold uppercase text-primary">
                                        {(assignee.full_name || assignee.email || '?')[0]}
                                      </span>
                                      {assignee.full_name || assignee.email}
                                    </span>
                                  )}
                                  {t.due_at && (
                                    <span className={`flex items-center gap-1 ${
                                      isOverdue ? 'font-semibold text-destructive' : isDueToday ? 'font-semibold text-amber-600 dark:text-amber-400' : ''
                                    }`}>
                                      <Calendar className="size-3" />
                                      {new Date(t.due_at).toLocaleString()}
                                      {typeof t.remind_before_minutes === 'number' && t.remind_before_minutes > 0 && (
                                        <span className="text-[10px] text-amber-600 dark:text-amber-300">
                                          ({t.remind_before_minutes}m alert)
                                        </span>
                                      )}
                                    </span>
                                  )}
                                  {t.auto_detected && (
                                    <Badge variant="secondary" className="text-[10px]">
                                      <Sparkles className="mr-1 size-2.5" />
                                      Auto-Detected
                                    </Badge>
                                  )}
                                  {t.created_by_name && !t.auto_detected && (
                                    <span>By: {t.created_by_name}</span>
                                  )}
                                  {t.status === 'completed' && t.completed_by_name && (
                                    <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30 text-[10px]">
                                      ✓ Done by {t.completed_by_name}
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              {t.conversation_id && (
                                <Link href={`/inbox?c=${t.conversation_id}`}>
                                  <Button size="sm" variant="outline" className="h-8 text-xs transition-colors">
                                    <MessageSquare className="mr-1 size-3.5" />
                                    Chat
                                  </Button>
                                </Link>
                              )}
                              <select
                                className="h-8 rounded border border-input bg-background px-2 text-xs"
                                value={t.status}
                                onChange={(e) => updateStatus(t.id, e.target.value as CrmTask['status'])}
                              >
                                <option value="todo">Todo</option>
                                <option value="in_progress">In Progress</option>
                                <option value="completed">Completed</option>
                                <option value="cancelled">Cancelled</option>
                              </select>
                              <Button size="icon-sm" variant="ghost" onClick={() => deleteTask(t.id)}>
                                <Trash2 className="size-3.5 text-destructive" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </CardContent>
      </Card>
    </div>
  )
}
