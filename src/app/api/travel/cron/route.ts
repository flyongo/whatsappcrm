import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { externalMutationsBlockedMode } from '@/lib/travel-catalogs/diagnostic-transport'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { runTravelSchedulerSweep } from '@/lib/travel/scheduler'

export const maxDuration = 120

function isAuthorizedCron(request: Request): boolean {
  const expected = process.env.AUTOMATION_CRON_SECRET || process.env.CRON_SECRET
  if (!expected) return false

  const headerSecret = request.headers.get('x-cron-secret') ?? ''
  const authHeader = request.headers.get('authorization') ?? ''
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  const supplied = headerSecret || bearer

  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(request: Request) {
  if (externalMutationsBlockedMode()) {
    return NextResponse.json(
      { error: 'Background jobs are disabled in META_READ_ONLY_DIAGNOSTIC_MODE.' },
      { status: 403 }
    )
  }
  if (!process.env.AUTOMATION_CRON_SECRET && !process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const summary = await runTravelSchedulerSweep(supabaseAdmin())
  return NextResponse.json(summary)
}
