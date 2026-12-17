'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, Clock, ListChecks } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from './skeleton'

interface TaskItem {
  id: string
  title: string
  due_at: string | null
  priority: 'low' | 'medium' | 'high' | 'urgent'
  status: string
  contact?: { name?: string | null; phone?: string | null } | null
}

function formatDueBadge(dueAt: string | null): { label: string; tone: string } {
  if (!dueAt) return { label: 'No due date', tone: 'bg-muted text-muted-foreground' }
  const diffMin = Math.round((Date.parse(dueAt) - Date.now()) / 60_000)
  if (diffMin < 0) {
    return {
      label: `Overdue ${Math.abs(diffMin) < 60 ? `${Math.abs(diffMin)}m` : `${Math.round(Math.abs(diffMin) / 60)}h`}`,
      tone: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
    }
  }
  if (diffMin <= 60) {
    return {
      label: `Due in ${diffMin}m`,
      tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
    }
  }
  return {
    label: new Date(dueAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    tone: 'bg-muted text-muted-foreground',
  }
}

export function TasksPulseCard() {
  const [tasks, setTasks] = useState<TaskItem[]>([])
  const [loading, setLoading] = useState(true)

  const loadTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/tasks?status=pending', { cache: 'no-store' })
      if (!res.ok) return
      const json = (await res.json()) as { tasks?: TaskItem[] }
      setTasks((json.tasks ?? []).slice(0, 5))
    } catch {
      // non-fatal
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTasks()
  }, [loadTasks])

  async function completeTask(task: TaskItem) {
    setTasks((prev) => prev.filter((t) => t.id !== task.id))
    try {
      const res = await fetch('/api/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: task.id, status: 'done' }),
      })
      if (!res.ok) throw new Error('Update failed')
      toast.success(`Completed: ${task.title}`)
    } catch {
      toast.error('Could not complete task')
      void loadTasks()
    }
  }

  return (
    <Card className="transition-all duration-200 hover:border-primary/25">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="size-4 text-primary" />
          Upcoming Tasks &amp; Commitments
        </CardTitle>
        <Link
          href="/tasks"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          View all <ArrowRight className="size-3" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-2">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex items-center justify-between rounded-xl border border-dashed border-border px-3 py-4 text-xs text-muted-foreground">
            <span>All caught up — no pending tasks or follow-up reminders.</span>
            <Link href="/tasks" className="font-medium text-primary hover:underline">
              + Add Task
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-border/70">
            {tasks.map((task) => {
              const due = formatDueBadge(task.due_at)
              return (
                <li
                  key={task.id}
                  className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <button
                    type="button"
                    onClick={() => void completeTask(task)}
                    className="group flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    title="Mark task done"
                  >
                    <CheckCircle2 className="size-4 shrink-0 text-muted-foreground transition group-hover:text-emerald-500" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground group-hover:text-primary">
                        {task.title}
                      </p>
                      {task.contact?.name && (
                        <p className="truncate text-[10px] text-muted-foreground">
                          {task.contact.name}
                        </p>
                      )}
                    </div>
                  </button>
                  <Badge variant="outline" className={`shrink-0 text-[10px] ${due.tone}`}>
                    <Clock className="mr-1 size-2.5" />
                    {due.label}
                  </Badge>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
