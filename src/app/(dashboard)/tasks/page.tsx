'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Calendar, CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react'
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
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)

  const [title, setTitle] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [priority, setPriority] = useState<CrmTask['priority']>('medium')
  const [assignedTo, setAssignedTo] = useState('')
  const [contactId, setContactId] = useState('')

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Sales CRM Tasks & Follow-Ups</h2>
          <p className="text-sm text-muted-foreground">
            Track My Tasks & Team Tasks with due dates, priorities, and linked WhatsApp contacts.
          </p>
        </div>
        <div className="flex gap-2">
          <Badge variant="outline">{tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress').length} Open</Badge>
          {overdueCount > 0 && <Badge variant="destructive">{overdueCount} Overdue</Badge>}
        </div>
      </div>

      {/* Create Task Bar */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Quick Add Follow-up Task</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 md:grid-cols-6">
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
          <Button onClick={createTask} disabled={creating}>
            {creating ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Plus className="mr-1.5 size-4" />}
            {creating ? 'Adding…' : 'Add Task'}
          </Button>
        </CardContent>
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button size="sm" variant={scope === 'all' ? 'default' : 'outline'} onClick={() => setScope('all')}>
            Team’s Tasks
          </Button>
          <Button size="sm" variant={scope === 'mine' ? 'default' : 'outline'} onClick={() => setScope('mine')}>
            My Tasks
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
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
        </div>
      </div>

      {/* Tasks List */}
      <Card>
        <CardContent className="divide-y divide-border pt-2">
          {loading ? (
            <p className="py-10 text-center text-xs text-muted-foreground">Loading tasks…</p>
          ) : tasks.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">No CRM tasks match your current filters.</p>
          ) : (
            tasks.map((t) => {
              const isOverdue =
                t.due_at &&
                new Date(t.due_at).getTime() < nowMs &&
                t.status !== 'completed' &&
                t.status !== 'cancelled'
              const assignee = members.find((m) => (m.user_id || m.id) === t.assigned_to)
              return (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        updateStatus(t.id, t.status === 'completed' ? 'todo' : 'completed')
                      }
                      className="mt-0.5 text-muted-foreground hover:text-primary"
                    >
                      <CheckCircle2
                        className={`size-5 ${t.status === 'completed' ? 'text-emerald-400' : ''}`}
                      />
                    </button>
                    <div>
                      <p
                        className={`text-sm font-medium ${
                          t.status === 'completed' ? 'line-through text-muted-foreground' : 'text-foreground'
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
                        {assignee && <span>Assignee: {assignee.full_name || assignee.email}</span>}
                        {t.due_at && (
                          <span className={`flex items-center gap-1 ${isOverdue ? 'font-semibold text-destructive' : ''}`}>
                            <Calendar className="size-3" />
                            {new Date(t.due_at).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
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
              )
            })
          )}
        </CardContent>
      </Card>
    </div>
  )
}
